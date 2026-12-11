import { loc, t, isGerman } from './i18n.js';
// Small UI helpers: icons, escaping, formatting, toasts and modals.
import ICONS from './icon-data.js';
import { serverUrl, token } from './api.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Inline SVG icon (Lucide). */
export const icon = (name, cls = '') =>
  `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.zap}</svg>`;

export const SPORTS = {
  run: { label: 'Run', icon: 'person-running', color: '#f76707', gps: true },
  ride: { label: 'Ride', icon: 'bike', color: '#4caf98', gps: true },
  walk: { label: 'Walk', icon: 'person-walking', color: '#4f9dff', gps: true },
  hike: { label: 'Hike', icon: 'mountain', color: '#a3a948', gps: true },
  swim: { label: 'Swim', icon: 'person-swimming', color: '#22b8cf', gps: false },
  gym: { label: 'Gym', icon: 'dumbbell', color: '#8065ab', gps: false },
  other: { label: 'Workout', icon: 'zap', color: '#f2a541', gps: false },
};
const sp = (s) => SPORTS[s] || SPORTS.other;
/** Small inline sport icon in the sport's colour. */
export const sportIcon = (s) => `<span class="sport-ic" style="color:${sp(s).color}">${icon(sp(s).icon)}</span>`;
/** Coloured rounded badge with the sport icon. */
export const sportBadge = (s, size = 40) => `<span class="badge" style="--c:${sp(s).color};width:${size}px;height:${size}px">${icon(sp(s).icon)}</span>`;
export const sportLabel = (s) => sp(s).label;
export const sportColor = (s) => sp(s).color;

/** A metric with an icon: value big, unit small. */
export const stat = (ic, value, unit = '', title = '') => `<div class="stat" ${title ? `title="${esc(title)}"` : ''}>${icon(ic)}<b>${value}</b>${unit ? `<small>${unit}</small>` : ''}</div>`;

export const FEELINGS = [['angry', 'Awful'], ['frown', 'Bad'], ['meh', 'OK'], ['smile', 'Good'], ['laugh', 'Great']];
/** Five faces from awful to great. */
export const feelPicker = (v, id) => `<div class="feel" id="${id}" data-v="${v || ''}">${FEELINGS.map(([ic, l], i) => `<button type="button" data-v="${i + 1}" class="${v === i + 1 ? 'on' : ''}">${icon(ic)}${l}</button>`).join('')}</div>`;
export function bindFeel(el, onPick = null) {
  if (!el) return;
  el.onclick = (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    e.preventDefault();
    el.dataset.v = b.dataset.v;
    el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    navigator.vibrate?.(8);
    onPick?.(Number(b.dataset.v));
  };
}


