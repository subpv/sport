import { get, tz, setOutboxUser } from './api.js';
import { lang, setLang } from './i18n.js';

export const state = { me: null, streaks: null, info: null };

export async function refreshMe() {
  const r = await get(`/me?tz=${tz()}`);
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
