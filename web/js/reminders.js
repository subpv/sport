// Phone reminders (Android app). All are scheduled on the phone from what the app last saw, and
// rebuilt whenever it opens, comes back to the front, or an activity is saved:
//  - coach: on a day with a planned session, at the time you pick ("Today: Easy run · 40 min")
//  - streak: when the week isn't done yet (2 training days a week) — Thursday evening,
//    Saturday and Sunday morning, as long as the week can still be saved
//  - weather: the evening before an outdoor session with rain, storm or heat
import { get, tz, isNative, nativePlugin } from './api.js';
import { isGerman, loc, t } from './i18n.js';
import { state } from './state.js';
import { weatherAdvice, SPORTS } from './ui.js';

const FIRST_ID = 7100, MAX = 60;
const KEY = 'reminders';
const DEFAULTS = { coach: true, coachTime: '08:00', streak: true, weather: true };

export const reminderSettings = () => ({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') });
export function setReminderSettings(s) {
  localStorage.setItem(KEY, JSON.stringify({ ...reminderSettings(), ...s }));
  last = ''; scheduleReminders();
}
export const remindersSupported = () => isNative();

const plugin = () => nativePlugin('LocalNotifications');
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (ymd, days, hh, mm = 0) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + days); d.setHours(hh, mm, 0, 0); return d; };

let sessions = null;            // planned sessions, next 7 days (from /coach/upcoming)
let last = '', timer = null;

/** Called by pages that already loaded the upcoming sessions or the plan. */
export function useSessions(list) {
  if (!Array.isArray(list)) return;
  const today = ymdOf(new Date());
  sessions = list.filter((s) => s.date >= today);
  scheduleReminders();
}

/** Rebuild all reminders (debounced). */
export function scheduleReminders({ fetch = false } = {}) {
  if (!plugin()) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (fetch || !sessions) { try { useSessionsQuiet((await get(`/coach/upcoming?tz=${tz()}`)).sessions); } catch { /* offline: keep what we have */ } }
    await apply(build());
  }, 800);
}
function useSessionsQuiet(list) { const today = ymdOf(new Date()); sessions = (list || []).filter((s) => s.date >= today); }

function coachReminders(cfg, now) {
  if (!cfg.coach || !sessions?.length) return [];
  const [hh, mm] = cfg.coachTime.split(':').map(Number);
  const byDay = {};
  for (const s of sessions) if (!s.activity_id && !s.skipped) (byDay[s.date] ||= []).push(s);
  return Object.entries(byDay).map(([date, list]) => {
    const when = at(date, 0, hh || 0, mm || 0);
    if (when <= now) return null;
    const de = isGerman();
    const s = list[0], d = s.details || {};
    const bits = [SPORTS[s.sport] && t(SPORTS[s.sport].label),
      d.duration_min && `${d.duration_min} min`, d.distance_km && `${d.distance_km.toLocaleString(loc())} km`, d.target].filter(Boolean);
    const wx = cfg.weather && s.weather?.warn ? weatherAdvice(s.weather, s.sport) : null;
    return {
      when, url: `#/coach/plan`,
      title: `${de ? 'Heute' : 'Today'}: ${s.title}${list.length > 1 ? ` + ${list.length - 1}` : ''}`,
      body: [bits.join(' · '), wx ? wx.title : (de ? 'Dein Coach hat das für heute geplant. Los geht’s!' : 'Your coach planned this for today. Let’s go!')].filter(Boolean).join('\n'),
    };
  }).filter(Boolean);
}

