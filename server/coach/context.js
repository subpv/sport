import { db, json } from '../db.js';
import { computeStreaks, localDate, todayLocal } from '../lib/streaks.js';
import { userStats } from '../lib/stats.js';
import { bodyText } from '../lib/body.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekday = (ymd) => WEEKDAYS[new Date(ymd + 'T00:00:00Z').getUTCDay()];

const fmtDur = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}:${String(x).padStart(2, '0')}`; };
const pace = (m, s) => (m > 0 && s > 0 ? `${fmtDur((s / m) * 1000)}/km` : '');

/** Age in whole years on `today` from a YYYY-MM-DD birthday. */
export function ageFrom(birthdate, today = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthdate || '');
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) age--;
  return age;
}

export function getProfile(userId) {
  const p = db.prepare('SELECT * FROM coach_profiles WHERE user_id = ?').get(userId);
  if (!p) return null;
  // with a birthday the age is always today's (a birthday since the last save counts)
  return { ...p, age: p.birthdate ? ageFrom(p.birthdate) : p.age, sports: json(p.sports, []), preferred_days: json(p.preferred_days, []) };
}

/** Training somewhere else today: the session must fit that gym, not the usual one. */
function gymToday(gymId) {
  const g = db.prepare('SELECT name FROM gyms WHERE id = ?').get(gymId);
  return g ? `GYM TODAY: ${g.name} (not the athlete's usual gym: use ONLY the equipment below)` : '';
}

export function equipmentText(gymId) {
  if (!gymId) return 'No gym selected (assume bodyweight only, unless the athlete says otherwise).';
  const gym = db.prepare('SELECT * FROM gyms WHERE id = ?').get(gymId);
  if (!gym) return 'No gym selected.';
  const items = db.prepare("SELECT * FROM equipment WHERE gym_id = ? ORDER BY category, CASE WHEN category = 'egym' THEN printf('%09d', id) ELSE name END").all(gymId);
  const lines = items.map((e) => {
    const range = e.min_kg != null || e.max_kg != null ? ` ${e.min_kg ?? '?'}-${e.max_kg ?? '?'} kg` : '';
    const step = e.step_kg ? ` in ${e.step_kg} kg steps` : '';
    const cnt = e.count > 1 ? ` (x${e.count})` : '';
    return `- [${e.category}] ${e.name}${range}${step}${cnt}${e.notes ? ` — ${e.notes}` : ''}`;
  });
  const egym = items.some((e) => e.category === 'egym')
    ? `\nThe [egym] items are an eGym smart circuit: each machine sets its weight and range of motion itself from the member's
strength test and counts the reps. On those machines do NOT prescribe weights (weight_kg null): prescribe them as a circuit in the
listed order, 1 set per machine per round (about 1 minute each), 2-3 rounds, short changeovers (rest_s about 30), and name the
eGym program in notes when useful (e.g. regular, negative, adaptive). Logged eGym weights show the strength trend.`
    : '';
  return `Gym "${gym.name}"${gym.notes ? ` (${gym.notes})` : ''}. Available equipment:\n${lines.join('\n') || '- (no equipment listed yet)'}${egym}`;
}

function recentActivities(userId, days = 42) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const rows = db.prepare('SELECT * FROM activities WHERE user_id = ? AND start_time >= ? ORDER BY start_time').all(userId, since);
  if (!rows.length) return 'No activities in the last 6 weeks.';
  return rows.map((a) => {
    const d = localDate(a.start_time, a.tz_offset_min);
    const parts = [`${d} ${a.sport}`, `"${a.title}"`];
    if (a.distance_m) parts.push(`${(a.distance_m / 1000).toFixed(2)} km`);
    parts.push(`time ${fmtDur(a.moving_s || a.elapsed_s)}`);
    if (a.distance_m && ['run', 'walk', 'hike'].includes(a.sport)) parts.push(`pace ${pace(a.distance_m, a.moving_s || a.elapsed_s)}`);
    if (a.elev_gain_m) parts.push(`+${Math.round(a.elev_gain_m)} m`);
    if (a.feeling) parts.push(`felt ${a.feeling}/5`);
    if (a.gym) {
      const g = json(a.gym, { exercises: [] });
      parts.push('| ' + g.exercises.map((ex) => `${ex.name}: ${ex.sets.filter((s) => s.done).map((s) => `${s.reps}x${s.weight_kg}kg`).join(', ')}${ex.effort ? ` (${ex.effort})` : ''}`).join('; '));
    }
    return '- ' + parts.join(', ');
  }).join('\n');
}

function liftsText(userId) {
  const s = userStats(userId);
  const lifts = s.lifts.slice(0, 25);
  if (!lifts.length) return 'No gym history yet. Start conservatively and let the athlete calibrate.';
  return lifts.map((l) => `- ${l.name}: heaviest ${l.max_kg} kg, best set ${l.best_set ? `${l.best_set.reps}x${l.best_set.weight_kg}kg` : '-'}, est. 1RM ${l.best_e1rm} kg, ${l.sessions} sessions`).join('\n');
}

