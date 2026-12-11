import { db, json } from '../db.js';
import { computeStreaks, localDate } from './streaks.js';

// Every trophy has a check(ctx) that returns true when it is earned.
// ctx is built once per evaluation from the user's activities, so adding trophies is cheap.
export const TROPHIES = [
  // getting started
  { id: 'first-activity', icon: '🎉', tier: 'bronze', name: 'First Step', desc: 'Record your first activity', check: (c) => c.count >= 1 },
  { id: 'first-run', icon: '👟', tier: 'bronze', name: 'Off and Running', desc: 'Complete your first run', check: (c) => c.bySport.run.count >= 1 },
  { id: 'first-gym', icon: '🏋️', tier: 'bronze', name: 'Iron Initiation', desc: 'Log your first gym session', check: (c) => c.bySport.gym.count >= 1 },
  { id: 'first-ride', icon: '🚴', tier: 'bronze', name: 'Two Wheels', desc: 'Complete your first ride', check: (c) => c.bySport.ride.count >= 1 },
  { id: 'all-rounder', icon: '🧩', tier: 'silver', name: 'All-Rounder', desc: 'Do 3 different sports', check: (c) => c.sportsDone >= 3 },

  // single-run distance
  { id: 'run-5k', icon: '5️⃣', tier: 'bronze', name: '5K Finisher', desc: 'Run 5 km in one go', check: (c) => c.bySport.run.longest >= 5000 },
  { id: 'run-10k', icon: '🔟', tier: 'silver', name: '10K Finisher', desc: 'Run 10 km in one go', check: (c) => c.bySport.run.longest >= 10000 },
  { id: 'run-half', icon: '🥈', tier: 'gold', name: 'Half Marathoner', desc: 'Run 21.1 km in one go', check: (c) => c.bySport.run.longest >= 21097 },
  { id: 'run-marathon', icon: '🏅', tier: 'platinum', name: 'Marathoner', desc: 'Run 42.2 km in one go', check: (c) => c.bySport.run.longest >= 42195 },

  // speed
  { id: 'sub30-5k', icon: '⚡', tier: 'bronze', name: 'Sub-30 5K', desc: 'Run 5 km in under 30 minutes', check: (c) => c.best.run[5000] < 1800 },
  { id: 'sub25-5k', icon: '⚡', tier: 'silver', name: 'Sub-25 5K', desc: 'Run 5 km in under 25 minutes', check: (c) => c.best.run[5000] < 1500 },
  { id: 'sub20-5k', icon: '🚀', tier: 'gold', name: 'Sub-20 5K', desc: 'Run 5 km in under 20 minutes', check: (c) => c.best.run[5000] < 1200 },
  { id: 'sub60-10k', icon: '⚡', tier: 'silver', name: 'Sub-60 10K', desc: 'Run 10 km in under an hour', check: (c) => c.best.run[10000] < 3600 },
  { id: 'sub50-10k', icon: '🚀', tier: 'gold', name: 'Sub-50 10K', desc: 'Run 10 km in under 50 minutes', check: (c) => c.best.run[10000] < 3000 },

  // totals
  { id: 'run-total-50', icon: '🛣️', tier: 'bronze', name: '50 km Club', desc: 'Run 50 km in total', check: (c) => c.bySport.run.distance >= 50000 },
  { id: 'run-total-250', icon: '🛣️', tier: 'silver', name: '250 km Club', desc: 'Run 250 km in total', check: (c) => c.bySport.run.distance >= 250000 },
  { id: 'run-total-1000', icon: '🌍', tier: 'gold', name: '1000 km Club', desc: 'Run 1000 km in total', check: (c) => c.bySport.run.distance >= 1000000 },
  { id: 'ride-total-500', icon: '🚵', tier: 'silver', name: 'Road Warrior', desc: 'Ride 500 km in total', check: (c) => c.bySport.ride.distance >= 500000 },
  { id: 'climb-1000', icon: '⛰️', tier: 'silver', name: 'Climber', desc: 'Climb 1000 m in total', check: (c) => c.elevTotal >= 1000 },
  { id: 'climb-everest', icon: '🏔️', tier: 'platinum', name: 'Everesting', desc: 'Climb 8849 m in total', check: (c) => c.elevTotal >= 8849 },

  // number of workouts: 10 … 1000 (ids count-25 / count-100 kept so earned ones stay)
  { id: 'count-10', icon: '✋', tier: 'bronze', name: 'Getting Going', desc: 'Record 10 activities', check: (c) => c.count >= 10 },
  { id: 'count-25', icon: '📅', tier: 'bronze', name: 'Regular', desc: 'Record 25 activities', check: (c) => c.count >= 25 },
  { id: 'count-50', icon: '🎯', tier: 'silver', name: 'Half Century', desc: 'Record 50 activities', check: (c) => c.count >= 50 },
  { id: 'count-100', icon: '💯', tier: 'gold', name: 'Centurion', desc: 'Record 100 activities', check: (c) => c.count >= 100 },
  { id: 'count-200', icon: '🧱', tier: 'gold', name: 'Double Century', desc: 'Record 200 activities', check: (c) => c.count >= 200 },
  { id: 'count-300', icon: '🛡️', tier: 'gold', name: 'Spartan', desc: 'Record 300 activities', check: (c) => c.count >= 300 },
  { id: 'count-500', icon: '💎', tier: 'platinum', name: 'Five Hundred', desc: 'Record 500 activities', check: (c) => c.count >= 500 },
  { id: 'count-750', icon: '🌟', tier: 'platinum', name: 'Relentless', desc: 'Record 750 activities', check: (c) => c.count >= 750 },
  { id: 'count-1000', icon: '🏆', tier: 'platinum', name: 'Legend', desc: 'Record 1000 activities', check: (c) => c.count >= 1000 },

  // gym
  { id: 'gym-10', icon: '💪', tier: 'bronze', name: 'Gym Regular', desc: 'Log 10 gym sessions', check: (c) => c.bySport.gym.count >= 10 },
  { id: 'gym-50', icon: '🦾', tier: 'gold', name: 'Gym Rat', desc: 'Log 50 gym sessions', check: (c) => c.bySport.gym.count >= 50 },
  { id: 'volume-10t', icon: '🏗️', tier: 'bronze', name: '10 Tonnes', desc: 'Lift 10,000 kg total volume', check: (c) => c.volumeTotal >= 10000 },
  { id: 'volume-100t', icon: '🐘', tier: 'silver', name: '100 Tonnes', desc: 'Lift 100,000 kg total volume', check: (c) => c.volumeTotal >= 100000 },
  { id: 'volume-1000t', icon: '🐋', tier: 'platinum', name: 'Megaton', desc: 'Lift 1,000,000 kg total volume', check: (c) => c.volumeTotal >= 1000000 },
  { id: 'bodyweight-bench', icon: '🛏️', tier: 'gold', name: 'Bodyweight Bench', desc: 'Bench press your own bodyweight', check: (c) => c.bodyweight && (c.prs.bench || 0) >= c.bodyweight },

  // streaks / habits
  // week streaks: weeks in a row with training on 2+ days
  { id: 'wstreak-2', icon: '🔥', tier: 'bronze', name: 'On Fire', desc: '2-week streak', check: (c) => c.streaks.week.longest >= 2 },
  { id: 'wstreak-4', icon: '🗓️', tier: 'bronze', name: 'Month of Motion', desc: '4-week streak', check: (c) => c.streaks.week.longest >= 4 },
  { id: 'wstreak-8', icon: '🔥', tier: 'silver', name: 'Two Months Strong', desc: '8-week streak', check: (c) => c.streaks.week.longest >= 8 },
  { id: 'wstreak-12', icon: '🗓️', tier: 'silver', name: 'Quarter Strong', desc: '12-week streak', check: (c) => c.streaks.week.longest >= 12 },
  { id: 'wstreak-26', icon: '☄️', tier: 'gold', name: 'Unstoppable', desc: '26-week streak', check: (c) => c.streaks.week.longest >= 26 },
  { id: 'wstreak-52', icon: '👑', tier: 'platinum', name: 'Year-Rounder', desc: '52-week streak', check: (c) => c.streaks.week.longest >= 52 },
  { id: 'early-bird', icon: '🌅', tier: 'bronze', name: 'Early Bird', desc: 'Start an activity between 4:00 and 7:00', check: (c) => c.earlyStart },
  { id: 'night-owl', icon: '🦉', tier: 'bronze', name: 'Night Owl', desc: 'Start an activity between 22:00 and 4:00', check: (c) => c.nightStart },
  { id: 'long-haul', icon: '⏳', tier: 'silver', name: 'Long Haul', desc: 'One activity lasting 2+ hours', check: (c) => c.longestMoving >= 7200 },

  // coach & social
  // `now`: earned by something other than an activity's date, so dated when it happens
  { id: 'plan-5', icon: '📋', tier: 'bronze', name: 'Coachable', desc: 'Complete 5 coach-planned sessions', check: (c) => c.planDone >= 5, now: true },
  { id: 'plan-25', icon: '🎓', tier: 'gold', name: "Coach's Favourite", desc: 'Complete 25 coach-planned sessions', check: (c) => c.planDone >= 25, now: true },
  { id: 'kudos-10', icon: '👏', tier: 'bronze', name: 'Crowd Pleaser', desc: 'Receive 10 kudos', check: (c) => c.kudosReceived >= 10, now: true },
];