function streakReminders(cfg, now) {
  const w = state.streaks?.week;
  if (!cfg.streak || !w) return [];
  const de = isGerman(), goal = w.goal || 2;
  const today = ymdOf(now);
  const monday = at(today, -((now.getDay() + 6) % 7), 0);
  const out = [];
  // this week (what we know) and the next two (nothing done yet), so reminders keep coming
  // even if the app isn't opened for a while
  for (let k = 0; k < 3; k++) {
    const mon = ymdOf(at(ymdOf(monday), k * 7, 0));
    const done = k === 0 ? w.sessions || 0 : 0;
    if (done >= goal) continue;
    const streak = k === 0 ? w.previous ?? w.current ?? 0 : 0; // the weeks in a row this week can extend
    const keep = (n) => (streak
      ? (de ? `um deine ${streak}-Wochen-Serie zu halten` : `to keep your ${streak}-week streak`)
      : (de ? (n === goal ? 'für deine Wochen-Serie' : 'um deine Serie zu starten') : (n === goal ? 'for your week streak' : 'to start your streak')));
    const left = goal - done;
    const days = (n) => (de ? (n === 1 ? '1 Training' : `${n} Trainingstage`) : (n === 1 ? '1 workout' : `${n} training days`));
    const plan = [
      // Thursday 18:00: halfway, with 4 days left
      { when: at(mon, 3, 18), need: left, title: de ? `Noch ${days(left)} diese Woche` : `${days(left)} to go this week`, body: de ? `Trainier bis Sonntag ${keep(left)}. 🔥` : `Train before Sunday ${keep(left)}. 🔥` },
      // Saturday 10:00: the weekend is left
      { when: at(mon, 5, 10), need: left, title: de ? `Wochenende: noch ${days(left)}` : `Weekend: ${days(left)} to go`, body: de ? `${left === 2 ? 'Heute und morgen' : 'Heute oder morgen'} trainieren, ${keep(left)}. 🔥` : `Train ${left === 2 ? 'today and tomorrow' : 'today or tomorrow'} ${keep(left)}. 🔥`, max: 2 },
      // Sunday 10:00: last chance
      { when: at(mon, 6, 10), need: left, title: de ? 'Letzte Chance heute 🔥' : 'Last chance today 🔥', body: de ? `1 Training heute, ${keep(1)}.` : `One workout today ${keep(1)}.`, max: 1 },
    ];
    for (const r of plan) if (r.when > now && left <= (r.max ?? 7)) out.push({ when: r.when, title: r.title, body: r.body, url: '#/' });
  }
  return out;
}

function weatherReminders(cfg, now) {
  if (!cfg.weather || !sessions) return [];
  return sessions.filter((s) => s.weather?.warn && !s.activity_id && !s.skipped).map((s) => {
    const when = at(s.date, -1, 19);
    if (when <= now) return null; // on the day itself the coach reminder carries the warning
    const a = weatherAdvice(s.weather, s.sport);
    return { when, url: '#/coach/plan', title: `${a.title} · ${s.title}`, body: `${isGerman() ? 'Morgen' : 'Tomorrow'}: ${a.text}` };
  }).filter(Boolean);
}

function build() {
  const now = new Date(Date.now() + 60000), cfg = reminderSettings();
  if (!state.me) return [];
  return [...coachReminders(cfg, now), ...streakReminders(cfg, now), ...weatherReminders(cfg, now)]
    .sort((a, b) => a.when - b.when).slice(0, MAX);
}

async function apply(list) {
  const ln = plugin();
  const key = JSON.stringify(list.map((x) => [x.when.getTime(), x.title, x.body]));
  if (!ln || (key === last && list.length)) return;
  last = key;
  try {
    await ln.cancel({ notifications: Array.from({ length: MAX }, (_, i) => ({ id: FIRST_ID + i })) }).catch(() => {});
    if (!list.length) return;
    const perm = await ln.checkPermissions().catch(() => ({}));
    if (perm.display !== 'granted' && (await ln.requestPermissions().catch(() => ({}))).display !== 'granted') return;
    await ln.schedule({
      notifications: list.map((x, i) => ({ id: FIRST_ID + i, title: x.title, body: x.body, schedule: { at: x.when, allowWhileIdle: true }, extra: { url: x.url } })),
    });
  } catch { /* reminders are a bonus */ }
}

/** Opening a reminder opens the matching page. */
let started = false;
export function initReminders() {
  const ln = plugin();
  if (!ln) return;
  if (started) { scheduleReminders({ fetch: true }); return; }
  started = true;
  ln.addListener?.('localNotificationActionPerformed', (e) => {
    const url = e?.notification?.extra?.url;
    if (url) location.hash = url;
  });
  window.addEventListener('sport:me', () => scheduleReminders());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleReminders({ fetch: true }); });
  scheduleReminders({ fetch: true });
}

/** On logout: no more reminders for that account on this phone. */
export async function clearReminders() { sessions = null; last = ''; await apply([]); last = ''; }

/** For tests in the browser: what would be scheduled. */
export const _preview = () => build();
