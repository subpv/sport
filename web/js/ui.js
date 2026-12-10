// Small UI helpers: escaping, formatting, toasts and modals.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const SPORTS = {
  run: { label: 'Run', icon: '🏃', gps: true },
  ride: { label: 'Ride', icon: '🚴', gps: true },
  walk: { label: 'Walk', icon: '🚶', gps: true },
  hike: { label: 'Hike', icon: '🥾', gps: true },
  swim: { label: 'Swim', icon: '🏊', gps: false },
  gym: { label: 'Gym', icon: '🏋️', gps: false },
  other: { label: 'Workout', icon: '⚡', gps: false },
};
export const sportIcon = (s) => SPORTS[s]?.icon || '⚡';
export const sportLabel = (s) => SPORTS[s]?.label || s;

export function duration(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
export function durationWords(s) {
  s = Math.round(s || 0);
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
/** 299.7 -> "5:00" (rounds first, so never "4:60"). */
export const mmss = (sec) => { sec = Math.round(sec); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
export const km = (m, d = 2) => (m / 1000).toFixed(d);
export function pace(m, s) {
  if (!m || !s) return '–';
  const p = Math.round(s / (m / 1000));
  return p > 3600 ? '–' : mmss(p);
}
export const speed = (m, s) => (m && s ? ((m / s) * 3.6).toFixed(1) : '–');

/** "4:52 /km" for foot sports, "28.1 km/h" for rides, "1:45 /100m" for swims. */
export function paceLabel(sport, m, s) {
  if (sport === 'ride') return `${speed(m, s)} km/h`;
  if (sport === 'swim') return m ? `${duration((s / m) * 100)} /100m` : '–';
  return `${pace(m, s)} /km`;
}

export const distLabel = (d) => ({ 400: '400 m', 1000: '1 km', 1609: '1 mile', 5000: '5 km', 10000: '10 km', 20000: '20 km', 21097: 'Half marathon', 40000: '40 km', 42195: 'Marathon', 100000: '100 km', 100: '100 m', 1500: '1500 m' }[d] || `${d >= 1000 ? d / 1000 + ' km' : d + ' m'}`);

export function when(iso) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d) / 86400000);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (days < 1 && d.getDate() === new Date().getDate()) return `Today at ${time}`;
  if (days < 2) return `Yesterday at ${time}`;
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }) + ` · ${time}`;
}
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const niceDate = (s) => new Date(s + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

export const avatar = (u, size = 36) =>
  `<span class="avatar" style="width:${size}px;height:${size}px;font-size:${size * 0.42}px;background:${esc(u?.avatar_color || '#3ddc97')}">${esc((u?.display_name || '?').slice(0, 1).toUpperCase())}</span>`;

/** Minimal markdown for coach messages: **bold**, *italic*, lists, line breaks. */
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

export function toast(msg, type = 'info', ms = 3500) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = msg;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

/** Shows trophies earned by an activity save. */
export function celebrate(trophies = []) {
  trophies.forEach((t, i) => setTimeout(() => toast(`<span class="big">${esc(t.icon)}</span><div><strong>Trophy unlocked!</strong><br>${esc(t.name)}</div>`, 'trophy', 5000), i * 700));
}

export function modal(html, { onMount, wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  document.body.append(wrap);
  onMount?.(wrap.firstElementChild, close);
  return close;
}

export function confirmBox(text, okLabel = 'OK') {
  return new Promise((resolve) => {
    modal(`<p>${esc(text)}</p><div class="row end"><button class="btn ghost" data-close>Cancel</button><button class="btn danger" data-ok>${esc(okLabel)}</button></div>`, {
      onMount: (m, close) => {
        m.querySelector('[data-ok]').onclick = () => { close(); resolve(true); };
        m.parentElement.addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === m.parentElement) resolve(false); });
      },
    });
  });
}

export const loading = (text = 'Loading…') => `<div class="loading"><span class="spinner"></span>${esc(text)}</div>`;
export const errorBox = (e) => `<div class="card error">⚠️ ${esc(e.message || e)}</div>`;

export function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); });
}
