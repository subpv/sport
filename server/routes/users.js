import { Router } from 'express';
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
  const { username, password, display_name, invite } = req.body || {};
  const keys = [[`reg:${clientIp(req)}`, 10]];
  const wait = blockedFor(keys);
  if (wait) return tooMany(res, wait);
  const users = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  if (config.inviteCode && users > 0 && invite !== config.inviteCode) { fail(keys); return res.status(403).json({ error: 'Wrong invite code' }); }
  if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(username || '')) return res.status(400).json({ error: 'Username: 2-32 letters, numbers, _ . -' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'Username taken' });
  const info = db.prepare('INSERT INTO users (username, display_name, password_hash, is_admin, avatar_color) VALUES (?, ?, ?, ?, ?)')
    .run(username, (display_name || username).slice(0, 60), hashPassword(password), users === 0 ? 1 : 0, COLORS[users % COLORS.length]);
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
  res.json({ user: req.user, streaks: computeStreaks(req.user.id, tz) });
});

r.patch('/me', (req, res) => {
  const { display_name, password, avatar_color } = req.body || {};
  if (display_name) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(String(display_name).slice(0, 60), req.user.id);
  if (avatar_color && /^#[0-9a-f]{6}$/i.test(avatar_color)) db.prepare('UPDATE users SET avatar_color = ? WHERE id = ?').run(avatar_color, req.user.id);
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), req.user.id);
  }
  res.json({ ok: true });
});

/** Everyone on the server with their streaks: used for the "friends" strip + leaderboard. */
r.get('/users', (req, res) => {
  const tz = Number(req.query.tz || 0);
  const users = db.prepare('SELECT id, username, display_name, avatar_color FROM users ORDER BY display_name').all();
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const weekly = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(distance_m),0) d, COALESCE(SUM(CASE WHEN moving_s > 0 THEN moving_s ELSE elapsed_s END),0) t
                             FROM activities WHERE user_id = ? AND start_time >= ?`);
  res.json(users.map((u) => ({ ...u, streaks: computeStreaks(u.id, tz), week: weekly.get(u.id, weekAgo) })));
});

r.get('/users/:id', (req, res) => {
  const u = db.prepare('SELECT id, username, display_name, avatar_color, created_at FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const trophies = listTrophies(u.id).filter((t) => t.unlocked_at);
  res.json({ ...u, streaks: computeStreaks(u.id, Number(req.query.tz || 0)), trophies });
});

export default r;
