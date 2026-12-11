import { loc, t, chosenLang } from './i18n.js';
// Talks to the server. In the browser / desktop app the UI is served by the server itself,
// so the API is on the same origin. In the Android app the UI is bundled, so the user
// enters the server address once (stored in localStorage).

export const isNative = () => !!window.Capacitor?.isNativePlatform?.();
/** A native plugin of the Android app, or null. The app's bridge puts every plugin on Capacitor.Plugins
 *  (Capacitor.registerPlugin only exists with @capacitor/core, which this app doesn't load). */
export const nativePlugin = (name) => (isNative() ? window.Capacitor?.Plugins?.[name] || null : null);

export function serverUrl() {
  const saved = localStorage.getItem('serverUrl');
  if (saved) return saved.replace(/\/+$/, '');
  return isNative() ? '' : location.origin;
}
export const setServerUrl = (u) => localStorage.setItem('serverUrl', u.trim().replace(/\/+$/, ''));
export const token = () => localStorage.getItem('token') || '';
export const setToken = (t) => (t ? localStorage.setItem('token', t) : localStorage.removeItem('token'));
export const tz = () => -new Date().getTimezoneOffset();

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const offlineError = () => new ApiError(navigator.onLine === false
  ? "You're offline. This needs internet."
  : 'Cannot reach the server. Check your connection (or VPN / Tailscale).', 0);

export async function api(method, path, body, { raw = false } = {}) {
  const headers = {};
  if (token()) headers.Authorization = `Bearer ${token()}`;
  // the coach answers in the language set on this device, even if the last switch never reached the server
  if (chosenLang()) headers['X-Lang'] = chosenLang();
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    // a dead connection can hang for minutes: give up and use what's saved on the phone
    const timeout = AbortSignal.timeout?.(body instanceof FormData ? 300000 : method === 'GET' ? 12000 : 30000);
    res = await fetch(`${serverUrl()}/api${path}`, { method, headers, body: payload, signal: timeout });
  } catch {
    setOnline(false);
    throw offlineError();
  }
  setOnline(true);
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token()) {
    setToken('');
    location.hash = '#/login';
  }
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

// ---- offline: the last answer for every page is kept on the phone ----------------------
let dbp = null;
function idb() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('sport-offline', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('cache'); r.result.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function store(name, mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(name, mode);
    const req = fn(tx.objectStore(name));
    tx.oncomplete = () => res(req?.result);
    tx.onerror = () => rej(tx.error);
  });
}
const cacheKey = (p) => `${token().slice(-16)}|${p}`; // per login
const NO_CACHE = /^\/coach\/jobs\//; // live job status: never answer from the cache
const cachePut = (p, data) => { if (!NO_CACHE.test(p)) store('cache', 'readwrite', (s) => s.put(data, cacheKey(p))).catch(() => {}); };
const cacheGet = (p) => store('cache', 'readonly', (s) => s.get(cacheKey(p))).catch(() => undefined);
/** The last saved answer for a GET, without asking the server (undefined if none). */
export const cached = (p) => cacheGet(p);
export const clearCache = () => store('cache', 'readwrite', (s) => s.clear()).catch(() => {});

/** Online / offline: a body class and an event the UI listens to. Coming back online uploads the outbox. */
let online = true;
export const isOnline = () => online;
function setOnline(v) {
  if (v === online) return;
  online = v;
  document.body?.classList.toggle('offline', !v);
  window.dispatchEvent(new CustomEvent('sport:online', { detail: v }));
}

/** GET with the offline fallback: no connection -> the last saved answer (if there is one). */
export async function get(p) {
  try {
    const data = await api('GET', p);
    cachePut(p, data);
    return data;
  } catch (e) {
    if (e.status !== 0 || NO_CACHE.test(p)) throw e;
    const saved = await cacheGet(p);
    if (saved !== undefined) return saved;
    throw e;
  }
}
export const post = (p, b) => api('POST', p, b ?? {});
export const put = (p, b) => api('PUT', p, b);
export const patch = (p, b) => api('PATCH', p, b);
export const del = (p) => api('DELETE', p);

/** URL for <img>/<video> tags (they can't send headers, so the token goes in the query). */
export const mediaUrl = (id) => `${serverUrl()}/api/media/${id}?token=${encodeURIComponent(token())}`;

/** Polls a coach job until it finishes. onTick(seconds) lets the UI show progress. */
export async function waitForJob(jobId, onTick) {
  const started = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    onTick?.(Math.round((Date.now() - started) / 1000));
    const j = await get(`/coach/jobs/${jobId}`);
    if (j.limits) window.dispatchEvent(new CustomEvent('sport:job-limits', { detail: j.limits }));
    if (j.status === 'done') return j.result;
    if (j.status === 'error') {
      if (j.limits?.limited) {
        const t = j.limits.limited_until ? new Date(j.limits.limited_until).toLocaleString(loc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'later';
        throw new ApiError(`Coach is out of Claude tokens. Back ${t}.`, 429);
      }
      throw new ApiError(j.error || 'Coach failed', 500);
    }
  }
}

// ---- offline outbox: activities recorded without connection are kept and retried ----
// Kept per account: an activity recorded offline is uploaded for the person who recorded it.
let outboxUser = null;
const OUTBOX = () => `outbox:${outboxUser ?? 'anon'}`;
export function setOutboxUser(id) {
  outboxUser = id;
  const legacy = localStorage.getItem('outbox'); // older versions: one outbox per device
  if (id != null && legacy) {
    try { saveOutbox([...outbox(), ...JSON.parse(legacy)]); } catch { /* ignore */ }
    localStorage.removeItem('outbox');
  }
}
export const outbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX()) || '[]'); } catch { return []; } };
const saveOutbox = (list) => localStorage.setItem(OUTBOX(), JSON.stringify(list));

/** Saves an activity; without a connection it is kept on the phone (photos too) and uploaded later. */
export async function saveActivity(activity, files = []) {
  try {
    const res = await post('/activities', activity);
    return { ...res, queued: false };
  } catch (e) {
    if (e.status === 0) {
      saveOutbox([...outbox().filter((a) => a.client_uuid !== activity.client_uuid), { ...activity, queued_at: new Date().toISOString() }]);
      if (files.length) await store('files', 'readwrite', (s) => s.put(files, activity.client_uuid)).catch(() => {});
      window.dispatchEvent(new CustomEvent('sport:outbox'));
      return { queued: true };
    }
    throw e;
  }
}

let flushing = null;
export function flushOutbox() { flushing ||= doFlush().finally(() => { flushing = null; }); return flushing; }
async function doFlush() {
  const list = outbox();
  if (!list.length || !token() || outboxUser == null) return 0;
  let sent = 0;
  const left = [];
  for (const a of list) {
    try {
      const { queued_at, ...body } = a;
      const res = await post('/activities', body); // same client_uuid: never saved twice
      const files = await store('files', 'readonly', (s) => s.get(a.client_uuid)).catch(() => null);
      if (files?.length) {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        await api('POST', `/activities/${res.activity.id}/media`, fd);
        await store('files', 'readwrite', (s) => s.delete(a.client_uuid)).catch(() => {});
      }
      sent++;
    } catch (e) { if (e.status === 0 || e.status >= 500) left.push(a); }
  }
  // keep what was added while uploading
  saveOutbox([...left, ...outbox().filter((a) => !list.some((x) => x.client_uuid === a.client_uuid))]);
  if (sent) window.dispatchEvent(new CustomEvent('sport:outbox'));
  return sent;
}
