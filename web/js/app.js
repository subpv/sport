import { token, serverUrl, isNative, flushOutbox } from './api.js';
import { state, refreshMe } from './state.js';
import { $, $$, toast, errorBox } from './ui.js';

// Lazy-loaded pages. Each module exports render(view, params) and may return a cleanup function.
const routes = [
  [/^#\/server$/, 'auth', 'server', true],
  [/^#\/login$/, 'auth', 'login', true],
  [/^#\/register$/, 'auth', 'register', true],
  [/^#\/?$/, 'home', null],
  [/^#\/record$/, 'record', null],
  [/^#\/record\/session\/(\d+)$/, 'record', 'session'],
  [/^#\/record\/(\w+)$/, 'record', 'sport'],
  [/^#\/activity\/(\d+)$/, 'activity', null],
  [/^#\/stats(?:\/(\d+))?$/, 'stats', null],
  [/^#\/trophies(?:\/(\d+))?$/, 'trophies', null],
  [/^#\/coach(?:\/(\w+))?$/, 'coach', null],
  [/^#\/gym(?:\/(\d+))?$/, 'gym', null],
  [/^#\/friends$/, 'friends', null],
  [/^#\/athlete\/(\d+)$/, 'athlete', null],
  [/^#\/settings$/, 'settings', null],
  [/^#\/more$/, 'more', null],
];

let cleanup = null;
let renderId = 0;

async function route() {
  const hash = location.hash || '#/';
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
    try { await refreshMe(); } catch (e) { if (e.status === 401) return; view.innerHTML = errorBox(e) + retryBtn(); bindRetry(); return; }
  }
  $('#nav').classList.toggle('hidden', !!isPublic);
  const section = hash.split('/')[1] || 'home';
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === (section || 'home') || (section === '' && a.dataset.nav === 'home')));

  view.className = '';
  view.innerHTML = '';
  window.scrollTo(0, 0);
  try {
    const mod = await import(`./pages/${page}.js`);
    if (id !== renderId) return;
    const params = re.exec(hash).slice(1);
    cleanup = await mod.render(view, { mode, params });
  } catch (e) {
    console.error(e);
    view.innerHTML = errorBox(e) + retryBtn();
    bindRetry();
  }
}

const retryBtn = () => `<button class="btn" id="retry">Try again</button>`;
const bindRetry = () => { const b = $('#retry'); if (b) b.onclick = () => { state.me = null; route(); }; };

window.addEventListener('hashchange', route);
window.addEventListener('online', async () => { const n = await flushOutbox(); if (n) toast(`Uploaded ${n} activit${n > 1 ? 'ies' : 'y'} recorded offline ✅`); });

// Android back button: go back in the app instead of closing it
window.Capacitor?.Plugins?.App?.addListener?.('backButton', ({ canGoBack }) => {
  if (location.hash && location.hash !== '#/' && canGoBack !== false) history.back();
  else window.Capacitor.Plugins.App.exitApp();
});

route();
if (token()) flushOutbox().then((n) => n && toast(`Uploaded ${n} activit${n > 1 ? 'ies' : 'y'} recorded offline ✅`)).catch(() => {});