const SPORTS = ['run', 'ride', 'walk', 'hike', 'swim', 'gym', 'other'];

// How far a locked trophy is: { value, goal, unit, pct }. `lower`: a time to get under.
const km1 = (m) => Math.floor(m / 100) / 10;
const P = (value, goal, unit = '') => ({ value, goal, unit });
const T = (best, goal) => ({ value: best ?? null, goal, unit: 'time', lower: true });
const PROGRESS = {
  'first-activity': (c) => P(c.count, 1), 'first-run': (c) => P(c.bySport.run.count, 1),
  'first-gym': (c) => P(c.bySport.gym.count, 1), 'first-ride': (c) => P(c.bySport.ride.count, 1),
  'all-rounder': (c) => P(c.sportsDone, 3),
  'run-5k': (c) => P(km1(c.bySport.run.longest), 5, 'km'), 'run-10k': (c) => P(km1(c.bySport.run.longest), 10, 'km'),
  'run-half': (c) => P(km1(c.bySport.run.longest), 21.1, 'km'), 'run-marathon': (c) => P(km1(c.bySport.run.longest), 42.2, 'km'),
  'sub30-5k': (c) => T(c.best.run[5000], 1800), 'sub25-5k': (c) => T(c.best.run[5000], 1500), 'sub20-5k': (c) => T(c.best.run[5000], 1200),
  'sub60-10k': (c) => T(c.best.run[10000], 3600), 'sub50-10k': (c) => T(c.best.run[10000], 3000),
  'run-total-50': (c) => P(km1(c.bySport.run.distance), 50, 'km'), 'run-total-250': (c) => P(km1(c.bySport.run.distance), 250, 'km'),
  'run-total-1000': (c) => P(km1(c.bySport.run.distance), 1000, 'km'), 'ride-total-500': (c) => P(km1(c.bySport.ride.distance), 500, 'km'),
  'climb-1000': (c) => P(Math.floor(c.elevTotal), 1000, 'm'), 'climb-everest': (c) => P(Math.floor(c.elevTotal), 8849, 'm'),
  'gym-10': (c) => P(c.bySport.gym.count, 10), 'gym-50': (c) => P(c.bySport.gym.count, 50),
  'volume-10t': (c) => P(Math.floor(c.volumeTotal / 100) / 10, 10, 't'), 'volume-100t': (c) => P(Math.floor(c.volumeTotal / 100) / 10, 100, 't'),
  'volume-1000t': (c) => P(Math.floor(c.volumeTotal / 100) / 10, 1000, 't'),
  'bodyweight-bench': (c) => (c.bodyweight ? P(c.prs.bench || 0, c.bodyweight, 'kg') : null),
  'long-haul': (c) => P(Math.floor(c.longestMoving), 7200, 'duration'),
  'plan-5': (c) => P(c.planDone, 5), 'plan-25': (c) => P(c.planDone, 25), 'kudos-10': (c) => P(c.kudosReceived, 10),
};
for (const n of [10, 25, 50, 100, 200, 300, 500, 750, 1000]) PROGRESS[`count-${n}`] = (c) => P(c.count, n);
for (const n of [2, 4, 8, 12, 26, 52]) PROGRESS[`wstreak-${n}`] = (c) => P(c.streaks.week.longest, n, 'weeks');

