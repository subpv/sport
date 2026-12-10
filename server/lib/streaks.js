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

function runs(sortedNums) {
  // returns {longest, lastRunEnd, lastRunLength}
  let longest = 0, cur = 0, prev = null;
  for (const n of sortedNums) {
    cur = prev != null && n === prev + 1 ? cur + 1 : 1;
    longest = Math.max(longest, cur);
    prev = n;
  }
  return { longest, last: prev, lastLen: cur };
}

/**
 * Daily streak: consecutive days with at least one activity. It stays "alive" today
 * if you trained yesterday (you still have today to keep it going).
 * Weekly streak: consecutive Mon-Sun weeks with at least one activity.
 */
export function computeStreaks(userId, tzOffsetMin = 0, rows = null) {
  rows ||= db.prepare('SELECT start_time, tz_offset_min FROM activities WHERE user_id = ?').all(userId);
  const days = [...new Set(rows.map((r) => dayNum(localDate(r.start_time, r.tz_offset_min))))].sort((a, b) => a - b);
  const weeks = [...new Set(days.map((d) => Math.floor((d + 3) / 7)))].sort((a, b) => a - b);

  const today = dayNum(todayLocal(tzOffsetMin));
  const thisWeek = Math.floor((today + 3) / 7);

  const d = runs(days);
  const w = runs(weeks);
  const dayCurrent = d.last != null && d.last >= today - 1 ? d.lastLen : 0;
  const weekCurrent = w.last != null && w.last >= thisWeek - 1 ? w.lastLen : 0;

  // last 7 days activity flags, oldest first, for the little streak bar in the UI
  const set = new Set(days);
  const last7 = [];
  for (let k = 6; k >= 0; k--) last7.push(set.has(today - k));

  return {
    day: { current: dayCurrent, longest: d.longest, trainedToday: set.has(today) },
    week: { current: weekCurrent, longest: w.longest, trainedThisWeek: weeks.includes(thisWeek) },
    last7,
    activeDays: days.length,
  };
}

export { dayNum, weekNum };