export function duration(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
export function durationWords(s) {
  s = Math.round(s || 0);
  if (s > 0 && s < 60) return `${s} s`;
  const total = Math.round(s / 60), h = Math.floor(total / 60), m = total % 60; // never "1h 60m"
  // "50 min" (not "50m", which reads like metres); German: "1:37 h"
  if (!h) return isGerman() ? `${m} Min` : `${m} min`;
  return isGerman() ? `${h}:${String(m).padStart(2, '0')} h` : `${h}h${m ? ` ${m}m` : ''}`;
}
/** 299.7 -> "5:00" (rounds first, so never "4:60"). */
export const mmss = (sec) => { sec = Math.round(sec); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
/** A decimal number for display: "4.16" in English, "4,16" in German. */
export const dec = (n, d = 1) => { const s = Number(n).toFixed(d); return isGerman() ? s.replace('.', ',') : s; };
/** Weights and other numbers that are whole or have a few decimals: 62.5 -> "62,5" in German. */
export const num = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString(loc(), { maximumFractionDigits: 2 }));
export const km = (m, d = 2) => dec(m / 1000, d);
export function pace(m, s) {
  if (!m || !s) return '–';
  const p = Math.round(s / (m / 1000));
  return p > 3600 ? '–' : mmss(p);
}
export const speed = (m, s) => (m && s ? dec((m / s) * 3.6, 1) : '–');

/** [value, unit] for pace (foot sports), speed (ride) or /100m (swim). */
export function paceParts(sport, m, s) {
  if (sport === 'ride') return [speed(m, s), 'km/h'];
  if (sport === 'swim') return [m ? mmss((s / m) * 100) : '–', '/100m'];
  return [pace(m, s), '/km'];
}
export const paceLabel = (sport, m, s) => paceParts(sport, m, s).join(' ');

/** 850 -> "850 ml", 1800 -> "1.8 L" */
// ---- weather (forecast for the athlete's city, from the server) ------------------
export function weatherIcon(code) {
  if (code >= 95) return 'cloud-lightning';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'cloud-snow';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'cloud-rain';
  if (code >= 51 && code <= 57) return 'cloud-drizzle';
  if (code === 45 || code === 48) return 'cloud-fog';
  return code === 3 ? 'cloud' : code >= 1 ? 'cloud-sun' : 'sun';
}
const deg = (v) => (v == null ? '?' : Math.round(v));
/** "☁ 6–14° · 90 %" */
export const weatherChip = (w) => `<span class="wx-chip" data-noi18n>${icon(weatherIcon(w.code))}${deg(w.tmin)}–${deg(w.tmax)}°${w.rain_prob >= 30 ? ` · ${w.rain_prob} %` : ''}</span>`;

/** Title + advice for a weather warning on an outdoor session (in the app's language). */
export function weatherAdvice(w, sport) {
  const de = isGerman();
  const h = (r) => (de ? `${r[0]}–${r[1]} Uhr` : `${r[0]}–${r[1]} h`);
  const go = de ? ({ run: 'lauf', ride: 'fahr' }[sport] || 'geh') : ({ run: 'run', ride: 'ride' }[sport] || 'go');
  const dry = w.dry ? (de ? `Trocken ${h(w.dry)}: ${go} dann, oder verschieb die Einheit.` : `Dry ${h(w.dry)}: ${go} then, or move the session.`) : (de ? 'Verschieb die Einheit oder trainier drinnen.' : 'Move the session or train indoors.');
  const mm = `${w.rain_prob} %, ${w.rain_mm.toLocaleString(loc())} mm`;
  switch (w.warn) {
    case 'storm': return { icon: 'cloud-lightning', title: de ? `Gewitter erwartet (${mm})` : `Thunderstorms expected (${mm})`, text: (de ? 'Kein Tag fürs Training draußen. ' : 'Not a day to train outside. ') + (w.dry ? (de ? `Trocken nur ${h(w.dry)}.` : `Only dry ${h(w.dry)}.`) : '') };
    case 'rain': return { icon: 'umbrella', title: de ? `Regen erwartet (${mm})` : `Rain expected (${mm})`, text: `${w.wet ? (de ? `Vor allem ${h(w.wet)}. ` : `Mostly ${h(w.wet)}. `) : ''}${dry}` };
    case 'snow': return { icon: 'cloud-snow', title: de ? 'Schnee erwartet' : 'Snow expected', text: de ? 'Glatt: langsam machen und Schuhe mit Grip.' : 'Slippery: take it easy and wear shoes with grip.' };
    case 'heat': return { icon: 'thermometer-sun', title: de ? `Heiß: bis ${deg(w.tmax)} °C` : `Hot: up to ${deg(w.tmax)} °C`, text: de ? 'Geh früh morgens oder abends und trink mehr.' : 'Go early in the morning or in the evening, and drink more.' };
    case 'wind': return { icon: 'wind', title: de ? `Starker Wind: bis ${w.wind} km/h` : `Strong wind: up to ${w.wind} km/h`, text: de ? 'Nimm eine geschützte Strecke oder trainier drinnen.' : 'Pick a sheltered route or train indoors.' };
    default: return null;
  }
}
export function weatherWarn(w, sport, extra = '') {
  const a = w?.warn && weatherAdvice(w, sport);
  return a ? `<div class="wx-warn ${w.warn}" data-noi18n>${icon(a.icon)}<div class="grow"><b>${esc(a.title)}</b><div class="small">${esc(a.text)}</div>${extra}</div></div>` : '';
}

export const litres = (ml) => (ml < 1000 ? `${ml} ml` : `${(ml / 1000).toLocaleString(loc(), { maximumFractionDigits: 1 })} L`);
/** The "drink this much" card for a finished workout (cls: extra classes). */
export const drinkCard = (hy, cls = '') => (hy ? `<div class="drink-card ${cls}">${icon('glass-water')}<div><small>Drink now</small><b>About ${litres(hy.drink_ml)}</b>
  <span>Over the next 2–3 hours. You sweated out roughly ${litres(hy.sweat_ml)}.${hy.electrolytes ? ' Add some salt or an electrolyte drink.' : ''} More if it was hot.</span></div></div>` : '');

export const distLabel = (d) => ({ 400: '400 m', 1000: '1K', 5000: '5K', 10000: '10K', 20000: '20K', 21097: 'Half', 40000: '40K', 42195: 'Marathon', 100000: '100K', 100: '100 m', 1500: '1500 m' }[d] || `${d >= 1000 ? d / 1000 + 'K' : d + ' m'}`);

export function when(iso) {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (days === 0) return `${t('Today')} ${time}`;
  if (days === 1) return `${t('Yesterday')} ${time}`;
  if (days < 7) return `${d.toLocaleDateString(loc(), { weekday: 'long' })} ${time}`;
  return d.toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const niceDate = (s) => new Date(s + 'T12:00:00').toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' });
/** SQLite "YYYY-MM-DD HH:MM:SS" (UTC) -> Date */
export const sqlDate = (s) => new Date(String(s).replace(' ', 'T') + (String(s).endsWith('Z') ? '' : 'Z'));

export const avatarUrl = (id, v) => `${serverUrl()}/api/avatars/${id}?v=${v}&token=${encodeURIComponent(token())}`;
/** Profile picture if the user has one, else their initial on their colour (also shown while the photo loads). */
export const avatar = (u, size = 36) => {
  const id = u?.id ?? u?.user_id;
  const img = u?.avatar_v && id ? `<img src="${esc(avatarUrl(id, u.avatar_v))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
  return `<span class="avatar" style="width:${size}px;height:${size}px;font-size:${size * 0.42}px;background:${esc(u?.avatar_color || '#4caf98')}">${esc((u?.display_name || '?').slice(0, 1).toUpperCase())}${img}</span>`;
};

export const logo = (size = 36) => `<img class="logo" src="icons/logo.svg" width="${size}" height="${size}" alt="">`;

/** Minimal markdown for coach messages: **bold**, *italic*, lists, headings. */
export function md(text) {
  const lines = esc(text).split('\n');
  let out = '', inList = false;
  for (const line of lines) {
    const li = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (li) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${inline(li[1])}</li>`; continue; }
    if (inList) { out += '</ul>'; inList = false; }
    const hd = line.match(/^#{1,4}\s+(.*)/);
    out += hd ? `<strong class="md-h">${inline(hd[1])}</strong>` : line.trim() ? `<p>${inline(line)}</p>` : '';
  }
  return out + (inList ? '</ul>' : '');
}
const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/`(.+?)`/g, '<code>$1</code>');

