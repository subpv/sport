import { token, serverUrl, isNative, flushOutbox, outbox } from './api.js';
import { state, startMe } from './state.js';
import { initReminders } from './reminders.js';
import { initWidgets } from './widgets.js';
import { startUpdateChecks } from './update.js';
import { startLiveUpdates } from './live.js';
import { startI18n } from './i18n.js';
import { $, $$, toast, errorBox, icon, logo, closeTopModal, loading } from './ui.js';

const NAV = [
  ['home', '#/', 'house', 'Home'], ['stats', '#/stats', 'chart-column', 'Stats'], ['record', '#/record', 'plus', 'Record'],
  ['coach', '#/coach', 'sparkles', 'Coach'], ['more', '#/more', 'menu', 'More'],
];
const EXTRA = [['trophies', '#/trophies', 'trophy', 'Trophies'], ['gym', '#/gym', 'dumbbell', 'Gym'], ['body', '#/body', 'scale', 'Body'], ['friends', '#/friends', 'users', 'Friends'], ['settings', '#/settings', 'settings', 'Settings']];
$('#nav').innerHTML = `<div class="brand">${logo(34)}<span>Sport</span></div>`
  + NAV.map(([k, h, i, l]) => `<a href="${h}" data-nav="${k}" ${k === 'record' ? 'class="record-btn"' : ''}>${icon(i)}<em>${l}</em></a>`).join('')
  + `<div class="nav-extra">${EXTRA.map(([k, h, i, l]) => `<a href="${h}" data-nav="${k}">${icon(i)}<em>${l}</em></a>`).join('')}</div>`;

