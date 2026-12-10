import express, { Router } from 'express';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { clientIp, blockedFor, fail, reset } from '../lib/ratelimit.js';
import { db } from '../db.js';
import { config } from '../config.js';
import { authenticate, createToken, hashPassword, verifyPassword } from '../auth.js';
import { computeStreaks } from '../lib/streaks.js';
import { listTrophies } from '../lib/trophies.js';

const r = Router();
const COLORS = ['#3ddc97', '#4f9dff', '#ff7a59', '#c084fc', '#facc15', '#f472b6', '#22d3ee', '#a3e635'];

r.get('/info', (req, res) => {
  const users = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  res.json({ name: config.appName, inviteRequired: !!config.inviteCode && users > 0, firstUser: users === 0, coachMode: config.coachMode });
});

const tooMany = (res, min) => res.status(429).json({ error: `Too many attempts. Try again in ${min} min.` });

r.post('/register', (req, res) => {
  const { username, password, display_name, invite, lang } = req.body || {};
  const keys = [[`reg:${clientIp(req)}`, 10]];
  const wait = blockedFor(keys);
  if (wait) return tooMany(res, wait);
  const users = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  if (config.inviteCode && users > 0 && invite !== config.inviteCode) { fail(keys); return res.status(403).json({ error: 'Wrong invite code' }); }
  if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(username || '')) return res.status(400).json({ error: 'Username: 2-32 letters, numbers, _ . -' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'Username taken' });
  const info = db.prepare('INSERT INTO users (username, display_name, password_hash, is_admin, avatar_color, lang) VALUES (?, ?, ?, ?, ?, ?)')
    .run(username, (display_name || username).slice(0, 60), hashPassword(password), users === 0 ? 1 : 0, COLORS[users % COLORS.length], lang === 'de' ? 'de' : 'en');
  const token = createToken(Number(info.lastInsertRowid), req.get('user-agent'));
  res.json({ token });
});

r.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  const keys = [[`ip:${clientIp(req)}`, 10], [`user:${String(username || '').toLowerCase()}`, 20]];
  const wait = blockedFor(keys);
  if (wait) return tooMany(res, wait);
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username || '');
  if (!u || !verifyPassword(password || '', u.password_hash)) { fail(keys); return res.status(401).json({ error: 'Wrong username or password' }); }
  reset(keys.slice(1)); // the right password clears that account's count (not the IP's, so own logins can't reset a guesser)
  res.json({ token: createToken(u.id, req.get('user-agent')) });
});

r.use(authenticate);

r.post('/logout', (req, res) => {
  db.prepare('DELETE FROM tokens WHERE token = ?').run(req.token);
  res.json({ ok: true });
});

r.get('/me', (req, res) => {
  const tz = Number(req.query.tz || 0);
  const has_profile = !!db.prepare('SELECT 1 FROM coach_profiles WHERE user_id = ?').get(req.user.id);
  res.json({ user: { ...req.user, has_profile }, streaks: computeStreaks(req.user.id, tz) });
});

r.patch('/me', (req, res) => {
  const { display_name, password, avatar_color, lang } = req.body || {};
  if (lang && ['en', 'de'].includes(lang)) db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(lang, req.user.id);
  if (display_name) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(String(display_name).slice(0, 60), req.user.id);
  if (avatar_color && /^#[0-9a-f]{6}$/i.test(avatar_color)) db.prepare('UPDATE users SET avatar_color = ? WHERE id = ?').run(avatar_color, req.user.id);
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), req.user.id);
  }
  res.json({ ok: true });
});

// ---- profile picture: the app crops and shrinks it to a 512 px JPEG before upload ----
const avatarDir = join(config.dataDir, 'avatars');
mkdirSync(avatarDir, { recursive: true });
const avatarFile = (id) => join(avatarDir, `${Number(id)}.jpg`);

r.put('/me/avatar', express.raw({ type: () => true, limit: '3mb' }), (req, res) => {
  const b = req.body;
  if (!Buffer.isBuffer(b) || b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return res.status(400).json({ error: 'Send a JPEG picture' });
  writeFileSync(avatarFile(req.user.id), b);
  const v = Date.now();
  db.prepare('UPDATE users SET avatar_v = ? WHERE id = ?').run(v, req.user.id);
  res.json({ avatar_v: v });
});

r.delete('/me/avatar', (req, res) => {
  rmSync(avatarFile(req.user.id), { force: true });
  db.prepare('UPDATE users SET avatar_v = NULL WHERE id = ?').run(req.user.id);
  res.json({ avatar_v: null });
});

r.get('/avatars/:id', (req, res) => {
  const f = avatarFile(req.params.id);
  if (!existsSync(f)) return res.status(404).json({ error: 'No picture' });
  // the URL carries ?v=<version>, so it can be cached for good
  res.set('Cache-Control', 'private, max-age=31536000, immutable').type('image/jpeg').sendFile(f);
});

/** Everyone on the server with their streaks: used for the "friends" strip + leaderboard. */
r.get('/users', (req, res) => {
  const tz = Number(req.query.tz || 0);
  const users = db.prepare('SELECT id, username, display_name, avatar_color, avatar_v FROM users ORDER BY display_name').all();
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const weekly = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(distance_m),0) d, COALESCE(SUM(CASE WHEN moving_s > 0 THEN moving_s ELSE elapsed_s END),0) t
                             FROM activities WHERE user_id = ? AND start_time >= ?`);
  res.json(users.map((u) => ({ ...u, streaks: computeStreaks(u.id, tz), week: weekly.get(u.id, weekAgo) })));
});

r.get('/users/:id', (req, res) => {
  const u = db.prepare('SELECT id, username, display_name, avatar_color, avatar_v, created_at FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const trophies = listTrophies(u.id).filter((t) => t.unlocked_at);
  res.json({ ...u, streaks: computeStreaks(u.id, Number(req.query.tz || 0)), trophies });
});

export default r;
