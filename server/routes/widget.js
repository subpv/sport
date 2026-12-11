// Data for the Android home-screen widgets: week streak, this week's distance and time,
// and the next planned session. Texts come ready to show, in the user's language, so the
// widget (plain Android views, no web code) only has to put them on screen.
import { Router } from 'express';
import { db } from '../db.js';
import { computeStreaks, localDate, todayLocal } from '../lib/streaks.js';

const r = Router();
const dayNum = (ymd) => Math.floor(Date.parse(ymd + 'T00:00:00Z') / 86400000);
const weekOf = (ymd) => Math.floor((dayNum(ymd) + 3) / 7);

const T = {
  en: {
    weeks: (n) => (n === 1 ? 'week' : 'weeks'), streak: 'Week streak',
    of: (s) => `${s} training day${s === 1 ? '' : 's'} this week`, done: (first) => (first ? 'Streak started. Rest well.' : 'Streak extended. Rest well.'),
    left: (n, prev) => (prev ? `${n === 1 ? '1 more day' : `Train on ${n} days`} this week and your streak is ${prev + 1} weeks` : n === 1 ? '1 more day this week to start your streak' : `Train on ${n} days this week to start your streak`),
    today: 'Today', tomorrow: 'Tomorrow', none: 'No session planned', min: 'min', hours: 'h',
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], letters: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], thisWeek: 'This week', next: 'Next',
  },
  de: {
    weeks: (n) => (n === 1 ? 'Woche' : 'Wochen'), streak: 'Wochen-Serie',
    of: (s) => `${s} Trainingstag${s === 1 ? '' : 'e'} diese Woche`, done: (first) => (first ? 'Serie gestartet. Erhol dich gut.' : 'Serie verlängert. Erhol dich gut.'),
    left: (n, prev) => (prev ? `${n === 1 ? 'Noch 1 Tag' : `Trainier an ${n} Tagen`} diese Woche, dann hast du ${prev + 1} Wochen Serie` : n === 1 ? 'Noch 1 Tag diese Woche, um deine Serie zu starten' : `Trainier diese Woche an ${n} Tagen, um deine Serie zu starten`),
    today: 'Heute', tomorrow: 'Morgen', none: 'Kein Training geplant', min: 'Min', hours: 'Std',
    days: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'], letters: ['M', 'D', 'M', 'D', 'F', 'S', 'S'], thisWeek: 'Diese Woche', next: 'Als Nächstes',
  },
};

export function widgetData(user, tz = 0) {
  const t = T[user.lang === 'de' ? 'de' : 'en'];
  const de = user.lang === 'de';
  const s = computeStreaks(user.id, tz);
  const today = todayLocal(tz);
  const week = weekOf(today);
  const since = new Date(Date.now() - 9 * 86400000).toISOString();
  const acts = db.prepare('SELECT start_time, tz_offset_min, distance_m, moving_s, elapsed_s FROM activities WHERE user_id = ? AND start_time >= ?').all(user.id, since)
    .filter((a) => weekOf(localDate(a.start_time, a.tz_offset_min)) === week);
  const km = acts.reduce((n, a) => n + (a.distance_m || 0), 0) / 1000;
  const secs = acts.reduce((n, a) => n + (a.moving_s || a.elapsed_s || 0), 0);
  const kmText = `${km >= 100 ? Math.round(km) : km.toFixed(1)}`.replace('.', de ? ',' : '.') + ' km';
  // the same as the app: "50 min", "1h 37m"; German "50 Min", "1:37 h"
  const mins = Math.round(secs / 60), h = Math.floor(mins / 60), mm = mins % 60;
  const timeText = !h ? `${mins} ${t.min}` : de ? `${h}:${String(mm).padStart(2, '0')} h` : `${h}h${mm ? ` ${mm}m` : ''}`;

  const w = s.week;
  // the same words as the streak card in the app
  const need = Math.max(0, w.goal - w.sessions);
  const status = w.done ? t.done(w.current <= 1) : t.left(need, w.previous || 0);

  const next = db.prepare(`SELECT id, date, sport, title, details FROM plan_sessions
    WHERE user_id = ? AND date BETWEEN ? AND date(?, '+6 days') AND skipped = 0 AND activity_id IS NULL ORDER BY date, id LIMIT 1`).get(user.id, today, today);
  let nextText = t.none, nextUrl = '#/record';
  if (next) {
    let mins = null;
    try { mins = JSON.parse(next.details)?.duration_min ?? null; } catch { /* no details */ }
    const diff = dayNum(next.date) - dayNum(today);
    const when = diff === 0 ? t.today : diff === 1 ? t.tomorrow : t.days[(new Date(next.date + 'T12:00:00Z').getUTCDay() + 6) % 7];
    nextText = [when, next.title, mins ? `${mins} ${t.min}` : null].filter(Boolean).join(' · ');
    nextUrl = diff === 0 ? `#/record/session/${next.id}` : '#/coach';
  }

  return {
    lang: de ? 'de' : 'en',
    streak: w.current, active: w.current > 0, sessions: w.sessions, goal: w.goal, done: w.done,
    week_days: s.weekDays, today_idx: w.todayIdx, day_letters: t.letters,
    km: Math.round(km * 10) / 10, seconds: secs, count: acts.length,
    next: next ? { id: next.id, date: next.date, sport: next.sport, title: next.title } : null,
    text: {
      streak: String(w.current), unit: t.weeks(w.current), title: t.streak, week: t.of(w.sessions), status,
      this_week: t.thisWeek, totals: `${kmText} · ${timeText}`, next_label: t.next, next: nextText,
    },
    next_url: nextUrl,
    updated_at: new Date().toISOString(),
  };
}

r.get('/widget', (req, res) => res.json(widgetData(req.user, Number(req.query.tz) || 0)));

export default r;
