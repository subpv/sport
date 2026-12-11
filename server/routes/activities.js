import { Router } from 'express';
import multer from 'multer';
import { join, extname } from 'node:path';
import { unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { db, json, tx } from '../db.js';
import { config } from '../config.js';
import { cleanTrack, summarize, bestEfforts, splits, downsample } from '../lib/geo.js';
import { evaluateTrophies } from '../lib/trophies.js';
import { computeStreaks } from '../lib/streaks.js';
import { flyoverAvailable, flyoverStatus, queueFlyover } from '../lib/flyover.js';
import { hydrationFor } from '../lib/hydration.js';
import { FRIEND_IDS, areFriends } from '../lib/friends.js';

const r = Router();
export const SPORTS = ['run', 'ride', 'walk', 'hike', 'swim', 'gym', 'other'];
const mediaDir = join(config.dataDir, 'media');

const upload = multer({
  storage: multer.diskStorage({
    destination: mediaDir,
    filename: (req, file, cb) => cb(null, randomBytes(12).toString('hex') + (extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '')),
  }),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^(image|video)\//.test(file.mimetype)),
});

function cleanGym(gym) {
  if (!gym || !Array.isArray(gym.exercises)) return null;
  const exercises = gym.exercises.slice(0, 40).map((ex) => ({
    name: String(ex.name || '').slice(0, 80),
    equipment: ex.equipment ? String(ex.equipment).slice(0, 80) : null,
    effort: ['easy', 'ok', 'hard', 'failed'].includes(ex.effort) ? ex.effort : null,
    notes: ex.notes ? String(ex.notes).slice(0, 300) : null,
    sets: (Array.isArray(ex.sets) ? ex.sets : []).slice(0, 20).map((s) => ({
      reps: Math.max(0, Math.round(Number(s.reps) || 0)),
      weight_kg: Math.max(0, Math.round((Number(s.weight_kg) || 0) * 100) / 100),
      done: s.done !== false,
    })),
  })).filter((e) => e.name);
  // where it happened: a real gym on this server (its name is kept too, in case the gym is deleted later)
  const place = Number(gym.gym_id) ? db.prepare('SELECT id, name FROM gyms WHERE id = ?').get(Number(gym.gym_id)) : null;
  return place ? { exercises, gym_id: place.id, gym_name: place.name } : { exercises };
}

const volumeOf = (gym) => (gym?.exercises || []).reduce((v, ex) => v + ex.sets.filter((s) => s.done).reduce((a, s) => a + s.reps * s.weight_kg, 0), 0);

/** Shape used everywhere in the UI. `full` adds the complete track and splits. */
/** Comments with their likes, oldest first. limit: only the newest n. */
function commentsOf(activityId, viewerId, limit = -1) {
  return db.prepare(`SELECT c.id, c.text, c.created_at, u.id user_id, u.display_name, u.avatar_color, u.avatar_v,
      (SELECT COUNT(*) FROM comment_likes l WHERE l.comment_id = c.id) likes,
      EXISTS (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = ?) liked
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.activity_id = ? ORDER BY c.id DESC LIMIT ?`)
    .all(viewerId, activityId, limit).reverse().map((c) => ({ ...c, liked: !!c.liked }));
}

export function present(a, viewerId, full = false) {
  const track = json(a.track, []);
  const gym = json(a.gym, null);
  if (gym?.gym_id) gym.gym_name = db.prepare('SELECT name FROM gyms WHERE id = ?').get(gym.gym_id)?.name || gym.gym_name; // renamed since
  const out = {
    id: a.id, sport: a.sport, title: a.title, description: a.description,
    start_time: a.start_time, tz_offset_min: a.tz_offset_min,
    elapsed_s: a.elapsed_s, moving_s: a.moving_s, distance_m: a.distance_m, elev_gain_m: a.elev_gain_m,
    volume_kg: a.volume_kg, visibility: a.visibility, source: a.source || null,
    bests: json(a.bests, {}),
    gym,
    route: track.length > 1 ? downsample(track, full ? 400 : 120) : null,
    user: { id: a.user_id, display_name: a.display_name, username: a.username, avatar_color: a.avatar_color, avatar_v: a.avatar_v },
    kudos: db.prepare('SELECT COUNT(*) n FROM kudos WHERE activity_id = ?').get(a.id).n,
    kudoed: !!db.prepare('SELECT 1 FROM kudos WHERE activity_id = ? AND user_id = ?').get(a.id, viewerId),
    comment_count: db.prepare('SELECT COUNT(*) n FROM comments WHERE activity_id = ?').get(a.id).n,
    media: db.prepare('SELECT id, kind, mime FROM media WHERE activity_id = ? ORDER BY id').all(a.id),
    mine: a.user_id === viewerId,
  };
  // how it felt and the coach plan behind it are only for the athlete, not for friends
  if (out.mine) Object.assign(out, { feeling: a.feeling, plan_session_id: a.plan_session_id });
  if (!full && out.comment_count) out.comments_preview = commentsOf(a.id, viewerId, 3); // the feed shows the newest right away
  if (full) {
    out.track = track;
    out.splits = a.sport === 'run' || a.sport === 'walk' || a.sport === 'hike' ? splits(track, 1000) : a.sport === 'ride' ? splits(track, 5000) : [];
    out.comments = commentsOf(a.id, viewerId);
    out.kudos_by = db.prepare('SELECT u.id, u.display_name, u.avatar_color, u.avatar_v FROM kudos k JOIN users u ON u.id = k.user_id WHERE k.activity_id = ?').all(a.id);
    if (out.mine) out.hydration = hydrationFor(a);
  }
  return out;
}

const SELECT = `SELECT a.*, u.display_name, u.username, u.avatar_color, u.avatar_v FROM activities a JOIN users u ON u.id = a.user_id`;

/** Yours, or a friend's shared activity. Strangers on the server see nothing. */
function loadVisible(id, viewerId) {
  const a = db.prepare(`${SELECT} WHERE a.id = ?`).get(id);
  if (!a) return null;
  if (a.user_id !== viewerId && (a.visibility === 'private' || !areFriends(a.user_id, viewerId))) return null;
  return a;
}

// ---- feed ---------------------------------------------------------------
r.get('/activities', (req, res) => {
  const limit = Math.min(50, Number(req.query.limit) || 20);
  const params = [req.user.id, req.user.id, req.user.id];
  let where = `(a.user_id = ? OR (a.visibility = 'everyone' AND a.user_id IN (${FRIEND_IDS})))`; // you and your friends
  if (req.query.user) { where += ' AND a.user_id = ?'; params.push(Number(req.query.user)); }
  if (req.query.sport) { where += ' AND a.sport = ?'; params.push(String(req.query.sport)); }
  if (req.query.before) { where += ' AND a.start_time < ?'; params.push(String(req.query.before)); }
  const rows = db.prepare(`${SELECT} WHERE ${where} ORDER BY a.start_time DESC LIMIT ${limit}`).all(...params);
  res.json(rows.map((a) => present(a, req.user.id)));
});

/** Your Garmin/Strava imports from the last 2 days that don't say how they felt yet: the app asks. */
r.get('/activities/feeling-due', (req, res) => {
  const since = new Date(Date.now() - 2 * 86400000).toISOString();
  res.json(db.prepare(`SELECT id, sport, title, start_time, tz_offset_min, distance_m, moving_s, elapsed_s, source FROM activities
    WHERE user_id = ? AND feeling IS NULL AND source IN ('garmin', 'strava') AND start_time >= ? ORDER BY start_time DESC LIMIT 5`).all(req.user.id, since));
});

r.get('/activities/:id', (req, res) => {
  const a = loadVisible(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: 'Activity not found' });
  res.json(present(a, req.user.id, true));
});

