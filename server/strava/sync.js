// Strava import: each user logs in with Strava once (OAuth), then their activities are imported:
// once, or kept in sync on the same timer as Garmin. Needs your own (free) Strava API app:
// STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET. Strava's API limits (100 requests per 15 min) are
// handled by pausing and carrying on at the next run.
import { randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { config } from '../config.js';
import { seal, unseal } from '../lib/secret.js';
import { createActivity } from '../routes/activities.js';
import { redateTrophies } from '../lib/trophies.js';

const OAUTH = (process.env.STRAVA_OAUTH_URL || 'https://www.strava.com').replace(/\/+$/, '');
const API = (process.env.STRAVA_API_URL || 'https://www.strava.com/api/v3').replace(/\/+$/, '');
const ALL_FROM = '2000-01-01T00:00:00.000Z';
const LOOKBACK_DAYS = 30;

export class StravaError extends Error {
  constructor(message, code = 'error') { super(message); this.code = code; }
}

const pending = new Map(); // state -> { userId, days, auto, web, expires }
const running = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const configured = () => !!(config.stravaClientId && config.stravaClientSecret);

/** Strava sport_type -> app sport. */
export function sportOf(type = '') {
  const t = String(type).toLowerCase();
  if (/run/.test(t)) return 'run';
  if (/ride|cycl|bike|velomobile|handcycle/.test(t)) return 'ride';
  if (/walk/.test(t)) return 'walk';
  if (/hike/.test(t)) return 'hike';
  if (/swim/.test(t)) return 'swim';
  if (/weight|crossfit/.test(t)) return 'gym';
  return 'other';
}

export function status(userId) {
  const l = db.prepare('SELECT athlete, auto, status, error, last_sync, imported, import_from, done, created_at FROM strava_links WHERE user_id = ?').get(userId);
  return { configured: configured(), linked: !!l, syncing: running.has(userId), autoMinutes: config.garminSyncMin, ...(l || {}), auto: l ? !!l.auto : true };
}

// ---- OAuth -----------------------------------------------------------------------------------
export function redirectUri(req) {
  const base = config.publicUrl || `${req.protocol}://${req.get('host')}`;
  return `${base}/api/strava/callback`;
}

/** Start linking: returns the Strava login URL. */
export function connectUrl(userId, req, { days = 7, auto = true, web = true } = {}) {
  if (!configured()) throw new StravaError('Strava is not set up on this server', 'not_configured');
  for (const [k, v] of pending) if (v.expires < Date.now()) pending.delete(k);
  const state = randomBytes(16).toString('hex');
  pending.set(state, { userId, days: Number(days), auto: auto !== false, web: !!web, expires: Date.now() + 15 * 60000 });
  const q = new URLSearchParams({
    client_id: config.stravaClientId, response_type: 'code', redirect_uri: redirectUri(req),
    approval_prompt: 'auto', scope: 'read,activity:read_all', state,
  });
  return `${OAUTH}/oauth/authorize?${q}`;
}

async function tokenRequest(body) {
  const r = await fetch(`${OAUTH}/oauth/token`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: config.stravaClientId, client_secret: config.stravaClientSecret, ...body }),
  }).catch(() => { throw new StravaError('Can\'t reach Strava'); });
  const j = await r.json().catch(() => ({}));
  if (r.status === 400 || r.status === 401) throw new StravaError('Strava refused the login. Connect again.', 'relink');
  if (!r.ok || !j.access_token) throw new StravaError(`Strava login failed (${r.status})`);
  return j;
}

