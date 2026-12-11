// Coach requests can take a minute, so they run as background jobs the app polls.
import { randomUUID } from 'node:crypto';
import { db, json, tx } from '../db.js';
import { config } from '../config.js';
import { askClaude, extractJson } from './claude.js';
import { mockReply } from './mock.js';
import { limits, mockTick } from './limits.js';
import { buildCoachContext, getProfile, languageRule, userLang } from './context.js';
import { hydrationFor } from '../lib/hydration.js';
import { weatherText } from '../lib/weather.js';
import { COACH_SYSTEM, planPrompt, workoutPrompt, chatPrompt, feedbackPrompt } from './prompts.js';
import { todayLocal } from '../lib/streaks.js';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localTitle } from '../lib/titles.js';
import { SCAN_SYSTEM, scanPrompt, cleanValues, cleanDate, syncProfileWeight } from '../lib/body.js';

const SPORTS = ['run', 'ride', 'walk', 'hike', 'swim', 'gym', 'other'];

async function ask(kind, prompt, userId) {
  prompt += `\n\n${languageRule(userLang(userId))}`; // last word: answer in the app's language
  if (config.coachMode === 'mock') { mockTick(); return mockReply(kind, prompt); }
  return askClaude(COACH_SYSTEM, prompt);
}

export function createJob(userId, kind, input) {
  const id = randomUUID();
  db.prepare('INSERT INTO coach_jobs (id, user_id, kind, input) VALUES (?, ?, ?, ?)').run(id, userId, kind, JSON.stringify(input || {}));
  run(id).catch(() => {});
  return id;
}

export function getJob(id, userId) {
  const j = db.prepare('SELECT * FROM coach_jobs WHERE id = ? AND user_id = ?').get(id, userId);
  return j && { id: j.id, kind: j.kind, status: j.status, result: json(j.result), error: j.error, limits: limits() };
}

async function run(id) {
  const job = db.prepare('SELECT * FROM coach_jobs WHERE id = ?').get(id);
  db.prepare(`UPDATE coach_jobs SET status = 'running' WHERE id = ?`).run(id);
  try {
    const result = await HANDLERS[job.kind](job.user_id, json(job.input, {}));
    db.prepare(`UPDATE coach_jobs SET status = 'done', result = ?, finished_at = datetime('now') WHERE id = ?`).run(JSON.stringify(result ?? null), id);
  } catch (e) {
    console.error(`[coach] ${job.kind} job failed:`, e.message);
    db.prepare(`UPDATE coach_jobs SET status = 'error', error = ?, finished_at = datetime('now') WHERE id = ?`).run(e.message, id);
  }
}

// Jobs that were running when the server stopped will never finish: mark them failed.
db.prepare(`UPDATE coach_jobs SET status = 'error', error = 'Server restarted' WHERE status IN ('queued','running')`).run();
db.prepare(`DELETE FROM coach_jobs WHERE created_at < datetime('now', '-7 days')`).run();

const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

function cleanExercise(e) {
  return {
    name: String(e.name || 'Exercise').slice(0, 80),
    equipment: e.equipment ? String(e.equipment).slice(0, 80) : '',
    sets: Math.min(10, Math.max(1, Math.round(Number(e.sets) || 3))),
    reps: String(e.reps ?? '10').slice(0, 20),
    weight_kg: e.weight_kg == null || e.weight_kg === '' ? null : Math.max(0, Number(e.weight_kg) || 0),
    rest_s: Math.round(Number(e.rest_s) || 90),
    notes: e.notes ? String(e.notes).slice(0, 300) : '',
  };
}

function cleanSession(s) {
  return {
    sport: SPORTS.includes(s.sport) ? s.sport : 'other',
    title: String(s.title || 'Session').slice(0, 120),
    description: String(s.description || '').slice(0, 1500),
    intensity: ['easy', 'moderate', 'hard'].includes(s.intensity) ? s.intensity : 'moderate',
    duration_min: Math.round(Number(s.duration_min) || 0) || null,
    distance_km: s.distance_km ? Number(s.distance_km) : null,
    target: s.target ? String(s.target).slice(0, 200) : null,
    intervals: s.intervals ? String(s.intervals).slice(0, 300) : null,
    warmup: s.warmup ? String(s.warmup).slice(0, 500) : null,
    cooldown: s.cooldown ? String(s.cooldown).slice(0, 500) : null,
    exercises: Array.isArray(s.exercises) ? s.exercises.slice(0, 15).map(cleanExercise) : [],
  };
}

