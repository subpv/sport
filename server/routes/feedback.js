// Feedback from everyone on the server (bugs, ideas), for the admin and for Claude to read and work through.
//  - members: send feedback (text + optional screenshot), see their own with its status and the answer
//  - admin: list everything, answer and mark it done; the sender then gets a message in the app
//  - Claude (or a script): the same admin list as Markdown with a feedback key instead of a login,
//      GET   /api/admin/feedback?status=open&format=md      Authorization: Bearer sfk_...
//      PATCH /api/admin/feedback/:id {status:'done', reply}
import { Router } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../db.js';
import { config } from '../config.js';
import { authenticate } from '../auth.js';

db.exec(`
CREATE TABLE IF NOT EXISTS feedback (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'idea',
  text       TEXT NOT NULL,
  context    TEXT,
  image      INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'open',
  reply      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  done_at    TEXT,
  seen_at    TEXT
);
CREATE INDEX IF NOT EXISTS feedback_user ON feedback(user_id, status);
CREATE TABLE IF NOT EXISTS api_keys (
  name       TEXT PRIMARY KEY,
  hash       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`);

const KINDS = ['bug', 'idea', 'other'];
const imgDir = join(config.dataDir, 'feedback');
const imgPath = (id) => join(imgDir, `${id}.jpg`);
const sha = (s) => createHash('sha256').update(String(s)).digest();

/** Finished feedback the sender hasn't looked at yet (shown as a message when the app opens). */
export const unseenDone = (userId) => db.prepare(`SELECT COUNT(*) n FROM feedback WHERE user_id = ? AND status = 'done' AND seen_at IS NULL`).get(userId).n;

/** Admin login, or the feedback key (for Claude and scripts: they never need a password). */
function admin(req, res, next) {
  const h = req.get('authorization') || '';
  const key = h.startsWith('Bearer sfk_') ? h.slice(7) : null;
  if (key) {
    const row = db.prepare(`SELECT hash FROM api_keys WHERE name = 'feedback'`).get();
    if (row && timingSafeEqual(sha(key), Buffer.from(row.hash, 'hex'))) { req.viaKey = true; return next(); }
    return res.status(401).json({ error: 'Wrong feedback key' });
  }
  authenticate(req, res, () => (req.user.is_admin ? next() : res.status(403).json({ error: 'Admins only' })));
}

const parse = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
const shape = (f, base) => ({
  id: f.id, kind: f.kind, text: f.text, status: f.status, reply: f.reply, created_at: f.created_at, done_at: f.done_at, seen: !!f.seen_at,
  context: parse(f.context),
  image: f.image ? `${base}/api/admin/feedback/${f.id}/image` : null,
  ...(f.username ? { user: { id: f.user_id, username: f.username, display_name: f.display_name, avatar_color: f.avatar_color, avatar_v: f.avatar_v } } : {}),
});
const baseOf = (req) => config.publicUrl || `${req.protocol}://${req.get('host')}`;

const r = Router();