export function progressOf(t, ctx) {
  let p;
  try { p = PROGRESS[t.id]?.(ctx); } catch { p = null; }
  if (!p) return null;
  const f = p.lower ? (p.value ? p.goal / p.value : 0) : p.value / p.goal;
  return { ...p, pct: Math.max(0, Math.min(99, Math.floor(f * 100))) }; // 100 % only once it's earned
}

/** Estimated 1 rep max (Epley). */
export const e1rm = (w, reps) => (reps <= 1 ? w : w * (1 + reps / 30));

export function buildContext(userId, acts = null, extra = null) {
  acts ||= db.prepare('SELECT * FROM activities WHERE user_id = ?').all(userId);
  const bySport = Object.fromEntries(SPORTS.map((s) => [s, { count: 0, distance: 0, longest: 0 }]));
  const best = Object.fromEntries(SPORTS.map((s) => [s, {}]));
  const prs = {};
  let elevTotal = 0, volumeTotal = 0, earlyStart = false, nightStart = false, longestMoving = 0;

  for (const a of acts) {
    const s = bySport[a.sport] || bySport.other;
    s.count++; s.distance += a.distance_m; s.longest = Math.max(s.longest, a.distance_m);
    elevTotal += a.elev_gain_m; volumeTotal += a.volume_kg;
    longestMoving = Math.max(longestMoving, a.moving_s || a.elapsed_s);
    const local = new Date(Date.parse(a.start_time) + a.tz_offset_min * 60000);
    const h = local.getUTCHours() + local.getUTCMinutes() / 60;
    if (h >= 4 && h < 7) earlyStart = true;
    if (h >= 22 || h < 4) nightStart = true;
    for (const [d, t] of Object.entries(json(a.bests, {}))) {
      const b = best[a.sport] || best.other;
      if (!(b[d] <= t)) b[d] = t;
    }
    for (const ex of json(a.gym, {})?.exercises || []) {
      const key = /bench/i.test(ex.name) ? 'bench' : ex.name.toLowerCase();
      for (const set of ex.sets || []) {
        if (set.done === false || !set.weight_kg) continue;
        prs[key] = Math.max(prs[key] || 0, set.weight_kg);
      }
    }
  }
  extra ||= userExtras(userId);
  const { profile, kudosReceived, planDone } = extra;

  return {
    count: acts.length, bySport, best: new Proxy(best, { get: (t, k) => t[k] || {} }),
    sportsDone: SPORTS.filter((s) => bySport[s].count > 0).length,
    elevTotal, volumeTotal, earlyStart, nightStart, longestMoving, prs,
    bodyweight: profile?.weight_kg || null,
    kudosReceived, planDone,
    streaks: computeStreaks(userId, 0, acts),
  };
}

