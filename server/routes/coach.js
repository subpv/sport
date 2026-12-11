import { Router } from 'express';
import { db, json } from '../db.js';
import { createJob, getJob, feedbackOnOpen } from '../coach/jobs.js';
import { getProfile } from '../coach/context.js';
import { todayLocal } from '../lib/streaks.js';
import { limits, refreshLimits } from '../coach/limits.js';
import { inRange } from '../lib/ranges.js';
import { geocode, weatherFor, attach, overview } from '../lib/weather.js';
import { userLang, ageFrom } from '../coach/context.js';

const r = Router();
const SPORTS = ['run', 'ride', 'walk', 'hike', 'swim', 'gym', 'other'];

/**
 * Body details (birthday, sex, weight, height, injuries) as columns to save.
 * Only the fields sent are returned, so a field left out keeps its saved value.
 * The app asks for the birthday and stores the age next to it; old app versions send only an age.
 */
function bodyRow(b, userId) {
  const row = {};
  if (b.age !== undefined && b.birthdate === undefined) row.age = inRange('age', b.age);
  if (b.sex !== undefined) row.sex = ['male', 'female'].includes(b.sex) ? b.sex : null;
  if (b.weight_kg !== undefined) row.weight_kg = inRange('weight_kg', b.weight_kg);
  if (b.height_cm !== undefined) row.height_cm = inRange('height_cm', b.height_cm);
  if (b.injuries !== undefined) row.injuries = b.injuries ? String(b.injuries).slice(0, 1000) : null;
  if (b.birthdate !== undefined) {
    const bd = String(b.birthdate || '').slice(0, 10);
    if (!bd) Object.assign(row, { birthdate: null, age: null });
    else {
      const age = ageFrom(bd);
      if (age == null || Number.isNaN(age)) throw Object.assign(new Error('Pick your birthday'), { status: 400 });
      Object.assign(row, { birthdate: bd, age: inRange('age', age) });
    }
  }
  // an age typed in an old app wins over a birthday that no longer matches it
  if (row.age !== undefined && row.birthdate === undefined) {
    const old = db.prepare('SELECT birthdate FROM coach_profiles WHERE user_id = ?').get(userId)?.birthdate;
    if (old && ageFrom(old) !== row.age) row.birthdate = null;
  }
  return row;
}

r.get('/coach/profile', (req, res) => res.json(getProfile(req.user.id)));