// Lazy-loaded pages. Each module exports render(view, params) and may return a cleanup function.
const routes = [
  [/^#\/server$/, 'auth', 'server', true],
  [/^#\/login$/, 'auth', 'login', true],
  [/^#\/register$/, 'auth', 'register', true],
  [/^#\/join\/([\w-]+)$/, 'auth', 'join', true],
  [/^#\/?$/, 'home', null],
  [/^#\/record$/, 'record', null],
  [/^#\/record\/session\/(\d+)$/, 'record', 'session'],
  [/^#\/record\/(\w+)$/, 'record', 'sport'],
  [/^#\/activity\/(\d+)$/, 'activity', null],
  [/^#\/stats(?:\/(\d+))?$/, 'stats', null],
  [/^#\/trophies(?:\/(\d+))?$/, 'trophies', null],
  [/^#\/coach(?:\/(\w+))?$/, 'coach', null],
  [/^#\/gym(?:\/(\d+))?$/, 'gym', null],
  [/^#\/friends(?:\/(invite))?$/, 'friends', null],
  [/^#\/athlete\/(\d+)$/, 'athlete', null],
  [/^#\/settings$/, 'settings', null],
  [/^#\/more$/, 'more', null],
  [/^#\/feedback(?:\/(all))?$/, 'feedback', null],
  [/^#\/body$/, 'body', null],
  [/^#\/welcome$/, 'welcome', null],
];

let cleanup = null;
let renderId = 0;

async function route() {
  const hash = location.hash || '#/';
  if (!/^#\/feedback/.test(hash)) state.prevPage = hash; // feedback says where it happened
  const view = $('#view');
  if (isNative() && !serverUrl() && hash !== '#/server') { location.hash = '#/server'; return; }
  const match = routes.find(([re]) => re.test(hash));
  if (!match) { location.hash = '#/'; return; }
  const [re, page, mode, isPublic] = match;
  if (!isPublic && !token()) { location.hash = '#/login'; return; }

  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  const id = ++renderId;

  if (!isPublic && !state.me) {
    if (!view.innerHTML.trim() || view.querySelector('.boot')) view.innerHTML = loading();
    try { await startMe(); } catch (e) { if (e.status === 401) return; view.innerHTML = errorBox(e) + retryBtn(); bindRetry(); return; }
    flushOutbox().then((n) => n && toast(`Uploaded ${n} activit${n > 1 ? 'ies' : 'y'} recorded offline`, 'ok')).catch(() => {});
    for (const init of [initReminders, initWidgets]) { try { init(); } catch (e) { console.error(e); } } // extras: never block the start
    setTimeout(() => import('./pages/feedback.js').then((m) => m.checkFeedbackDone()).catch(() => {}), 2500); // "your feedback is done"
  }
  // New here (or never told the coach anything): the welcome flow, once.
  if (!isPublic && page === 'home' && !state.me.has_profile && !localStorage.getItem(`welcome-skip-${state.me.id}`)) { location.hash = '#/welcome'; return; }
  $('#nav').classList.toggle('hidden', !!isPublic || page === 'welcome');
  const raw = hash.split('/')[1] || 'home';
  const section = { activity: 'home', athlete: 'friends' }[raw] || raw;
  const inMore = ['trophies', 'gym', 'friends', 'settings', 'body', 'feedback'].includes(section);
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === section || (a.dataset.nav === 'more' && inMore && innerWidth < 900)));

  // A fresh container per page: a slow page that finishes after you navigated away
  // writes into a detached element instead of the page you're looking at.
  const fresh = view.cloneNode(false);
  fresh.className = 'enter';
  fresh.innerHTML = loading();
  view.replaceWith(fresh);
  window.scrollTo(0, 0);
  setTimeout(() => fresh.classList.remove('enter'), 450);
  try {
    const mod = await import(`./pages/${page}.js`);
    if (id !== renderId) return;
    const params = re.exec(hash).slice(1);
    const c = await mod.render(fresh, { mode, params });
    if (id !== renderId) { if (typeof c === 'function') try { c(); } catch { /* ignore */ } return; }
    cleanup = c;
    window.__booted = true;
    if (!liveStarted) { liveStarted = true; startLiveUpdates(); } // this interface version works
  } catch (e) {
    if (id !== renderId) return;
    window.__booted = true;
    console.error(e);
    fresh.innerHTML = errorBox(e) + retryBtn();
    bindRetry();
  }
}

let liveStarted = false;
const retryBtn = () => `<button class="btn" id="retry">${icon('refresh-cw')} Try again</button>`;
const bindRetry = () => { const b = $('#retry'); if (b) b.onclick = () => { state.me = null; route(); }; };

window.addEventListener('hashchange', route);
// Hide the bottom bar while typing on a phone (it would sit on top of the keyboard).
if (matchMedia('(pointer: coarse)').matches) {
  const typing = (el) => el?.matches?.('textarea, [contenteditable], input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=button]):not([type=submit])');
  document.addEventListener('focusin', (e) => { if (typing(e.target)) document.body.classList.add('kb-open'); });
  // Text boxes grow with what you type (up to ~10 lines) instead of having a resize handle.
  const fitArea = (t) => { if (t?.tagName !== 'TEXTAREA' || t.closest('.chat-input')) return; t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight + 2, 260)}px`; t.style.overflowY = t.scrollHeight > 258 ? 'auto' : 'hidden'; };
  document.addEventListener('input', (e) => fitArea(e.target));
  document.addEventListener('focusin', (e) => fitArea(e.target));
  document.addEventListener('focusout', () => setTimeout(() => { if (!typing(document.activeElement)) document.body.classList.remove('kb-open'); }, 50));
}
// Offline: a small pill at the top; pages show what was saved on the phone. Saved activities
// upload as soon as the server can be reached again (checked when the phone says it's online,
// when the app comes back to the front, and every minute while something is waiting).
const uploadNow = async () => {
  if (!token() || !outbox().length) return;
  const n = await flushOutbox().catch(() => 0);
  if (n) toast(`Uploaded ${n} activit${n > 1 ? 'ies' : 'y'} recorded offline`, 'ok');
};
const pill = document.createElement('div');
pill.id = 'offline';
pill.innerHTML = `${icon('wifi-off')} <span>Offline · showing saved data</span>`;
document.body.append(pill);
window.addEventListener('sport:online', (e) => { if (e.detail) uploadNow(); });
window.addEventListener('online', uploadNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  uploadNow();
  if (state.me) import('./pages/feedback.js').then((m) => m.checkFeedbackDone()).catch(() => {});
});
setInterval(uploadNow, 60000);

// Android back button: go back in the app instead of closing it
window.Capacitor?.Plugins?.App?.addListener?.('backButton', ({ canGoBack }) => {
  if (closeTopModal()) return;
  if (location.hash && location.hash !== '#/' && canGoBack !== false) history.back();
  else window.Capacitor.Plugins.App.exitApp();
});

startI18n();
route();
startUpdateChecks();
