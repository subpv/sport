import { get, cached, tz, setOutboxUser } from './api.js';
import { lang, setLang } from './i18n.js';

export const state = { me: null, streaks: null, info: null };

export async function refreshMe() {
  return useMe(await get(`/me?tz=${tz()}`));
}

/**
 * App start: open right away with what's saved on the phone and update from the server in
 * the background. Only the very first start (nothing saved yet) waits for the server.
 */
export async function startMe() {
  const saved = await Promise.race([cached(`/me?tz=${tz()}`), new Promise((r) => setTimeout(r, 1500))]).catch(() => undefined);
  if (saved?.user) {
    useMe(saved);
    refreshMe().catch(() => {}); // offline or server restarting: keep the saved state
    return saved;
  }
  return refreshMe();
}

function useMe(r) {
  state.me = r.user;
  setOutboxUser(r.user.id);
  // The language chosen on another device wins, unless this one was just set here.
  if (r.user.lang && !localStorage.getItem('lang')) {
    const before = lang();
    setLang(r.user.lang);
    if (r.user.lang !== before) location.reload();
  }
  state.streaks = r.streaks;
  window.dispatchEvent(new Event('sport:me')); // reminders follow the streak
  return r;
}
