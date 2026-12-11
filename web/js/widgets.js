// Android home-screen widgets (streak, week, next session): the app hands the native widgets
// the server, login and latest numbers; they refresh themselves from the server every half hour.
// Tapping a widget opens the app on a page through a link like app.sport.training://open?to=#/record.
import { get, isNative, serverUrl, token, tz } from './api.js';

const plugin = () => (isNative() && window.Capacitor?.registerPlugin ? window.Capacitor.registerPlugin('Widgets') : null);

let timer = null;
/** Sends fresh widget data to the home screen (debounced; quietly does nothing in old app versions). */
export function updateWidgets() {
  const p = plugin();
  if (!p || !token()) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const data = await get(`/widget?tz=${tz()}`);
      await p.save({ server: serverUrl(), token: token(), data });
    } catch { /* offline or an app without widgets */ }
  }, 800);
}

export async function clearWidgets() {
  try { await plugin()?.clear(); } catch { /* app without widgets */ }
}

/** { placed, canPin } or null when this app has no widgets. */
export async function widgetStatus() {
  try { return (await plugin()?.status()) || null; } catch { return null; }
}

/** Asks the launcher to add a widget: kind 'streak' | 'week'. */
export async function pinWidget(kind) {
  const r = await plugin()?.pin({ kind });
  return !!r?.ok;
}

function openLink(url) {
  try {
    const to = new URL(url).searchParams.get('to');
    if (to && to.startsWith('#/')) location.hash = to;
  } catch { /* not ours */ }
}

export function initWidgets() {
  if (!isNative()) return;
  updateWidgets();
  window.addEventListener('sport:me', updateWidgets); // after load and after every save
  document.addEventListener('visibilitychange', () => { if (document.hidden) updateWidgets(); });
  try {
    const App = window.Capacitor.registerPlugin('App');
    App.addListener('appUrlOpen', ({ url }) => openLink(url));
    App.getLaunchUrl?.().then((r) => r?.url && openLink(r.url)).catch(() => {});
  } catch { /* no App plugin */ }
}