// ---- create / edit ------------------------------------------------------
r.post('/activities', (req, res) => {
  const out = createActivity(req.user.id, req.body || {});
  res.status(out.duplicate ? 200 : 201).json(out);
});

/**
 * Creates an activity for a user (used by the API and by watch imports).
 * Returns { activity, newTrophies, duplicate }.
 */
export function createActivity(userId, b, { source = null } = {}) {
  const sport = SPORTS.includes(b.sport) ? b.sport : 'other';

  if (b.client_uuid) {
    const existing = db.prepare('SELECT id FROM activities WHERE client_uuid = ? AND user_id = ?').get(String(b.client_uuid), userId);
    if (existing) return { activity: present(loadVisible(existing.id, userId), userId), newTrophies: [], duplicate: true };
  }

  const track = cleanTrack(b.track);
  const sum = track.length > 1 ? summarize(track) : null;
  const gym = sport === 'gym' ? cleanGym(b.gym) : null;
  const start = b.start_time && !Number.isNaN(Date.parse(b.start_time)) ? new Date(b.start_time).toISOString() : new Date().toISOString();

  const elapsed = Math.max(0, Math.round(Number(b.elapsed_s) || sum?.elapsed_s || 0));
  const row = {
    user_id: userId, sport,
    title: String(b.title || defaultTitle(sport, start, b.tz_offset_min)).slice(0, 120),
    description: b.description ? String(b.description).slice(0, 4000) : null,
    start_time: start,
    tz_offset_min: Math.round(Number(b.tz_offset_min) || 0),
    elapsed_s: elapsed,
    moving_s: sum ? Math.min(sum.moving_s || elapsed, elapsed || Infinity) : Math.round(Number(b.moving_s) || elapsed),
    distance_m: sum ? sum.distance_m : Math.max(0, Number(b.distance_m) || 0),
    elev_gain_m: sum ? sum.elev_gain_m : Math.max(0, Number(b.elev_gain_m) || 0),
    track: track.length > 1 ? JSON.stringify(track) : null,
    gym: gym ? JSON.stringify(gym) : null,
    bests: JSON.stringify(track.length > 1 ? bestEfforts(track, sport) : {}),
    volume_kg: Math.round(volumeOf(gym)),
    feeling: b.feeling ? Math.min(5, Math.max(1, Math.round(b.feeling))) : null,
    visibility: b.visibility === 'private' ? 'private' : 'everyone',
    plan_session_id: db.prepare('SELECT id FROM plan_sessions WHERE id = ? AND user_id = ?').get(Number(b.plan_session_id) || 0, userId)?.id ?? null, // only your own plan
    client_uuid: b.client_uuid ? String(b.client_uuid).slice(0, 64) : null,
    source,
  };

  const id = tx(() => {
    const cols = Object.keys(row);
    const info = db.prepare(`INSERT INTO activities (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...Object.values(row));
    const id = Number(info.lastInsertRowid);
    if (row.plan_session_id) db.prepare('UPDATE plan_sessions SET activity_id = ? WHERE id = ? AND user_id = ?').run(id, row.plan_session_id, userId);
    return id;
  });

  const newTrophies = evaluateTrophies(userId, id);
  const out = { activity: present(loadVisible(id, userId), userId), newTrophies, duplicate: false };
  if (!source) out.celebration = celebration(userId, id, row);
  return out;
}

/** What the "saved!" screen shows: streak, how many activities so far, and new personal records. */
function celebration(userId, id, row) {
  const count = db.prepare('SELECT COUNT(*) n FROM activities WHERE user_id = ?').get(userId).n;
  const mine = JSON.parse(row.bests || '{}');
  const prs = [];
  if (Object.keys(mine).length) {
    const others = db.prepare('SELECT bests FROM activities WHERE user_id = ? AND sport = ? AND id != ?').all(userId, row.sport, id);
    for (const [dist, t] of Object.entries(mine)) {
      const prev = others.map((o) => JSON.parse(o.bests || '{}')[dist]).filter(Boolean);
      if (prev.length && t < Math.min(...prev)) prs.push({ distance_m: Number(dist), time_s: t, previous_s: Math.min(...prev) });
    }
  }
  return { streak: computeStreaks(userId, row.tz_offset_min || 0), count, prs, hydration: hydrationFor({ ...row, user_id: userId }) };
}

function defaultTitle(sport, iso, tz = 0) {
  const h = new Date(Date.parse(iso) + (Number(tz) || 0) * 60000).getUTCHours();
  const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 14 ? 'Lunch' : h < 18 ? 'Afternoon' : h < 22 ? 'Evening' : 'Night';
  const name = { run: 'Run', ride: 'Ride', walk: 'Walk', hike: 'Hike', swim: 'Swim', gym: 'Gym Session', other: 'Workout' }[sport];
  return `${part} ${name}`;
}

r.patch('/activities/:id', (req, res) => {
  const a = db.prepare('SELECT * FROM activities WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: 'Activity not found' });
  const b = req.body || {};
  const set = {};
  if (b.title != null) set.title = String(b.title).slice(0, 120);
  if (b.description != null) set.description = String(b.description).slice(0, 4000);
  if (b.visibility) set.visibility = b.visibility === 'private' ? 'private' : 'everyone';
  if (b.sport && SPORTS.includes(b.sport) && b.sport !== a.sport && a.sport !== 'gym' && b.sport !== 'gym') {
    set.sport = b.sport;
    const track = json(a.track, []);
    set.bests = JSON.stringify(track.length > 1 ? bestEfforts(track, b.sport) : {}); // best efforts are per sport
  }
  if (b.feeling != null) set.feeling = Math.min(5, Math.max(1, Math.round(b.feeling))) || null;
  if (b.gym && a.sport === 'gym') { const g = cleanGym(b.gym); set.gym = JSON.stringify(g); set.volume_kg = Math.round(volumeOf(g)); }
  const keys = Object.keys(set);
  if (keys.length) db.prepare(`UPDATE activities SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(set), a.id);
  if (set.sport) evaluateTrophies(req.user.id, a.id);
  res.json(present(loadVisible(a.id, req.user.id), req.user.id, true));
});

r.delete('/activities/:id', async (req, res) => {
  const a = db.prepare('SELECT id, source, client_uuid FROM activities WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: 'Activity not found' });
  // deleted on purpose: Garmin/Strava syncs must not import it again
  if (a.source && a.client_uuid) db.prepare('INSERT OR IGNORE INTO deleted_imports (user_id, client_uuid) VALUES (?, ?)').run(req.user.id, a.client_uuid);
  const files = db.prepare('SELECT filename FROM media WHERE activity_id = ?').all(a.id);
  db.prepare('DELETE FROM activities WHERE id = ?').run(a.id);
  db.prepare('DELETE FROM trophies WHERE user_id = ? AND activity_id = ?').run(req.user.id, a.id);
  await Promise.all(files.map((f) => unlink(join(mediaDir, f.filename)).catch(() => {})));
  evaluateTrophies(req.user.id);
  res.json({ ok: true });
});

// ---- media (photos, your own videos, generated 3D flyovers) ---------------
// The 3D flyover video is made on the server (lib/flyover.js); the owner asks, everyone can watch it.
r.get('/activities/:id/flyover', async (req, res) => {
  const a = db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: 'Activity not found' });
  res.json({ available: await flyoverAvailable(), ...flyoverStatus(a.id) });
});
r.post('/activities/:id/flyover', async (req, res) => {
  const a = db.prepare('SELECT id, track FROM activities WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: 'Activity not found' });
  if (!a.track) return res.status(400).json({ error: 'This activity has no GPS track' });
  if (!(await flyoverAvailable())) return res.status(503).json({ error: 'This server cannot make videos' });
  res.status(202).json({ available: true, ...queueFlyover(a.id) });
});

r.post('/activities/:id/media', upload.array('files', 10), (req, res) => {
  const a = db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!a) {
    for (const f of req.files || []) unlink(f.path).catch(() => {});
    return res.status(404).json({ error: 'Activity not found' });
  }
  const ins = db.prepare('INSERT INTO media (activity_id, user_id, filename, mime, kind, size) VALUES (?, ?, ?, ?, ?, ?)');
  for (const f of req.files || []) {
    const kind = req.body.kind === 'flyover' ? 'flyover' : f.mimetype.startsWith('video/') ? 'video' : 'photo';
    ins.run(a.id, req.user.id, f.filename, f.mimetype, kind, f.size);
  }
  res.json(db.prepare('SELECT id, kind, mime FROM media WHERE activity_id = ? ORDER BY id').all(a.id));
});

