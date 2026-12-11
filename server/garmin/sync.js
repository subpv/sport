// Imports activities from Garmin Connect for every linked user: on link, on "Sync now" and on a timer.
import { db } from '../db.js';
import { config } from '../config.js';
import { seal, unseal } from '../lib/secret.js';
import { parseGpx } from '../lib/gpx.js';
import { createActivity } from '../routes/activities.js';
import { redateTrophies } from '../lib/trophies.js';
import { login, finishMfa, apiClient, GarminError } from './client.js';
import { syncUser as stravaSync, dueUsers as stravaDue } from '../strava/sync.js';

const pendingMfa = new Map(); // userId -> { session, days, expires }
const running = new Set();

/** Garmin activity type -> app sport. */
export function sportOf(typeKey = '') {
  const t = String(typeKey).toLowerCase();
  if (/run/.test(t)) return 'run';
  if (/cycl|bik|ride|bmx/.test(t)) return 'ride';
  if (/walk/.test(t)) return 'walk';
  if (/hik|mountaineer/.test(t)) return 'hike';
  if (/swim/.test(t)) return 'swim';
  if (/strength/.test(t)) return 'gym';
  return 'other';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALL_FROM = '2000-01-01T00:00:00.000Z';
const LOOKBACK_DAYS = 30; // after a full sync, later syncs only look this far back (watches that sync late)

const gmt = (s) => (s ? Date.parse(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z')) : NaN);

export function status(userId) {
  const l = db.prepare('SELECT garmin_user, auto, status, error, last_sync, imported, import_from, created_at FROM garmin_links WHERE user_id = ?').get(userId);
  return { linked: !!l, mfaPending: pendingMfa.has(userId), syncing: running.has(userId), autoMinutes: config.garminSyncMin, ...(l || {}), auto: l ? !!l.auto : true };
}

/** Link with email + password. Returns { mfa: true } when Garmin wants a code. */
export async function link(userId, email, password, days = 7, auto = true) {
  if (!email || !password) throw new GarminError('Enter your Garmin email and password', 'credentials');
  const res = await login(String(email).trim(), String(password));
  if (res.mfa) {
    pendingMfa.set(userId, { session: res.mfa, days, auto, expires: Date.now() + 10 * 60000 });
    return { mfa: true };
  }
  return saveLink(userId, res.tokens, days, auto);
}

export async function mfa(userId, code) {
  const p = pendingMfa.get(userId);
  if (!p || p.expires < Date.now()) { pendingMfa.delete(userId); throw new GarminError('The code request expired. Start again.', 'mfa'); }
  const tokens = await finishMfa(p.session, code);
  pendingMfa.delete(userId);
  return saveLink(userId, tokens, p.days, p.auto);
}

async function saveLink(userId, tokens, days, auto = true) {
  let name = null;
  try { const pr = await apiClient(tokens).profile(); name = pr?.fullName || pr?.displayName || pr?.userName || null; } catch { /* optional */ }
  // days < 0 = everything Garmin has
  const from = Number(days) < 0 ? ALL_FROM : new Date(Date.now() - Math.max(0, Math.min(3650, Number(days) || 0)) * 86400000).toISOString();
  db.prepare(`INSERT INTO garmin_links (user_id, garmin_user, tokens, auto, status, error, import_from) VALUES (?, ?, ?, ?, 'ok', NULL, ?)
              ON CONFLICT(user_id) DO UPDATE SET garmin_user = excluded.garmin_user, tokens = excluded.tokens, auto = excluded.auto, status = 'ok', error = NULL, import_from = excluded.import_from`)
    .run(userId, name, seal(tokens), auto === false ? 0 : 1, from);
  const result = await syncSoon(userId).catch((e) => ({ error: e.message }));
  return { linked: true, ...result };
}

export function setAuto(userId, auto) {
  db.prepare('UPDATE garmin_links SET auto = ? WHERE user_id = ?').run(auto ? 1 : 0, userId);
}

export function unlink(userId) {
  pendingMfa.delete(userId);
  db.prepare('DELETE FROM garmin_links WHERE user_id = ?').run(userId);
}

/**
 * Sync, but answer within `ms`: a big history import keeps running in the background
 * (proxies like Cloudflare cut requests after 100 s). Returns { running: true } then.
 */
export function syncSoon(userId, ms = 20000) {
  const job = syncUser(userId);
  job.catch(() => {}); // a late failure is saved in garmin_links.status/error
  return Promise.race([job, sleep(ms).then(() => ({ running: true }))]);
}

/** Import new Garmin activities for one user. Returns { imported, skipped }. */
export async function syncUser(userId) {
  if (running.has(userId)) return { imported: 0, skipped: 0, busy: true };
  const l = db.prepare('SELECT * FROM garmin_links WHERE user_id = ?').get(userId);
  if (!l) throw new GarminError('Garmin is not linked', 'not_linked');
  running.add(userId);
  let imported = 0, skipped = 0;
  try {
    let tokens;
    try { tokens = unseal(l.tokens); } catch { throw new GarminError('Saved Garmin login can\'t be read (server key changed). Link Garmin again.', 'relink'); }
    const api = apiClient(tokens, (t) => db.prepare('UPDATE garmin_links SET tokens = ? WHERE user_id = ?').run(seal(t), userId));
    const from = Date.parse(l.import_from);

    // Newest first; page back until we reach activities older than import_from.
    const list = [], PAGE = 100;
    for (let start = 0; start < 20000; start += PAGE) {
      const page = (await api.activities(start, PAGE)) || [];
      list.push(...page);
      if (page.length < PAGE || page.some((a) => gmt(a.startTimeGMT) < from)) break;
    }
    const fresh = list.filter((a) => a?.activityId && gmt(a.startTimeGMT) >= from)
      .filter((a) => !db.prepare('SELECT 1 FROM activities WHERE client_uuid = ?').get(`garmin-${a.activityId}`)) // ids are unique across the server
      .filter((a) => !db.prepare('SELECT 1 FROM deleted_imports WHERE user_id = ? AND client_uuid = ?').get(userId, `garmin-${a.activityId}`)) // you deleted it
      .sort((a, b) => gmt(a.startTimeGMT) - gmt(b.startTimeGMT)); // oldest first, so streaks/trophies build up in order

    for (const g of fresh) {
      const start = gmt(g.startTimeGMT);
      // Recorded on the phone too? Keep the phone version, don't post twice.
      const twin = db.prepare(`SELECT 1 FROM activities WHERE user_id = ? AND (source IS NULL OR source != 'garmin')
                               AND ABS(strftime('%s', start_time) - ?) < 600`).get(userId, Math.round(start / 1000));
      if (twin) { skipped++; continue; }
      const sport = sportOf(g.activityType?.typeKey);
      let track = [];
      if (sport !== 'gym' && sport !== 'other' && g.hasPolyline !== false) {
        if (fresh.length > 10) await sleep(300); // be gentle with Garmin during a big import
        try { track = parseGpx(await api.gpx(g.activityId)).track; } catch (e) { if (e.code === 'relink') throw e; }
      }
      const local = gmt(g.startTimeLocal);
      const hr = [g.averageHR && `Avg HR ${Math.round(g.averageHR)}`, g.maxHR && `max ${Math.round(g.maxHR)} bpm`, g.calories && `${Math.round(g.calories)} kcal`].filter(Boolean).join(' · ');
      createActivity(userId, {
        sport,
        title: g.activityName || undefined,
        description: [g.description, hr].filter(Boolean).join('\n\n') || undefined,
        start_time: new Date(start).toISOString(),
        tz_offset_min: Number.isFinite(local) ? Math.round((local - start) / 60000) : 0,
        elapsed_s: Math.round(g.elapsedDuration || g.duration || 0),
        moving_s: Math.round(g.movingDuration || g.duration || 0),
        distance_m: g.distance || 0,
        elev_gain_m: g.elevationGain || 0,
        track: track.length > 1 ? track : undefined,
        client_uuid: `garmin-${g.activityId}`,
        // Coach feedback only for fresh workouts, never for an import of the past.
        coach_feedback: Date.now() - start < 48 * 3600e3,
      }, { source: 'garmin' });
      imported++;
      db.prepare('UPDATE garmin_links SET imported = imported + 1 WHERE user_id = ?').run(userId); // live progress
    }
    // History is in: from now on only look back LOOKBACK_DAYS (never further back than the user chose).
    if (imported) redateTrophies(userId); // older activities came in: date trophies by when they were earned
    const next = new Date(Math.max(from, Date.now() - LOOKBACK_DAYS * 86400000)).toISOString();
    db.prepare(`UPDATE garmin_links SET status = 'ok', error = NULL, last_sync = datetime('now'), import_from = ? WHERE user_id = ?`).run(next, userId);
    return { imported, skipped };
  } catch (e) {
    const st = e.code === 'relink' ? 'relink' : 'error';
    db.prepare('UPDATE garmin_links SET status = ?, error = ?, last_sync = datetime(\'now\') WHERE user_id = ?').run(st, e.message.slice(0, 300), userId);
    throw e;
  } finally {
    running.delete(userId);
  }
}

/** Background sync for all linked users, one after another. */
export function startGarminSync() {
  if (!config.garminSyncMin) return;
  const tick = async () => {
    const users = db.prepare(`SELECT user_id FROM garmin_links WHERE status != 'relink' AND auto = 1`).all();
    for (const { user_id } of users) {
      try {
        const r = await syncUser(user_id);
        if (r.imported) console.log(`[garmin] user ${user_id}: imported ${r.imported}`);
      } catch (e) { console.warn(`[garmin] user ${user_id}: ${e.message}`); }
    }
    for (const { user_id } of stravaDue()) {
      try {
        const r = await stravaSync(user_id);
        if (r.imported) console.log(`[strava] user ${user_id}: imported ${r.imported}`);
      } catch (e) { console.warn(`[strava] user ${user_id}: ${e.message}`); }
    }
  };
  setTimeout(tick, 30000).unref();
  setInterval(tick, config.garminSyncMin * 60000).unref();
}
