import { loc, t } from './i18n.js';
// Talks to the server. In the browser / desktop app the UI is served by the server itself,
// so the API is on the same origin. In the Android app the UI is bundled, so the user
// enters the server address once (stored in localStorage).

export const isNative = () => !!window.Capacitor?.isNativePlatform?.();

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

export async function api(method, path, body, { raw = false } = {}) {
  const headers = {};
  if (token()) headers.Authorization = `Bearer ${token()}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(`${serverUrl()}/api${path}`, { method, headers, body: payload });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection (or VPN / Tailscale).', 0);
  }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token()) {
    setToken('');
    location.hash = '#/login';
  }
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

export const get = (p) => api('GET', p);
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

export async function saveActivity(activity) {
  try {
    const res = await post('/activities', activity);
    return { ...res, queued: false };
  } catch (e) {
    if (e.status === 0) {
      saveOutbox([...outbox().filter((a) => a.client_uuid !== activity.client_uuid), activity]);
      return { queued: true };
    }
    throw e;
  }
}

export async function flushOutbox() {
  const list = outbox();
  if (!list.length || !token() || outboxUser == null) return 0;
  let sent = 0;
  const left = [];
  for (const a of list) {
    try { await post('/activities', a); sent++; } catch (e) { if (e.status === 0 || e.status >= 500) left.push(a); }
  }
  saveOutbox(left);
  return sent;
}
