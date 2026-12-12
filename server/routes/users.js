import express, { Router } from 'express';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { clientIp, blockedFor, fail, reset } from '../lib/ratelimit.js';
import { db } from '../db.js';
import { config } from '../config.js';
import { authenticate, createToken, hashPassword, verifyPassword } from '../auth.js';
import { computeStreaks } from '../lib/streaks.js';
import { listTrophies } from '../lib/trophies.js';
import { friendIds, relation, requestFriend, removeFriend } from '../lib/friends.js';
import { randomBytes } from 'node:crypto';
import { unseenDone } from './feedback.js';

const r = Router();
const COLORS = ['#3ddc97', '#4f9dff', '#ff7a59', '#c084fc', '#facc15', '#f472b6', '#22d3ee', '#a3e635'];

r.get('/info', (req, res) => {
  const users = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  res.json({ name: config.appName, inviteRequired: !!config.inviteCode && users > 0, firstUser: users === 0, coachMode: config.coachMode });
});

const tooMany = (res, min) => res.status(429).json({ error: `Too many attempts. Try again in ${min} min.` });

// ---- invites: every member has a personal link; whoever signs up with it becomes their friend ----
db.exec(`CREATE TABLE IF NOT EXISTS invite_links (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  ref     TEXT NOT NULL UNIQUE
)`);
const inviterOf = (ref) => (/^[\w-]{6,40}$/.test(String(ref || '')) ? db.prepare('SELECT u.id, u.display_name FROM invite_links l JOIN users u ON u.id = l.user_id WHERE l.ref = ?').get(String(ref)) : null);
function myRef(userId) {
  const row = db.prepare('SELECT ref FROM invite_links WHERE user_id = ?').get(userId);
  if (row) return row.ref;
  const ref = randomBytes(9).toString('base64url'); // unguessable: the link is the invitation
  db.prepare('INSERT INTO invite_links (user_id, ref) VALUES (?, ?)').run(userId, ref);
  return ref;
}
const baseUrl = (req) => config.publicUrl || `${req.protocol}://${req.get('host')}`;

/** Public: who invited you (shown on the sign-up page). */
r.get('/invite/:ref', (req, res) => {
  const u = inviterOf(req.params.ref);
  if (!u) return res.status(404).json({ error: 'This invite link is not valid' });
  res.json({ inviter: u.display_name });
});

/** My invite: a personal link, the server's invite code and where to get the Android app. */
r.get('/invite', authenticate, (req, res) => {
  const base = baseUrl(req);
  res.json({
    url: `${base}/join/${myRef(req.user.id)}`,
    code: config.inviteCode || null,
    server: base,
    apk: config.appStoreUrl || null, // the BrochStore, which installs and updates the Android app
    name: config.appName,
  });
});

r.post('/register', (req, res) => {
  const { username, password, display_name, lang } = req.body || {};
  // an invite link counts as the invite code
  const inviter = inviterOf(req.body?.ref);
  const invite = inviter ? config.inviteCode : req.body?.invite;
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
  const id = Number(info.lastInsertRowid);
  if (inviter) db.prepare(`INSERT OR IGNORE INTO friendships (user_id, friend_id, status, accepted_at) VALUES (?, ?, 'accepted', datetime('now'))`).run(inviter.id, id);
  const token = createToken(id, req.get('user-agent'));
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
  // A row that only holds a picked gym (or a weight from Body) is not a filled-in profile: level is set by the coach form.
  const has_profile = !!db.prepare('SELECT 1 FROM coach_profiles WHERE user_id = ? AND level IS NOT NULL').get(req.user.id);
  const friend_requests = db.prepare(`SELECT COUNT(*) n FROM friendships WHERE friend_id = ? AND status = 'pending'`).get(req.user.id).n;
  res.json({ user: { ...req.user, has_profile, friend_requests, feedback_done: unseenDone(req.user.id) }, streaks: computeStreaks(req.user.id, tz) });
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

/** You and your friends with their streaks: the "friends" strip on Home and the leaderboard. */
r.get('/users', (req, res) => {
  const tz = Number(req.query.tz || 0);
  const ids = [req.user.id, ...friendIds(req.user.id)];
  const users = db.prepare(`SELECT id, username, display_name, avatar_color, avatar_v FROM users WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY display_name`).all(...ids);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  // a friend's week only counts what they share; private activities stay private
  const weekly = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(distance_m),0) d, COALESCE(SUM(CASE WHEN moving_s > 0 THEN moving_s ELSE elapsed_s END),0) t
                             FROM activities WHERE user_id = ? AND start_time >= ? AND (visibility = 'everyone' OR user_id = ?)`);
  res.json(users.map((u) => ({ ...u, streaks: computeStreaks(u.id, tz), week: weekly.get(u.id, weekAgo, req.user.id) })));
});

/** Everyone on this server, to find friends without swapping emails: name, picture and where you stand. */
r.get('/friends', (req, res) => {
  const all = db.prepare('SELECT id, username, display_name, avatar_color, avatar_v FROM users WHERE id != ? ORDER BY display_name COLLATE NOCASE').all(req.user.id)
    .map((u) => ({ ...u, relation: relation(req.user.id, u.id) }));
  res.json({
    incoming: all.filter((u) => u.relation === 'received'),
    friends: all.filter((u) => u.relation === 'friends'),
    sent: all.filter((u) => u.relation === 'sent'),
    others: all.filter((u) => u.relation === 'none'),
  });
});
/** Ask to be friends (or say yes, if they asked you). */
r.post('/friends/:id', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return res.status(404).json({ error: 'User not found' });
  res.json({ relation: requestFriend(req.user.id, id) });
});
/** Say no, take back your request, or stop being friends. */
r.delete('/friends/:id', (req, res) => res.json({ relation: removeFriend(req.user.id, Number(req.params.id)) }));

r.get('/users/:id', (req, res) => {
  const u = db.prepare('SELECT id, username, display_name, avatar_color, avatar_v, created_at FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const rel = relation(req.user.id, u.id);
  if (rel !== 'me' && rel !== 'friends') return res.json({ ...u, relation: rel }); // not friends: just who it is
  const trophies = listTrophies(u.id).filter((t) => t.unlocked_at);
  res.json({ ...u, relation: rel, streaks: computeStreaks(u.id, Number(req.query.tz || 0)), trophies });
});

export default r;
