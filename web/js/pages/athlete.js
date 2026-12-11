import { get, tz } from '../api.js';
import { $, esc, avatar, icon, loading, empty } from '../ui.js';
import { feedCard, bindFeed } from './feedcard.js';
import { streakCard } from './home.js';
import { friendButtons, bindFriendButtons } from './friends.js';

export async function render(view, { params }) {
  const id = Number(params[0]);
  const draw = async () => {
    const u = await get(`/users/${id}?tz=${tz()}`);
    const head = `<div class="row nowrap" style="margin-bottom:14px"><button class="icon-btn" onclick="history.back()">${icon('arrow-left')}</button>${avatar(u, 60)}<div class="grow"><h1 style="margin:0">${esc(u.display_name)}</h1><div class="muted small">@${esc(u.username)}</div></div>
      ${u.relation === 'friends' ? `<button class="icon-btn" data-unfriend="${u.id}" title="Remove friend">${icon('user-minus')}</button>` : ''}</div>`;
    if (u.relation !== 'friends' && u.relation !== 'me') { // not friends: who it is and what you can do
      const text = { received: 'wants to be friends with you.', sent: 'has not answered your friend request yet.' }[u.relation] || 'Become friends to see each other\'s workouts, streaks and stats.';
      view.innerHTML = `${head}<div class="card" style="text-align:center;padding:28px 18px">${icon('lock')}<p class="muted">${u.relation === 'received' || u.relation === 'sent' ? `<b>${esc(u.display_name)}</b> ` : ''}${text}</p>
        <div class="row" style="justify-content:center;gap:8px">${friendButtons(u)}</div></div>`;
      return;
    }
    view.innerHTML = `${head}
      ${streakCard(u.streaks)}
      <div class="grid2" style="margin-bottom:12px"><a class="btn" href="#/stats/${id}">${icon('chart-column')} Stats</a><a class="btn" href="#/trophies/${id}">${icon('trophy')} ${u.trophies.length}</a></div>
      ${u.trophies.length ? `<div class="card"><div class="row" style="gap:8px">${u.trophies.slice(0, 12).map((t) => `<span class="medal ${t.tier}" title="${esc(t.name)}" style="width:42px;height:42px;font-size:1.3rem;margin:0">${t.icon}</span>`).join('')}</div></div>` : ''}
      <div class="sec-title"><span>Activities</span>${icon('activity')}</div><div id="feed">${loading()}</div>`;
    const feed = $('#feed');
    bindFeed(feed);
    const items = await get(`/activities?user=${id}&limit=30`);
    feed.innerHTML = items.length ? items.map(feedCard).join('') : empty('person-running', 'No activities yet.');
  };
  bindFriendButtons(view, draw);
  await draw();
}