function bestsText(userId) {
  const s = userStats(userId);
  const lines = [];
  for (const [sport, bests] of Object.entries(s.best)) {
    const b = Object.entries(bests).map(([d, v]) => `${d >= 1000 ? d / 1000 + 'k' : d + 'm'} ${fmtDur(v.time_s)}`).join(', ');
    if (b) lines.push(`- ${sport}: ${b}`);
  }
  for (const [sport, r] of Object.entries(s.records)) {
    if (r.longest) lines.push(`- longest ${sport}: ${(r.longest.value / 1000).toFixed(1)} km`);
  }
  return lines.join('\n') || 'None yet.';
}

function planText(userId, today) {
  const rows = db.prepare(`SELECT ps.*, a.title done_title FROM plan_sessions ps LEFT JOIN activities a ON a.id = ps.activity_id
                           WHERE ps.user_id = ? AND ps.date BETWEEN date(?, '-7 days') AND date(?, '+7 days') ORDER BY ps.date`).all(userId, today, today);
  if (!rows.length) return 'No active plan.';
  return rows.map((r) => `- ${r.date} (${weekday(r.date)}) ${r.sport}: ${r.title} — ${r.activity_id ? 'DONE' : r.skipped ? 'SKIPPED' : r.date < today ? 'MISSED' : 'planned'}`).join('\n');
}

/** The language the athlete has set in the app. Repeated at the end of every prompt, because a chat
 *  history in the other language would otherwise pull the reply into that language. */
export function languageRule(lang) {
  return lang === 'de'
    ? 'LANGUAGE: The athlete has set the app to German. Write every text for them (replies, plan names, titles, descriptions, notes, exercise names) in natural German, du-form, even if earlier messages or their message are in another language. JSON keys and enum values stay in English.'
    : 'LANGUAGE: The athlete has set the app to English. Write every text for them (replies, plan names, titles, descriptions, notes, exercise names) in English, even if earlier messages or their message are in another language. JSON keys and enum values stay in English.';
}
export const userLang = (userId) => db.prepare('SELECT lang FROM users WHERE id = ?').get(userId)?.lang || 'en';

/** Everything the coach needs to know, as compact text. */
export function buildCoachContext(userId, tzOffsetMin = 0, { gymId } = {}) {
  const user = db.prepare('SELECT display_name, lang FROM users WHERE id = ?').get(userId);
  const p = getProfile(userId);
  const today = todayLocal(tzOffsetMin);
  const streaks = computeStreaks(userId, tzOffsetMin);
  const profile = p
    ? [
        `Name: ${user.display_name}`,
        `Sports: ${p.sports.join(', ') || 'not set'}`,
        `Goals: ${p.goals || 'not set'}`,
        `Level: ${p.level || 'not set'}`,
        `Training days per week: ${p.days_per_week || '?'}; typical session length: ${p.session_min || '?'} min`,
        p.preferred_days?.length ? `Preferred days: ${p.preferred_days.map((d) => WEEKDAYS[d % 7]).join(', ')}` : null,
        p.age ? `Age: ${p.age}` : null, p.sex ? `Sex: ${p.sex}` : null,
        p.weight_kg ? `Bodyweight: ${p.weight_kg} kg` : null, p.height_cm ? `Height: ${p.height_cm} cm` : null,
        p.injuries ? `Injuries / limitations: ${p.injuries}` : null,
        p.city ? `Lives in: ${p.city}` : null,
      ].filter(Boolean).join('\n')
    : `Name: ${user.display_name}\n(No coach profile filled in yet.)`;

  const language = `\n${languageRule(user.lang)}\n`;
  return `${language}TODAY: ${today} (${weekday(today)})

ATHLETE PROFILE
${profile}

STREAK: ${streaks.week.current} weeks in a row with ${streaks.week.goal}+ workouts of 10+ minutes (any days, two on one day count), counting this week only once it has ${streaks.week.goal} (${streaks.week.previous ?? 0} weeks in a row before this week; longest ${streaks.week.longest}); this week ${streaks.week.sessions} such workout(s) so far. Rest days matter: never push for daily training.

EQUIPMENT
${gymId && gymId !== p?.gym_id ? `${gymToday(gymId)}\n` : ''}${equipmentText(gymId || p?.gym_id)}

PERSONAL BESTS & RECORDS
${bestsText(userId)}

STRENGTH HISTORY (all time)
${liftsText(userId)}

ACTIVITIES, LAST 6 WEEKS
${recentActivities(userId)}

BODY COMPOSITION (from gym body scans)
${bodyText(db.prepare('SELECT * FROM body_scans WHERE user_id = ? AND status = \'ok\' ORDER BY measured_at, id').all(userId).map((r) => ({ ...r, data: json(r.data, {}) })))}

CURRENT PLAN (±7 days)
${planText(userId, today)}`;
}
