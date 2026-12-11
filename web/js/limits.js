import { loc, t, isGerman } from './i18n.js';
// Claude subscription limits (5-hour window + weekly), shared by everyone on the server.
// The server attaches them to every coach answer; widgets here update live.
import { get } from './api.js';
import { icon, esc, modal } from './ui.js';

let last = null;
const EVT = 'sport:limits';
window.addEventListener('sport:job-limits', (e) => setLimits(e.detail));

export function setLimits(l) {
  if (!l) return;
  last = l;
  window.dispatchEvent(new CustomEvent(EVT, { detail: l }));
}
export const currentLimits = () => last;

export async function loadLimits(refresh = false) {
  try { setLimits(await get(`/coach/limits${refresh ? '?refresh=1' : ''}`)); } catch { /* offline: keep last */ }
  return last;
}

/** "16:30" today, "Tue 09:00" this week, otherwise "12 Mar". */
export function resetLabel(isoTime) {
  if (!isoTime) return '';
  const d = new Date(isoTime), now = new Date();
  const hm = d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return hm;
  if (d - now < 6 * 86400e3) return `${d.toLocaleDateString(loc(), { weekday: 'short' })} ${hm}`;
  return d.toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
}

/** "claude-<family>-5-5" -> "<Family> 5.5"; an alias like "opus" -> "Opus". */
export function modelName(id) {
  if (!id || id === 'mock') return id === 'mock' ? 'test mode' : '';
  const m = String(id).toLowerCase().match(/(?:claude-)?([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  if (m) return `${cap(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}`;
  return cap(String(id).replace(/^claude-/, '').replace(/\[.*\]$/, ''));
}
export const poweredBy = (l = last) => `Powered by Claude${modelName(l?.model) ? ' · ' + esc(modelName(l.model)) : ''}`;

const level = (p) => (p == null ? '' : p >= 100 ? 'out' : p >= 80 ? 'high' : p >= 50 ? 'mid' : 'low');

function bar(ic, label, w) {
  const p = w?.pct;
  // Claude often reports a window only as "allowed" without a percentage: show that as OK, not empty
  const ok = p == null && /allowed/.test(w?.status || '');
  const warn = p == null && w?.status === 'allowed_warning';
  return `<div class="lim ${warn ? 'high' : ok ? 'low' : level(p)}" title="${label}${w?.resets_at ? ` · resets ${esc(resetLabel(w.resets_at))}` : ''}">
    <div class="lim-top">${icon(ic)}<b>${p != null ? Math.round(p) + '%' : warn ? 'High' : ok ? 'OK' : '–'}</b><span>${label}</span></div>
    <div class="lim-bar${ok || warn ? ' unknown' : ''}"><i style="width:${p != null ? Math.min(100, p) : ok || warn ? 100 : 0}%"></i></div>
    <div class="lim-reset">${w?.resets_at ? `${icon('rotate-ccw')} ${esc(resetLabel(w.resets_at))}` : '&nbsp;'}</div></div>`;
}

/** Full widget: two bars, or a red "out of tokens" banner. Empty string when nothing is known. */
export function limitsHtml(l = last) {
  if (!l || !l.known) return '';
  if (l.limited) return `<div class="lim-out" title="Claude usage limit reached">${icon('battery-low')}<div><b>No tokens</b><span>${icon('rotate-ccw')} ${esc(resetLabel(l.limited_until))}</span></div></div>`;
  return `<div class="lims">${bar('clock', '5h', l.five_hour)}${bar('calendar', 'Week', l.seven_day)}</div>`;
}

/** Details on tap: both windows with reset times, and why exact numbers are missing (if they are). */
export function limitsModal(l = last) {
  const row = (ic, label, w) => `<div class="row nowrap" style="gap:10px;margin:10px 0">${icon(ic)}<b class="grow">${label}</b>
    <span>${w?.pct != null ? Math.round(w.pct) + '% used' : /allowed/.test(w?.status || '') ? 'Available' : 'Unknown'}</span>
    <span class="muted small">${w?.resets_at ? `${icon('rotate-ccw')} ${esc(resetLabel(w.resets_at))}` : ''}</span></div>`;
  const missing = l && [l.five_hour, l.seven_day].some((w) => w?.pct == null);
  modal(`<h2>${icon('gauge')} Claude usage</h2>
    <p class="small muted" style="margin-top:0">Shared by everyone on this server. ${poweredBy(l)}.</p>
    ${l?.limited ? `<p style="color:#ff6b70">${icon('battery-low')} Limit reached, back ${esc(resetLabel(l.limited_until))}</p>` : ''}
    ${row('clock', '5-hour window', l?.five_hour)}${row('calendar', 'Week', l?.seven_day)}
    ${missing ? `<div class="plan-hint">${icon('info')}<span>Exact percentages come from Claude's usage page, which the server could not read${l?.usage_error ? ` (${esc(l.usage_error)})` : ''}.
      The server owner can fix this once: in the TrueNAS shell run <code>sudo docker exec -it sport claude</code>, type <code>/login</code>, follow the link, then close it with Ctrl+C.</span></div>` : ''}`);
}

/** One-line version for small spots (gym logger, chat). */
export function limitsLine(l = last) {
  if (!l || !l.known) return '';
  if (l.limited) return `<span class="lim-inline out">${icon('battery-low')} Coach back ${esc(resetLabel(l.limited_until))}</span>`;
  const p = (w) => (w?.pct != null ? Math.round(w.pct) + '%' : /allowed/.test(w?.status || '') ? 'OK' : '–');
  return `<span class="lim-inline ${level(Math.max(l.five_hour?.pct ?? 0, l.seven_day?.pct ?? 0))}" title="Claude usage: 5-hour window / week">${icon('clock')} ${p(l.five_hour)} ${icon('calendar')} ${p(l.seven_day)}</span>`;
}

/** Keeps an element's content in sync with the latest limits. Returns an unsubscribe fn. */
export function bindLimits(el, render = limitsHtml) {
  const upd = (e) => {
    if (e && !el.isConnected) return window.removeEventListener(EVT, upd); // element gone: stop listening
    el.innerHTML = render(last);
  };
  upd();
  window.addEventListener(EVT, upd);
  return () => window.removeEventListener(EVT, upd);
}

/** Calls fn with the latest limits now and on every change. Returns an unsubscribe fn. */
export function onLimits(fn) {
  const upd = () => fn(last);
  upd();
  window.addEventListener(EVT, upd);
  return () => window.removeEventListener(EVT, upd);
}

/** True while Claude's limit is reached (the coach can't answer until limited_until). */
export const isLimited = (l = last) => !!(l?.limited && (!l.limited_until || new Date(l.limited_until) > new Date()));

/** A slim always-visible bar (under the coach tabs): "5h 42% · 16:30 | Week 18% · Tue 09:00". */
export function limitsStrip(l = last) {
  const de = isGerman();
  if (!l) return `<span class="ls-item muted">${icon('gauge')} ${de ? 'Claude-Limits werden geladen…' : 'Loading Claude limits…'}</span>`;
  if (!l.known) return `<span class="ls-item muted">${icon('gauge')} ${de ? 'Claude-Limits unbekannt' : 'Claude limits unknown'}</span>`;
  if (isLimited(l)) return `<span class="ls-item out">${icon('battery-low')} <b>${de ? 'Limit erreicht' : 'Limit reached'}</b> · ${de ? 'Coach wieder ab' : 'coach back'} <b>${esc(resetLabel(l.limited_until))}</b></span>`;
  const item = (ic, label, w) => {
    const p = w?.pct;
    const val = p != null ? `${Math.round(p)}%` : w?.status === 'allowed_warning' ? (de ? 'hoch' : 'high') : /allowed/.test(w?.status || '') ? 'OK' : '–';
    const lv = p != null ? level(p) : w?.status === 'allowed_warning' ? 'high' : 'low';
    return `<span class="ls-item ${lv}">${icon(ic)} ${label} <b>${val}</b>${w?.resets_at ? `<small>${icon('rotate-ccw')}${esc(resetLabel(w.resets_at))}</small>` : ''}</span>`;
  };
  return `${item('clock', '5h', l.five_hour)}${item('calendar', de ? 'Woche' : 'Week', l.seven_day)}${icon('chevron-right', 'ls-more')}`;
}
