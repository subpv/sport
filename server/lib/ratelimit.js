// Slows down password and invite-code guessing now that the server can be public (e.g. Cloudflare).
// Counts failures only: people who type their password right are never blocked.
const WINDOW_MS = 15 * 60 * 1000;
const hits = new Map(); // key -> [timestamps]

/** The visitor's address; behind Cloudflare the real one is in CF-Connecting-IP. */
export const clientIp = (req) => req.get('cf-connecting-ip') || req.ip || 'unknown';

function recent(key) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length) hits.set(key, list); else hits.delete(key);
  return list;
}

/** Minutes to wait if any key is over its limit, else 0. keys: [[key, max], ...] */
export function blockedFor(keys) {
  let wait = 0;
  for (const [key, max] of keys) {
    const list = recent(key);
    if (list.length >= max) wait = Math.max(wait, Math.ceil((list[0] + WINDOW_MS - Date.now()) / 60000));
  }
  return wait;
}

export function fail(keys) {
  for (const [key] of keys) hits.set(key, [...recent(key), Date.now()]);
}

export function reset(keys) {
  for (const [key] of keys) hits.delete(key);
}

// forget old entries now and then
setInterval(() => { for (const k of hits.keys()) recent(k); }, WINDOW_MS).unref();