r.put('/coach/profile', async (req, res) => {
  const b = req.body || {};
  const num = (v, lo, hi) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.min(hi, Math.max(lo, Number(v))));
  let row;
  try { row = {
    sports: JSON.stringify((Array.isArray(b.sports) ? b.sports : []).filter((s) => SPORTS.includes(s))),
    goals: b.goals ? String(b.goals).slice(0, 2000) : null,
    level: ['beginner', 'intermediate', 'advanced'].includes(b.level) ? b.level : 'beginner',
    days_per_week: inRange('days_per_week', b.days_per_week) ?? 2, // matches the week streak: 2 days
    session_min: inRange('session_min', b.session_min) ?? 45,
    preferred_days: JSON.stringify((Array.isArray(b.preferred_days) ? b.preferred_days : []).map(Number).filter((d) => d >= 1 && d <= 7)),
    gym_id: num(b.gym_id, 1, 1e9),
    ...bodyRow(b, req.user.id),
  };
  } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  // Left out (the welcome flow) = keep the gym picked on the Gyms page.
  if (b.gym_id === undefined) delete row.gym_id;
  // City for the weather: looked up once. Left out of the request = keep the saved one.
  if (b.city !== undefined) {
    const city = String(b.city || '').trim().slice(0, 100);
    const old = db.prepare('SELECT city, lat, lon FROM coach_profiles WHERE user_id = ?').get(req.user.id);
    if (!city) Object.assign(row, { city: null, lat: null, lon: null });
    else if (old?.city && city === old.city && old.lat != null) { /* unchanged */ } else {
      let g;
      try { g = await geocode(city, userLang(req.user.id)); }
      catch { g = { city, lat: null, lon: null }; } // weather service down: look it up later
      if (!g) return res.status(400).json({ error: `Couldn't find "${city}". Check the spelling or add the country, e.g. "Freiburg, Germany".` });
      Object.assign(row, g);
    }
  }
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO coach_profiles (user_id, ${cols.join(',')}) VALUES (?, ${cols.map(() => '?').join(',')})
              ON CONFLICT(user_id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = datetime('now')`)
    .run(req.user.id, ...Object.values(row));
  res.json(getProfile(req.user.id));
});

// ---- jobs -----------------------------------------------------------------
/** Body details from the Body page (birthday, sex, weight, height, injuries): only what is sent changes. */
r.patch('/coach/profile', (req, res) => {
  let row;
  try { row = bodyRow(req.body || {}, req.user.id); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  const cols = Object.keys(row);
  if (cols.length) {
    // a new row from the Body page is not a filled-in coach profile: level stays empty, so onboarding still shows
    db.prepare(`INSERT INTO coach_profiles (user_id, level, ${cols.join(',')}) VALUES (?, NULL, ${cols.map(() => '?').join(',')})
                ON CONFLICT(user_id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = datetime('now')`)
      .run(req.user.id, ...Object.values(row));
  }
  res.json(getProfile(req.user.id));
});

r.post('/coach/plan', (req, res) => {
  if (!getProfile(req.user.id)?.level) return res.status(400).json({ error: 'Fill in your coach profile first' });
  const { weeks, start_date, notes, tz } = req.body || {};
  res.status(202).json({ job: createJob(req.user.id, 'plan', { weeks, start_date, notes: notes ? String(notes).slice(0, 1000) : '', tz: Number(tz) || 0 }) });
});

r.post('/coach/workout', (req, res) => {
  const { focus, minutes, notes, tz, gym_id, session_id } = req.body || {};
  if (gym_id && !db.prepare('SELECT 1 FROM gyms WHERE id = ?').get(gym_id)) return res.status(404).json({ error: 'Gym not found' });
  if (session_id && !db.prepare("SELECT 1 FROM plan_sessions WHERE id = ? AND user_id = ? AND sport = 'gym'").get(session_id, req.user.id)) return res.status(404).json({ error: 'Session not found' });
  res.status(202).json({ job: createJob(req.user.id, 'workout', {
    focus: focus ? String(focus).slice(0, 200) : '', minutes: Number(minutes) || 45, notes: notes ? String(notes).slice(0, 500) : '', tz: Number(tz) || 0,
    gym_id: Number(gym_id) || null, session_id: Number(session_id) || null,
  }) });
});

r.post('/coach/chat', (req, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 2000);
  if (!message) return res.status(400).json({ error: 'Empty message' });
  db.prepare(`INSERT INTO coach_messages (user_id, role, content) VALUES (?, 'user', ?)`).run(req.user.id, message);
  res.status(202).json({ job: createJob(req.user.id, 'chat', { message, tz: Number(req.body?.tz) || 0 }) });
});

// The chat was opened: now (and only now) the coach comments on the newest workout, if it hasn't yet.
r.post('/coach/feedback', (req, res) => res.json({ job: feedbackOnOpen(req.user.id) }));

r.get('/coach/jobs/:id', (req, res) => {
  const j = getJob(req.params.id, req.user.id);
  if (!j) return res.status(404).json({ error: 'Job not found' });
  res.json(j);
});

// Claude subscription limits (5-hour + weekly), shared by everyone on this server.
r.get('/coach/limits', async (req, res) => {
  await refreshLimits(req.query.refresh === '1').catch(() => {});
  res.json(limits());
});

r.get('/coach/messages', (req, res) => {
  res.json(db.prepare('SELECT id, role, content, created_at FROM coach_messages WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id).reverse());
});
r.delete('/coach/messages', (req, res) => {
  db.prepare('DELETE FROM coach_messages WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

// ---- plan & sessions ------------------------------------------------------
const presentSession = (s) => ({ id: s.id, plan_id: s.plan_id, date: s.date, sport: s.sport, title: s.title, details: json(s.details, {}), activity_id: s.activity_id, skipped: !!s.skipped });

r.get('/coach/plan', async (req, res) => {
  const plan = db.prepare('SELECT id, name, summary, start_date, weeks, raw, created_at FROM plans WHERE user_id = ? AND active = 1 ORDER BY id DESC LIMIT 1').get(req.user.id);
  if (!plan) return res.json(null);
  const w = await weatherFor(req.user.id).catch(() => null);
  const sessions = attach(w, db.prepare('SELECT * FROM plan_sessions WHERE plan_id = ? ORDER BY date, id').all(plan.id).map(presentSession));
  res.json({ id: plan.id, name: plan.name, summary: plan.summary, start_date: plan.start_date, weeks: plan.weeks, weekly_focus: json(plan.raw, {}).weekly_focus || [], created_at: plan.created_at, sessions, weather: overview(w), city: w?.city || null });
});

/** The forecast for the athlete's city (calendar strip, rain warnings). */
r.get('/coach/weather', async (req, res) => {
  const w = await weatherFor(req.user.id).catch(() => null);
  res.json(w ? { city: w.city, days: overview(w) } : null);
});

r.delete('/coach/plan', (req, res) => {
  db.prepare('UPDATE plans SET active = 0 WHERE user_id = ? AND active = 1').run(req.user.id);
  db.prepare('DELETE FROM plan_sessions WHERE user_id = ? AND activity_id IS NULL AND date >= ?').run(req.user.id, todayLocal(Number(req.query.tz) || 0));
  res.json({ ok: true });
});

/** Sessions for today (planned + one-off workouts) and the next few days. */
r.get('/coach/upcoming', async (req, res) => {
  const today = todayLocal(Number(req.query.tz) || 0);
  const rows = db.prepare(`SELECT * FROM plan_sessions WHERE user_id = ? AND date BETWEEN ? AND date(?, '+6 days') ORDER BY date, id`).all(req.user.id, today, today);
  const w = rows.length ? await weatherFor(req.user.id).catch(() => null) : null;
  res.json({ today, sessions: attach(w, rows.map(presentSession)), city: w?.city || null });
});

r.get('/coach/sessions/:id', async (req, res) => {
  const s = db.prepare('SELECT * FROM plan_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Session not found' });
  res.json(attach(await weatherFor(req.user.id).catch(() => null), [presentSession(s)])[0]);
});

r.patch('/coach/sessions/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM plan_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Session not found' });
  if (req.body?.skipped != null) db.prepare('UPDATE plan_sessions SET skipped = ? WHERE id = ?').run(req.body.skipped ? 1 : 0, s.id);
  if (req.body?.date && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)) db.prepare('UPDATE plan_sessions SET date = ? WHERE id = ?').run(req.body.date, s.id);
  res.json(presentSession(db.prepare('SELECT * FROM plan_sessions WHERE id = ?').get(s.id)));
});

/** Discard: a one-off coach workout is deleted; a session from the plan stays in the plan. */
r.delete('/coach/sessions/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM plan_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!s) return res.json({ deleted: false });
  if (s.plan_id == null && s.activity_id == null) {
    db.prepare('DELETE FROM plan_sessions WHERE id = ?').run(s.id);
    return res.json({ deleted: true });
  }
  res.json({ deleted: false, kept: 'planned' });
});

export default r;
