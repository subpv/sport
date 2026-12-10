import { get, tz } from './api.js';

export const state = { me: null, streaks: null, info: null };

export async function refreshMe() {
  const r = await get(`/me?tz=${tz()}`);
  state.me = r.user;
  state.streaks = r.streaks;
  return r;
}