const userExtras = (userId) => ({
  profile: db.prepare('SELECT weight_kg FROM coach_profiles WHERE user_id = ?').get(userId),
  kudosReceived: db.prepare('SELECT COUNT(*) n FROM kudos k JOIN activities a ON a.id = k.activity_id WHERE a.user_id = ?').get(userId).n,
  planDone: db.prepare('SELECT COUNT(*) n FROM plan_sessions WHERE user_id = ? AND activity_id IS NOT NULL').get(userId).n,
});

const check = (t, ctx) => { try { return !!t.check(ctx); } catch { return false; } };
const sqlTime = (iso) => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');

/**
 * The activity that earned a trophy: the earliest one (by date) after which it is earned.
 * Imports and back-dated activities then show the day you really did it, not the upload day.
 */
function earnedBy(t, userId, acts, extra, memo) {
  if (t.now || !acts.length) return null;
  const ctxAt = (k) => { if (!memo.has(k)) memo.set(k, buildContext(userId, acts.slice(0, k + 1), extra)); return memo.get(k); };
  let lo = 0, hi = acts.length - 1;
  if (!check(t, ctxAt(hi))) return null;
  while (lo < hi) { const m = (lo + hi) >> 1; if (check(t, ctxAt(m))) hi = m; else lo = m + 1; }
  return acts[lo];
}