// ---- members -------------------------------------------------------------------------------
r.post('/feedback', authenticate, (req, res) => {
  const { kind, text, context, image } = req.body || {};
  const t = String(text || '').trim();
  if (t.length < 3) return res.status(400).json({ error: 'Please write a few words' });
  const today = db.prepare(`SELECT COUNT(*) n FROM feedback WHERE user_id = ? AND created_at > datetime('now', '-1 day')`).get(req.user.id).n;
  if (today >= 30) return res.status(429).json({ error: 'That is a lot of feedback for one day. Try again tomorrow.' });
  const ctx = context && typeof context === 'object' ? JSON.stringify(context).slice(0, 2000) : null;
  let jpg = null;
  if (typeof image === 'string' && image) {
    const m = image.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return res.status(400).json({ error: 'The picture could not be read' });
    jpg = Buffer.from(m[1], 'base64');
    if (jpg.length > 4 * 1024 * 1024) return res.status(413).json({ error: 'The picture is too large' });
  }
  const id = Number(db.prepare('INSERT INTO feedback (user_id, kind, text, context, image) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, KINDS.includes(kind) ? kind : 'other', t.slice(0, 5000), ctx, jpg ? 1 : 0).lastInsertRowid);
  if (jpg) { mkdirSync(imgDir, { recursive: true }); writeFileSync(imgPath(id), jpg); }
  res.status(201).json({ id });
});

r.get('/feedback', authenticate, (req, res) => {
  const rows = db.prepare('SELECT * FROM feedback WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id);
  res.json(rows.map((f) => ({ ...shape(f, ''), image: !!f.image })));
});

/** The sender opened the list: the "done" messages have been read. */
r.post('/feedback/seen', authenticate, (req, res) => {
  db.prepare(`UPDATE feedback SET seen_at = datetime('now') WHERE user_id = ? AND status = 'done' AND seen_at IS NULL`).run(req.user.id);
  res.json({ ok: true });
});

r.get('/feedback/unseen', authenticate, (req, res) => {
  const rows = db.prepare(`SELECT id, text, reply FROM feedback WHERE user_id = ? AND status = 'done' AND seen_at IS NULL ORDER BY done_at DESC`).all(req.user.id);
  res.json(rows);
});

// ---- admin / Claude ------------------------------------------------------------------------
const listAll = (status) => db.prepare(`SELECT f.*, u.username, u.display_name, u.avatar_color, u.avatar_v FROM feedback f JOIN users u ON u.id = f.user_id
  ${status === 'all' ? '' : 'WHERE f.status = ?'} ORDER BY f.id ${status === 'open' ? 'ASC' : 'DESC'} LIMIT 500`).all(...(status === 'all' ? [] : [status]));

function markdown(list, status, base) {
  const label = { bug: 'Bug', idea: 'Idea', other: 'Other' };
  const out = [`# Sport feedback: ${list.length} ${status === 'all' ? 'in total' : status}`, '',
    `Mark one done (the sender gets a message): PATCH ${base}/api/admin/feedback/<id> with JSON {"status":"done","reply":"what changed"}`, ''];
  for (const f of list) {
    const c = f.context;
    out.push(`## #${f.id} · ${label[f.kind] || f.kind} · ${f.status} · ${f.created_at} UTC · ${f.user.display_name} (@${f.user.username})`);
    const meta = [c.lang && `lang ${c.lang}`, c.platform, c.app && `app ${c.app}`, c.page && `page ${c.page}`, c.screen].filter(Boolean).join(' · ');
    if (meta) out.push(`_${meta}_`);
    out.push('', ...f.text.split('\n').map((l) => `> ${l}`));
    if (f.image) out.push('', `Screenshot: ${f.image}`);
    if (f.reply) out.push('', `**Answer (${f.done_at || ''}):** ${f.reply}`);
    out.push('');
  }
  return out.join('\n');
}

r.get('/admin/feedback', admin, (req, res) => {
  const status = ['open', 'done', 'all'].includes(req.query.status) ? req.query.status : 'open';
  const base = baseOf(req);
  const list = listAll(status).map((f) => shape(f, base));
  if (req.query.format === 'md') return res.type('text/markdown; charset=utf-8').send(markdown(list, status, base));
  res.json(list);
});

r.get('/admin/feedback/:id/image', (req, res, next) => {
  // <img> tags can't send headers: allow ?token= like the other media
  if (!req.get('authorization') && req.query.token) req.headers.authorization = `Bearer ${req.query.token}`;
  next();
}, admin, (req, res) => {
  const p = imgPath(Number(req.params.id));
  if (!existsSync(p)) return res.status(404).json({ error: 'No screenshot' });
  res.type('image/jpeg').send(readFileSync(p));
});

r.patch('/admin/feedback/:id', admin, (req, res) => {
  const f = db.prepare('SELECT * FROM feedback WHERE id = ?').get(Number(req.params.id));
  if (!f) return res.status(404).json({ error: 'Feedback not found' });
  const { status, reply } = req.body || {};
  const st = ['open', 'done'].includes(status) ? status : f.status;
  const rp = reply === undefined ? f.reply : String(reply || '').trim().slice(0, 3000) || null;
  // done again (or a new answer) = a new message for the sender
  const fresh = st === 'done' && (f.status !== 'done' || rp !== f.reply);
  const doneAt = st !== 'done' ? null : fresh ? new Date().toISOString().slice(0, 19).replace('T', ' ') : f.done_at;
  db.prepare('UPDATE feedback SET status = ?, reply = ?, done_at = ?, seen_at = ? WHERE id = ?').run(st, rp, doneAt, fresh ? null : f.seen_at, f.id);
  const row = db.prepare('SELECT f.*, u.username, u.display_name, u.avatar_color, u.avatar_v FROM feedback f JOIN users u ON u.id = f.user_id WHERE f.id = ?').get(f.id);
  res.json(shape(row, baseOf(req)));
});

/** A new feedback key (the old one stops working). Shown once; only its hash is stored. */
r.post('/admin/feedback-key', authenticate, (req, res) => {
  if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only' });
  const key = `sfk_${randomBytes(24).toString('base64url')}`;
  db.prepare(`INSERT INTO api_keys (name, hash, created_at) VALUES ('feedback', ?, datetime('now'))
    ON CONFLICT(name) DO UPDATE SET hash = excluded.hash, created_at = excluded.created_at`).run(sha(key).toString('hex'));
  res.json({ key, url: `${baseOf(req)}/api/admin/feedback?format=md` });
});
r.get('/admin/feedback-key', authenticate, (req, res) => {
  if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only' });
  const row = db.prepare(`SELECT created_at FROM api_keys WHERE name = 'feedback'`).get();
  res.json({ exists: !!row, created_at: row?.created_at || null });
});
r.delete('/admin/feedback-key', authenticate, (req, res) => {
  if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only' });
  db.prepare(`DELETE FROM api_keys WHERE name = 'feedback'`).run();
  res.json({ ok: true });
});

export default r;