/** OAuth callback. Returns { web } so the route knows where to send the browser. */
export async function finishConnect({ state, code, error, scope }) {
  const p = pending.get(state);
  pending.delete(state);
  if (!p || p.expires < Date.now()) throw new StravaError('This Strava login link expired. Start again in Sport.');
  if (error || !code) return { ...p, cancelled: true };
  if (scope && !/activity:read/.test(scope)) throw new StravaError('Allow Sport to see your activities (tick the box on Strava) and try again.');
  const t = await tokenRequest({ code, grant_type: 'authorization_code' });
  const name = [t.athlete?.firstname, t.athlete?.lastname].filter(Boolean).join(' ') || null;
  const from = p.days < 0 ? ALL_FROM : new Date(Date.now() - Math.max(0, Math.min(3650, p.days || 0)) * 86400000).toISOString();
  db.prepare(`INSERT INTO strava_links (user_id, athlete, tokens, auto, status, error, import_from, done) VALUES (?, ?, ?, ?, 'ok', NULL, ?, 0)
              ON CONFLICT(user_id) DO UPDATE SET athlete = excluded.athlete, tokens = excluded.tokens, auto = excluded.auto,
              status = 'ok', error = NULL, import_from = excluded.import_from, done = 0`)
    .run(p.userId, name, seal({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at }), p.auto ? 1 : 0, from);
  syncUser(p.userId).catch(() => {}); // runs in the background; progress shows in Settings
  return p;
}

export function setAuto(userId, auto) {
  db.prepare('UPDATE strava_links SET auto = ? WHERE user_id = ?').run(auto ? 1 : 0, userId);
}

export async function unlink(userId) {
  const l = db.prepare('SELECT tokens FROM strava_links WHERE user_id = ?').get(userId);
  db.prepare('DELETE FROM strava_links WHERE user_id = ?').run(userId);
  if (!l) return;
  try { // also remove Sport's access on Strava's side
    const t = unseal(l.tokens);
    await fetch(`${OAUTH}/oauth/deauthorize`, { method: 'POST', headers: { authorization: `Bearer ${t.access_token}` } });
  } catch { /* fine: the user can remove it on strava.com too */ }
}

// ---- API -------------------------------------------------------------------------------------
function apiClient(userId, tokens) {
  async function token() {
    if (tokens.expires_at * 1000 > Date.now() + 60000) return tokens.access_token;
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
    tokens = { access_token: t.access_token, refresh_token: t.refresh_token || tokens.refresh_token, expires_at: t.expires_at };
    db.prepare('UPDATE strava_links SET tokens = ? WHERE user_id = ?').run(seal(tokens), userId);
    return tokens.access_token;
  }
  async function get(path) {
    const r = await fetch(API + path, { headers: { authorization: `Bearer ${await token()}` } })
      .catch(() => { throw new StravaError('Can\'t reach Strava'); });
    if (r.status === 429) throw new StravaError('Strava\'s request limit reached. The import carries on by itself in a while.', 'limited');
    if (r.status === 401) throw new StravaError('Strava access was removed. Connect again.', 'relink');
    if (r.status === 404) return null;
    if (!r.ok) throw new StravaError(`Strava error ${r.status}`);
    return r.json();
  }
  return {
    activities: (after, page) => get(`/athlete/activities?after=${after}&page=${page}&per_page=200`),
    streams: (id) => get(`/activities/${id}/streams?keys=latlng,altitude,time&key_by_type=true`),
  };
}

/** Strava streams -> app track [lat, lon, ele, t, 0]. */
export function streamsToTrack(s) {
  const ll = s?.latlng?.data || [], tm = s?.time?.data || [], al = s?.altitude?.data || [];
  const track = [];
  for (let i = 0; i < ll.length; i++) {
    if (!Array.isArray(ll[i])) continue;
    track.push([ll[i][0], ll[i][1], al[i] ?? null, tm[i] ?? i, 0]);
  }
  return track;
}

