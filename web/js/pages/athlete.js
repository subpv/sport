import { get, tz } from '../api.js';
import { $, esc, avatar, loading } from '../ui.js';
import { feedCard, bindFeed } from './feedcard.js';
import { streakCard } from './home.js';

export async function render(view, { params }) {
  const id = Number(params[0]);
  const u = await get(`/users/${id}?tz=${tz()}`);
  view.innerHTML = `
    <div class="row" style="margin-bottom:14px">${avatar(u, 64)}<div><h1 style="margin:0">${esc(u.display_name)}</h1><div class="muted">@${esc(u.username)}</div></div></div>
    ${streakCard(u.streaks)}
    <div class="row" style="margin-bottom:14px"><a class="btn" href="#/stats/${id}">📊 Stats</a><a class="btn" href="#/trophies/${id}">🏆 ${u.trophies.length} trophies</a></div>
    ${u.trophies.length ? `<div class="card"><div class="row" style="gap:6px;font-size:1.6rem">${u.trophies.slice(0, 12).map((t) => `<span title="${esc(t.name)}">${t.icon}</span>`).join('')}</div></div>` : ''}
    <h2>Activities</h2><div id="feed">${loading()}</div>`;
  const feed = $('#feed');
  bindFeed(feed);
  const items = await get(`/activities?user=${id}&limit=30`);
  feed.innerHTML = items.length ? items.map(feedCard).join('') : `<div class="empty">No activities yet.</div>`;
}