r.get('/media/:id', (req, res) => {
  const m = db.prepare('SELECT m.*, a.visibility, a.user_id owner FROM media m JOIN activities a ON a.id = m.activity_id WHERE m.id = ?').get(req.params.id);
  if (!m || (m.owner !== req.user.id && (m.visibility === 'private' || !areFriends(m.owner, req.user.id)))) return res.status(404).end();
  res.type(m.mime);
  res.sendFile(join(mediaDir, m.filename), { maxAge: '30d', immutable: true });
});

r.delete('/media/:id', async (req, res) => {
  const m = db.prepare('SELECT * FROM media WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!m) return res.status(404).json({ error: 'Not found' });
  db.prepare('DELETE FROM media WHERE id = ?').run(m.id);
  await unlink(join(mediaDir, m.filename)).catch(() => {});
  res.json({ ok: true });
});

// ---- social ---------------------------------------------------------------
r.post('/activities/:id/kudos', (req, res) => {
  const a = loadVisible(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: 'Not found' });
  const has = db.prepare('SELECT 1 FROM kudos WHERE activity_id = ? AND user_id = ?').get(a.id, req.user.id);
  if (has) db.prepare('DELETE FROM kudos WHERE activity_id = ? AND user_id = ?').run(a.id, req.user.id);
  else if (a.user_id !== req.user.id) {
    db.prepare('INSERT INTO kudos (activity_id, user_id) VALUES (?, ?)').run(a.id, req.user.id);
    evaluateTrophies(a.user_id);
  }
  res.json({ kudos: db.prepare('SELECT COUNT(*) n FROM kudos WHERE activity_id = ?').get(a.id).n, kudoed: !has && a.user_id !== req.user.id });
});