/** Import new Strava activities for one user. */
export async function syncUser(userId) {
  if (running.has(userId)) return { imported: 0, skipped: 0, busy: true };
  const l = db.prepare('SELECT * FROM strava_links WHERE user_id = ?').get(userId);
  if (!l) throw new StravaError('Strava is not linked', 'not_linked');
  running.add(userId);
  let imported = 0, skipped = 0;
  try {
    let tokens;
    try { tokens = unseal(l.tokens); } catch { throw new StravaError('Saved Strava login can\'t be read (server key changed). Connect again.', 'relink'); }
    const api = apiClient(userId, tokens);
    const from = Date.parse(l.import_from);

    const list = [];
    for (let page = 1; page <= 100; page++) {
      const batch = (await api.activities(Math.floor(from / 1000), page)) || [];
      list.push(...batch);
      if (batch.length < 200) break;
    }
    const fresh = list.filter((a) => a?.id && !db.prepare('SELECT 1 FROM activities WHERE user_id = ? AND client_uuid = ?').get(userId, `strava-${a.id}`))
      .filter((a) => !db.prepare('SELECT 1 FROM deleted_imports WHERE user_id = ? AND client_uuid = ?').get(userId, `strava-${a.id}`)) // you deleted it
      .sort((a, b) => Date.parse(a.start_date) - Date.parse(b.start_date));

    for (const a of fresh) {
      const start = Date.parse(a.start_date);
      // Already here from the phone or Garmin? Don't post it twice.
      const twin = db.prepare(`SELECT 1 FROM activities WHERE user_id = ? AND (source IS NULL OR source != 'strava')
                               AND ABS(strftime('%s', start_time) - ?) < 600`).get(userId, Math.round(start / 1000));
      if (twin) { skipped++; continue; }
      const sport = sportOf(a.sport_type || a.type);
      let track = [];
      if (a.map?.summary_polyline && !a.manual) {
        if (fresh.length > 10) await sleep(300);
        track = streamsToTrack(await api.streams(a.id)); // 'limited' stops here; the rest comes next run
      }
      const hr = [a.average_heartrate && `Avg HR ${Math.round(a.average_heartrate)}`, a.max_heartrate && `max ${Math.round(a.max_heartrate)} bpm`,
        a.calories && `${Math.round(a.calories)} kcal`].filter(Boolean).join(' · ');
      createActivity(userId, {
        sport,
        title: a.name || undefined,
        description: [a.description, hr].filter(Boolean).join('\n\n') || undefined,
        start_time: new Date(start).toISOString(),
        tz_offset_min: Math.round((Number(a.utc_offset) || 0) / 60),
        elapsed_s: a.elapsed_time || 0,
        moving_s: a.moving_time || a.elapsed_time || 0,
        distance_m: a.distance || 0,
        elev_gain_m: a.total_elevation_gain || 0,
        visibility: a.private || a.visibility === 'only_me' ? 'private' : 'everyone',
        track: track.length > 1 ? track : undefined,
        client_uuid: `strava-${a.id}`,
        coach_feedback: Date.now() - start < 48 * 3600e3,
      }, { source: 'strava' });
      imported++;
      db.prepare('UPDATE strava_links SET imported = imported + 1 WHERE user_id = ?').run(userId);
    }
    if (imported) redateTrophies(userId); // older activities came in: date trophies by when they were earned
    const next = new Date(Math.max(from, Date.now() - LOOKBACK_DAYS * 86400000)).toISOString();
    db.prepare(`UPDATE strava_links SET status = 'ok', error = NULL, last_sync = datetime('now'), import_from = ?, done = 1 WHERE user_id = ?`).run(next, userId);
    return { imported, skipped };
  } catch (e) {
    const st = ['relink', 'limited'].includes(e.code) ? e.code : 'error';
    db.prepare('UPDATE strava_links SET status = ?, error = ?, last_sync = datetime(\'now\') WHERE user_id = ?').run(st, e.message.slice(0, 300), userId);
    throw e;
  } finally {
    running.delete(userId);
  }
}

/** Who the background timer should sync: everyone with auto on, plus unfinished one-time imports. */
export const dueUsers = () => db.prepare(`SELECT user_id FROM strava_links WHERE status != 'relink' AND (auto = 1 OR done = 0)`).all();
