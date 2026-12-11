import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { db } from './db.js';

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(pw, stored) {
  const [, saltHex, hashHex] = stored.split('$');
  const hash = scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

export function createToken(userId, device) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO tokens (token, user_id, device) VALUES (?, ?, ?)').run(token, userId, device || null);
  return token;
}

const findToken = db.prepare(`
  SELECT u.id, u.username, u.display_name, u.is_admin, u.avatar_color, u.avatar_v, u.lang
  FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?`);
const setLang = db.prepare('UPDATE users SET lang = ? WHERE id = ?');
const touchToken = db.prepare(`UPDATE tokens SET last_used = datetime('now') WHERE token = ?`);

/** Accepts "Authorization: Bearer <token>" or ?token=<token> (needed for <img>/<video> src). */
export function authenticate(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  const user = findToken.get(String(token));
  if (!user) return res.status(401).json({ error: 'Session expired, please log in again' });
  touchToken.run(String(token));
  // The app sends the language picked in its settings: keep the account in step, so the coach
  // (plans, chat, feedback after a workout) always answers in the language the user sees.
  const lang = req.get('x-lang');
  if ((lang === 'en' || lang === 'de') && lang !== user.lang) { setLang.run(lang, user.id); user.lang = lang; }
  req.user = user;
  req.token = String(token);
  next();
}