const HANDLERS = {
  async plan(userId, { weeks = 4, start_date, notes, tz = 0 }) {
    weeks = Math.min(16, Math.max(1, Math.round(weeks)));
    const start = /^\d{4}-\d{2}-\d{2}$/.test(start_date || '') ? start_date : todayLocal(tz);
    const dates = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
    const allowed = new Set(dates);
    const weather = await weatherText(userId, dates).catch(() => null);
    const ctx = buildCoachContext(userId, tz) + (weather ? `\n\n${weather}` : '');
    const plan = extractJson(await ask('plan', planPrompt(ctx, { weeks, dates: dates.map((d) => `${d} ${new Date(d + 'T00:00:00Z').toUTCString().slice(0, 3)}`), notes }), userId));
    const sessions = (plan.sessions || []).filter((s) => allowed.has(s.date));
    if (!sessions.length) throw new Error('The coach returned a plan without any sessions. Try again.');

    return tx(() => {
      // replace the remaining part of any active plan
      db.prepare('UPDATE plans SET active = 0 WHERE user_id = ? AND active = 1').run(userId);
      db.prepare('DELETE FROM plan_sessions WHERE user_id = ? AND activity_id IS NULL AND date >= ?').run(userId, start);
      const info = db.prepare('INSERT INTO plans (user_id, name, summary, start_date, weeks, raw) VALUES (?, ?, ?, ?, ?, ?)')
        .run(userId, String(plan.name || 'Training plan').slice(0, 120), String(plan.summary || '').slice(0, 2000), start, weeks, JSON.stringify(plan));
      const planId = Number(info.lastInsertRowid);
      const ins = db.prepare('INSERT INTO plan_sessions (plan_id, user_id, date, sport, title, details) VALUES (?, ?, ?, ?, ?, ?)');
      for (const s of sessions) {
        const c = cleanSession(s);
        ins.run(planId, userId, s.date, c.sport, c.title, JSON.stringify(c));
      }
      return { plan_id: planId };
    });
  },

  // gym_id: where they train today (default: the profile's gym). session_id: rewrite that session for this gym.
  async workout(userId, { focus, minutes, notes, tz = 0, date, gym_id, session_id }) {
    const ctx = buildCoachContext(userId, tz, { gymId: gym_id });
    const old = session_id ? db.prepare('SELECT * FROM plan_sessions WHERE id = ? AND user_id = ?').get(session_id, userId) : null;
    const adapt = old ? JSON.parse(old.details || '{}') : null;
    const w = extractJson(await ask('workout', workoutPrompt(ctx, { focus, minutes, notes, adapt }), userId));
    const c = { ...cleanSession({ ...w, sport: 'gym', intensity: adapt?.intensity || 'moderate' }), gym_id: gym_id || null };
    if (old) {
      db.prepare('UPDATE plan_sessions SET title = ?, details = ? WHERE id = ?').run(c.title, JSON.stringify(c), old.id);
      return { session_id: old.id };
    }
    const day = date || todayLocal(tz);
    const info = db.prepare('INSERT INTO plan_sessions (plan_id, user_id, date, sport, title, details) VALUES (NULL, ?, ?, ?, ?, ?)')
      .run(userId, day, 'gym', c.title, JSON.stringify(c));
    return { session_id: Number(info.lastInsertRowid) };
  },

  async chat(userId, { message, tz = 0 }) {
    const history = db.prepare('SELECT role, content FROM coach_messages WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(userId).reverse();
    // the user's own message is already stored; don't repeat it as history
    if (history.length && history[history.length - 1].role === 'user') history.pop();
    const weather = await weatherText(userId).catch(() => null);
    const ctx = buildCoachContext(userId, tz) + (weather ? `\n\n${weather}` : '');
    const reply = (await ask('chat', chatPrompt(ctx, history, message), userId)).trim();
    db.prepare(`INSERT INTO coach_messages (user_id, role, content) VALUES (?, 'coach', ?)`).run(userId, reply);
    return { reply };
  },

  async bodyscan(userId, { scan_id }) {
    const s = db.prepare('SELECT * FROM body_scans WHERE id = ? AND user_id = ?').get(scan_id, userId);
    if (!s?.file) throw new Error('Scan not found');
    const fail = (msg) => { db.prepare(`UPDATE body_scans SET status = 'error', error = ? WHERE id = ?`).run(msg.slice(0, 300), s.id); return new Error(msg); };
    let reply;
    try {
      if (config.coachMode === 'mock') { mockTick(); reply = await mockReply('bodyscan'); }
      else {
        const pages = [{ file: s.file, mime: s.mime }, ...json(s.files, [])];
        const att = await Promise.all(pages.map(async (p) => ({ mime: p.mime, data: await readFile(join(config.dataDir, 'media', 'body', p.file)) })));
        reply = await askClaude(SCAN_SYSTEM, scanPrompt(pages.length), att);
      }
    } catch (e) { throw fail(e.message); }
    let v;
    try { v = extractJson(reply); } catch { throw fail('Could not read the numbers on this scan. Enter them by hand or try a sharper photo.'); }
    if (v.error) throw fail(`The coach says: ${String(v.error).slice(0, 120)}`);
    const data = cleanValues(v);
    if (!Object.keys(data).length) throw fail('No values found on this scan. Enter them by hand or try a sharper photo.');
    const today = s.measured_at;
    const measured = cleanDate(v.measured_at, today);
    db.prepare(`UPDATE body_scans SET status = 'ok', error = NULL, data = ?, measured_at = ?, device = COALESCE(?, device), notes = COALESCE(notes, ?) WHERE id = ?`)
      .run(JSON.stringify(data), measured > today ? today : measured, v.device ? String(v.device).slice(0, 80) : null, v.notes ? String(v.notes).slice(0, 500) : null, s.id);
    syncProfileWeight(userId);
    return { scan_id: s.id, data };
  },

  async feedback(userId, { activity_id }) {
    const a = db.prepare('SELECT * FROM activities WHERE id = ? AND user_id = ?').get(activity_id, userId);
    if (!a) return null;
    const ps = a.plan_session_id ? db.prepare('SELECT title, details FROM plan_sessions WHERE id = ? AND user_id = ?').get(a.plan_session_id, userId) : null;
    const g = json(a.gym, null);
    const text = [
      `${a.sport} "${a.title}", ${(a.distance_m / 1000).toFixed(2)} km, moving ${Math.round((a.moving_s || a.elapsed_s) / 60)} min, +${Math.round(a.elev_gain_m)} m`,
      a.feeling ? `felt ${a.feeling}/5` : '',
      a.description ? `notes: ${a.description}` : '',
      g ? g.exercises.map((ex) => `${ex.name}: ${ex.sets.map((s) => `${s.reps}x${s.weight_kg}kg${s.done ? '' : ' (missed)'}`).join(', ')} ${ex.effort || ''}`).join('\n') : '',
    ].filter(Boolean).join('\n');
    const planned = ps ? `${ps.title}: ${JSON.stringify(json(ps.details, {}))}` : null;
    const hy = hydrationFor(a);
    const drink = hy ? `Estimated sweat loss ${hy.sweat_ml} ml; recommended to drink about ${hy.drink_ml} ml over the next 2-3 hours${hy.electrolytes ? ', with some electrolytes (salt), since it was long or sweaty' : ''}.` : null;
    const reply = (await ask('feedback', feedbackPrompt(buildCoachContext(userId, a.tz_offset_min), text, planned, drink), userId)).trim();
    const content = `**${userLang(userId) === 'de' ? `Zu „${localTitle(a.title, 'de')}“` : `About "${a.title}"`}**\n\n${reply}`;
    db.prepare(`INSERT INTO coach_messages (user_id, role, content) VALUES (?, 'coach', ?)`).run(userId, content);
    return { reply: content };
  },
};

/**
 * Feedback on the newest workout, asked only when the athlete opens the chat (no tokens for chats nobody reads).
 * Just the latest activity of the last 2 days, once; only for people who use the coach.
 */
export function feedbackOnOpen(userId) {
  if (!getProfile(userId)?.level) return null;
  const a = db.prepare(`SELECT id FROM activities WHERE user_id = ? AND start_time >= ? ORDER BY start_time DESC, id DESC LIMIT 1`)
    .get(userId, new Date(Date.now() - 48 * 3600e3).toISOString());
  if (!a) return null;
  const asked = db.prepare(`SELECT 1 FROM coach_jobs WHERE user_id = ? AND kind = 'feedback' AND json_extract(input, '$.activity_id') = ? AND status != 'error'`).get(userId, a.id);
  return asked ? null : createJob(userId, 'feedback', { activity_id: a.id });
}
