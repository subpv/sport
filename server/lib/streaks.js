import { db } from '../db.js';

/** YYYY-MM-DD in the activity's local time. */
export function localDate(startIso, tzOffsetMin = 0) {
  const ms = Date.parse(startIso) + tzOffsetMin * 60000;
  return new Date(ms).toISOString().slice(0, 10);
}

const dayNum = (ymd) => Math.floor(Date.parse(ymd + 'T00:00:00Z') / 86400000);
/** Monday-based week number (days since epoch were a Thursday, shift by 3). */
const weekNum = (ymd) => Math.floor((dayNum(ymd) + 3) / 7);

export function todayLocal(tzOffsetMin = 0) {
  return new Date(Date.now() + tzOffsetMin * 60000).toISOString().slice(0, 10);
}

/** This many workouts of at least MIN_WORKOUT_S in a Mon–Sun week keep the streak going, on any days. */
export const WEEK_GOAL = 2;
export const MIN_WORKOUT_S = 600;

/** Does this activity count for the week streak? 10 minutes or more, moving or in total. */
export const countsForStreak = (r) => Math.max(r.moving_s || 0, r.elapsed_s || 0) >= MIN_WORKOUT_S;

/**
 * Week streak: consecutive Mon–Sun weeks with at least WEEK_GOAL workouts of 10+ minutes.
 * Two on the same day count twice. The current week only adds to the streak once it is reached;
 * until Sunday it can't break it.
 */
export function computeStreaks(userId, tzOffsetMin = 0, rows = null) {
  rows ||= db.prepare('SELECT start_time, tz_offset_min, moving_s, elapsed_s FROM activities WHERE user_id = ?').all(userId);
  const dated = rows.map((r) => ({ d: dayNum(localDate(r.start_time, r.tz_offset_min)), ok: countsForStreak(r) }));
  const days = [...new Set(dated.map((r) => r.d))].sort((a, b) => a - b);
  const perWeek = new Map();
  for (const r of dated) if (r.ok) { const w = Math.floor((r.d + 3) / 7); perWeek.set(w, (perWeek.get(w) || 0) + 1); }
  const good = [...perWeek].filter(([, n]) => n >= WEEK_GOAL).map(([w]) => w).sort((a, b) => a - b);

  const today = dayNum(todayLocal(tzOffsetMin));
  const thisWeek = Math.floor((today + 3) / 7);
  const goodSet = new Set(good);

  let longest = 0, run = 0, prev = null;
  for (const w of good) { run = prev != null && w === prev + 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = w; }
  // The flame only burns once this week counts (2+ workouts); until then it shows 0.
  // previous: the weeks in a row before this one, which this week can extend.
  let previous = 0;
  for (let w = thisWeek - 1; goodSet.has(w); w--) previous++;
  const current = goodSet.has(thisWeek) ? previous + 1 : 0;

  // Mon..Sun of this week: did you train that day? For the week dots in the UI.
  const set = new Set(days);
  const monday = thisWeek * 7 - 3;
  const weekDays = Array.from({ length: 7 }, (_, i) => set.has(monday + i));
  const sessions = perWeek.get(thisWeek) || 0;

  return {
    week: { current, previous, longest, sessions, goal: WEEK_GOAL, done: sessions >= WEEK_GOAL, todayIdx: today - monday },
    weekDays,
    activeDays: days.length,
    // app versions before the week streak read these
    day: { current: 0, longest: 0, trainedToday: set.has(today) },
    last7: Array.from({ length: 7 }, (_, k) => set.has(today - 6 + k)),
  };
}

export { dayNum, weekNum };