/** Evaluate all trophies, store newly earned ones and return them. */
export function evaluateTrophies(userId, activityId = null) {
  const have = new Set(db.prepare('SELECT trophy_id FROM trophies WHERE user_id = ?').all(userId).map((r) => r.trophy_id));
  const acts = db.prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY start_time, id').all(userId);
  const extra = userExtras(userId);
  const ctx = buildContext(userId, acts, extra);
  const insert = db.prepare("INSERT OR IGNORE INTO trophies (user_id, trophy_id, activity_id, unlocked_at) VALUES (?, ?, ?, COALESCE(?, datetime('now')))");
  const fresh = [], memo = new Map();
  for (const t of TROPHIES) {
    if (have.has(t.id) || !check(t, ctx)) continue;
    const by = earnedBy(t, userId, acts, extra, memo);
    insert.run(userId, t.id, by?.id ?? activityId, by ? sqlTime(by.start_time) : null);
    fresh.push(publicTrophy(t));
  }
  return fresh;
}

/** Re-dates earned trophies by the activity that earned them (after an import of older activities). */
export function redateTrophies(userId) {
  const held = db.prepare('SELECT trophy_id FROM trophies WHERE user_id = ?').all(userId).map((r) => r.trophy_id);
  if (!held.length) return;
  const acts = db.prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY start_time, id').all(userId);
  const extra = userExtras(userId), memo = new Map();
  const upd = db.prepare('UPDATE trophies SET activity_id = ?, unlocked_at = ? WHERE user_id = ? AND trophy_id = ?');
  for (const t of TROPHIES) {
    if (!held.includes(t.id)) continue;
    const by = earnedBy(t, userId, acts, extra, memo);
    if (by) upd.run(by.id, sqlTime(by.start_time), userId, t.id);
  }
}

export const publicTrophy = ({ check, ...t }) => t;

export function listTrophies(userId, { progress = false } = {}) {
  const got = new Map(db.prepare('SELECT trophy_id, unlocked_at, activity_id FROM trophies WHERE user_id = ?').all(userId).map((r) => [r.trophy_id, r]));
  const ctx = progress ? buildContext(userId) : null;
  return TROPHIES.map((t) => {
    const g = got.get(t.id);
    const out = { ...publicTrophy(t), unlocked_at: g?.unlocked_at || null, activity_id: g?.activity_id || null };
    if (ctx && !g) out.progress = progressOf(t, ctx);
    return out;
  });
}

export { localDate };