const TOAST_ICON = { info: 'info', error: 'triangle-alert', ok: 'circle-check' };
/** A short message at the top. With { action, onAction } it gets a button (e.g. Undo) that closes it. */
export function toast(msg, type = 'info', ms = 3500, { action, onAction } = {}) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = type === 'trophy' ? msg : `${icon(TOAST_ICON[type] || 'info')}<span class="grow">${msg}</span>${action ? `<button class="toast-act">${esc(action)}</button>` : ''}`;
  document.getElementById('toasts').append(el);
  const hide = () => { el.classList.add('out'); setTimeout(() => el.remove(), 400); };
  if (action) el.querySelector('.toast-act').onclick = () => { onAction?.(); hide(); };
  setTimeout(hide, ms);
}

/** Shows trophies earned by an activity save. */
export function celebrate(trophies = []) {
  trophies.forEach((t, i) => setTimeout(() => toast(`<span class="medal ${esc(t.tier)}">${esc(t.icon)}</span><div><small>Trophy unlocked</small><br><b>${esc(t.name)}</b></div>`, 'trophy', 5000), i * 700));
}

const openModals = [];
/** Closes the top-most modal. Returns true if one was open (used by Esc and Android back). */
/** Lets a custom overlay close with Esc / Android back like a modal. Returns an unregister function. */
export function onBack(close) { openModals.push(close); return () => { const i = openModals.indexOf(close); if (i >= 0) openModals.splice(i, 1); }; }
export function closeTopModal() { const c = openModals.at(-1); if (!c) return false; c(); return true; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTopModal(); });
window.addEventListener('hashchange', () => { while (closeTopModal()); });

