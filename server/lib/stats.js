import { db, json } from '../db.js';
import { localDate, dayNum, todayLocal } from './streaks.js';
import { e1rm } from './trophies.js';

export function userStats(userId, tzOffsetMin = 0, includePrivate = true) {
  const acts = db.prepare(`SELECT id, sport, title, start_time, tz_offset_min, elapsed_s, moving_s, distance_m, elev_gain_m, bests, gym, volume_kg
    FROM activities WHERE user_id = ? ${includePrivate ? '' : "AND visibility = 'everyone'"} ORDER BY start_time`).all(userId);

  const today = todayLocal(tzOffsetMin);
  const todayN = dayNum(today);
  const weekStart = todayN - ((todayN + 3) % 7); // Monday
  const monthPrefix = today.slice(0, 7);
  const yearPrefix = today.slice(0, 4);

  const empty = () => ({ count: 0, distance_m: 0, moving_s: 0, elev_gain_m: 0, volume_kg: 0 });
  const totals = { week: {}, month: {}, year: {}, all: {} };
  const add = (bucket, a) => {
    const t = (bucket[a.sport] ||= empty());
    t.count++; t.distance_m += a.distance_m; t.moving_s += a.moving_s || a.elapsed_s; t.elev_gain_m += a.elev_gain_m; t.volume_kg += a.volume_kg;
  };

  const best = {};       // sport -> distance -> {time_s, activity_id, date}
  const records = {};    // sport -> {longest:{}, biggestClimb:{}, longestTime:{}}
  const lifts = {};      // exercise -> {max_kg, best_e1rm, best_set, date, activity_id, history:[]}
  const weekly = new Map(); // weekIndex -> {sport -> {distance_m, moving_s, count}}
  const days = {};          // YYYY-MM-DD -> minutes, last ~26 weeks, for the heatmap

  for (const a of acts) {
    const ymd = localDate(a.start_time, a.tz_offset_min);
    const n = dayNum(ymd);
    add(totals.all, a);
    if (ymd.startsWith(yearPrefix)) add(totals.year, a);
    if (ymd.startsWith(monthPrefix)) add(totals.month, a);
    if (n >= weekStart) add(totals.week, a);
    if (todayN - n < 190) days[ymd] = (days[ymd] || 0) + Math.round((a.moving_s || a.elapsed_s) / 60);

    const wk = Math.floor((weekStart + 6 - n) / 7); // 0 = this week
    if (wk < 12) {
      const w = weekly.get(wk) || {};
      const s = (w[a.sport] ||= { distance_m: 0, moving_s: 0, count: 0 });
      s.distance_m += a.distance_m; s.moving_s += a.moving_s || a.elapsed_s; s.count++;
      weekly.set(wk, w);
    }

    for (const [d, t] of Object.entries(json(a.bests, {}))) {
      const b = (best[a.sport] ||= {});
      if (!b[d] || t < b[d].time_s) b[d] = { time_s: t, activity_id: a.id, date: ymd };
    }
    const r = (records[a.sport] ||= {});
    if (a.distance_m && (!r.longest || a.distance_m > r.longest.value)) r.longest = { value: a.distance_m, activity_id: a.id, date: ymd };
    if (a.elev_gain_m && (!r.climb || a.elev_gain_m > r.climb.value)) r.climb = { value: a.elev_gain_m, activity_id: a.id, date: ymd };
    const dur = a.moving_s || a.elapsed_s;
    if (dur && (!r.duration || dur > r.duration.value)) r.duration = { value: dur, activity_id: a.id, date: ymd };

    for (const ex of json(a.gym, {})?.exercises || []) {
      const key = ex.name.trim();
      if (!key) continue;
      const L = (lifts[key] ||= { name: key, max_kg: 0, best_e1rm: 0, best_set: null, sessions: 0, history: [] });
      let sessionTop = 0;
      L.sessions++;
      for (const s of ex.sets || []) {
        if (s.done === false) continue;
        const w = Number(s.weight_kg) || 0, reps = Number(s.reps) || 0;
        if (!reps) continue;
        const est = e1rm(w, reps);
        if (w > L.max_kg) { L.max_kg = w; L.date = ymd; L.activity_id = a.id; }
        if (est > L.best_e1rm) { L.best_e1rm = Math.round(est * 10) / 10; L.best_set = { weight_kg: w, reps }; }
        sessionTop = Math.max(sessionTop, est);
      }
      if (sessionTop) L.history.push({ date: ymd, e1rm: Math.round(sessionTop * 10) / 10 });
    }
  }

  const weeks = [];
  for (let k = 11; k >= 0; k--) weeks.push({ weeksAgo: k, start: new Date((weekStart - 7 * k) * 86400000).toISOString().slice(0, 10), sports: weekly.get(k) || {} });

  return {
    totals,
    best,
    records,
    lifts: Object.values(lifts).sort((a, b) => b.sessions - a.sessions).map((l) => ({ ...l, history: l.history.slice(-20) })),
    weeks,
    days,
  };
}