r.post('/activities/:id/comments', (req, res) => {
  const a = loadVisible(req.params.id, req.user.id);
  const text = String(req.body?.text || '').trim().slice(0, 1000);
  if (!a) return res.status(404).json({ error: 'Not found' });
  if (!text) return res.status(400).json({ error: 'Empty comment' });
  db.prepare('INSERT INTO comments (activity_id, user_id, text) VALUES (?, ?, ?)').run(a.id, req.user.id, text);
  res.status(201).json(present(a, req.user.id, true).comments);
});

/** Like / unlike someone else's comment. */
r.post('/comments/:id/like', (req, res) => {
  const c = db.prepare('SELECT id, activity_id, user_id FROM comments WHERE id = ?').get(req.params.id);
  if (!c || !loadVisible(c.activity_id, req.user.id)) return res.status(404).json({ error: 'Not found' });
  if (c.user_id === req.user.id) return res.status(400).json({ error: "You can't like your own comment" });
  const had = db.prepare('SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?').get(c.id, req.user.id);
  if (had) db.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?').run(c.id, req.user.id);
  else db.prepare('INSERT INTO comment_likes (comment_id, user_id) VALUES (?, ?)').run(c.id, req.user.id);
  res.json({ likes: db.prepare('SELECT COUNT(*) n FROM comment_likes WHERE comment_id = ?').get(c.id).n, liked: !had });
});

r.delete('/comments/:id', (req, res) => {
  db.prepare('DELETE FROM comments WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

export default r;