export function modal(html, { onMount, wide = false, onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  let closed = false;
  const close = () => { if (closed) return; closed = true; openModals.splice(openModals.indexOf(close), 1); wrap.remove(); onClose?.(); };
  openModals.push(close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  document.body.append(wrap);
  onMount?.(wrap.firstElementChild, close);
  return close;
}

export function confirmBox(text, okLabel = 'OK') {
  return new Promise((resolve) => {
    let ok = false;
    modal(`<p class="confirm-text">${esc(text)}</p><div class="row end"><button class="btn ghost" data-close>Cancel</button><button class="btn danger" data-ok>${esc(okLabel)}</button></div>`, {
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = () => { ok = true; close(); }; },
      onClose: () => resolve(ok),
    });
  });
}

/** Shimmering placeholder cards shown while a page or list loads. */
export const loading = (text = '') => `<div class="skel" aria-busy="true" aria-label="${esc(text || 'Loading')}">
  <div class="skel-card"><i class="sk sk-av"></i><div><i class="sk sk-l w60"></i><i class="sk sk-l w35"></i></div></div>
  <div class="skel-card tall"><i class="sk sk-l w80"></i><i class="sk sk-block"></i></div>
  <div class="skel-card"><i class="sk sk-l w70"></i><i class="sk sk-l w45"></i></div></div>`;
export const errorBox = (e) => `<div class="card error">${icon('triangle-alert')} ${esc(e.message || e)}</div>`;
export const empty = (ic, text) => `<div class="empty">${icon(ic, 'xl')}<p>${text}</p></div>`;

export function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); });
}

/**
 * 24-hour time field ("18:00"), the same on every phone: the native time picker shows AM/PM on some.
 * Type the digits, the colon comes by itself.
 */
export const time24 = (attrs, value = '') => `<input ${attrs} class="time24" type="text" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="18:00" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" value="${esc(value)}">`;
/** "7:30" / "730" / "1830" / "18" -> "07:30" / "07:30" / "18:30" / "18:00", or '' if it is no time. */
export function parseTime24(v) {
  const s = String(v || '').trim().replace(/[.h]/g, ':');
  let h, m;
  if (s.includes(':')) [h, m = '0'] = s.split(':');
  else if (/^\d{1,2}$/.test(s)) [h, m] = [s, '0'];
  else if (/^\d{3,4}$/.test(s)) [h, m] = [s.slice(0, -2), s.slice(-2)];
  else return '';
  if (!/^\d{1,2}$/.test(h) || !/^\d{0,2}$/.test(m)) return '';
  const H = Number(h), M = Number(m || 0);
  return H <= 23 && M <= 59 ? `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}` : '';
}
if (typeof document !== 'undefined') {
  // four digits typed: put the colon in; leaving the field tidies it up ("730" -> "07:30")
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.classList?.contains('time24') && /^\d{4}$/.test(el.value)) el.value = `${el.value.slice(0, 2)}:${el.value.slice(2)}`;
  });
  document.addEventListener('blur', (e) => {
    const el = e.target;
    if (!el.classList?.contains('time24')) return;
    const t = parseTime24(el.value);
    if (t) el.value = t;
  }, true);
}


/** A see-through poster for <video>: without one, Android shows its own grey play-button picture while loading. */
export const NO_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
// Video tiles shimmer like the rest of the skeletons until their first frame is there.
document.addEventListener('loadeddata', (e) => { if (e.target.tagName === 'VIDEO') e.target.classList.add('ready'); }, true);
document.addEventListener('error', (e) => { if (e.target.tagName === 'VIDEO') e.target.classList.add('ready'); }, true);
