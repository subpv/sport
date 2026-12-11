import { isGerman } from '../i18n.js';
import { get, post, del, tz } from '../api.js';
import { state } from '../state.js';
import { $, esc, avatar, icon, km, durationWords, toast, confirmBox } from '../ui.js';

const SORTS = [['streak', 'flame', 'Streak'], ['distance', 'route', 'Km'], ['time', 'clock', 'Time'], ['count', 'activity', 'Workouts']];

/** A dot on "More" and a count on "Friends" while someone waits for your answer. */
export function markRequests(n) {
  state.me && (state.me.friend_requests = n);
  document.querySelectorAll('[data-nav="more"], [data-nav="friends"], a[href="#/friends"].card').forEach((el) => {
    el.classList.toggle('has-req', n > 0);
    el.dataset.req = n > 0 ? String(n) : '';
  });
}

/** The buttons for one person, depending on where you stand with them. */
export function friendButtons(u) {
  switch (u.relation) {
    case 'received': return `<button class="btn primary sm" data-accept="${u.id}">${icon('check')} Accept</button><button class="btn ghost sm" data-decline="${u.id}" title="Decline">${icon('x')}</button>`;
    case 'sent': return `<button class="btn ghost sm" data-cancel="${u.id}">${icon('clock')} Requested</button>`;
    case 'friends': return '';
    default: return `<button class="btn sm" data-add="${u.id}">${icon('user-plus')} Add</button>`;
  }
}

/** Click handling for those buttons; onChange re-draws. */
export function bindFriendButtons(root, onChange) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-accept], [data-decline], [data-cancel], [data-add], [data-unfriend]');
    if (!b) return;
    e.preventDefault();
    const d = b.dataset;
    try {
      if (d.add) { await post(`/friends/${d.add}`); toast('Friend request sent', 'ok'); }
      else if (d.accept) { await post(`/friends/${d.accept}`); toast('You are friends now', 'ok'); navigator.vibrate?.(12); }
      else if (d.decline) await del(`/friends/${d.decline}`);
      else if (d.cancel) { if (!(await confirmBox('Take back your friend request?', 'Take back'))) return; await del(`/friends/${d.cancel}`); }
      else if (d.unfriend) { if (!(await confirmBox('Remove from your friends? You no longer see each other\'s activities.', 'Remove'))) return; await del(`/friends/${d.unfriend}`); }
      await onChange?.();
    } catch (err) { toast(err.message, 'error'); }
  });
}

const personRow = (u) => `<div class="lb person">${avatar(u, 40)}<span class="ellipsis grow"><b>${esc(u.display_name)}</b><br><span class="small muted">@${esc(u.username)}</span></span><span class="row nowrap" style="gap:6px">${friendButtons(u)}</span></div>`;

export async function render(view) {
  let sort = 'streak', users = [], fr = { incoming: [], friends: [], sent: [], others: [] }, q = '';
  view.innerHTML = `<h1>Friends</h1>
    <div id="requests"></div>
    <p class="small muted">${icon('calendar')} Last 7 days</p>
    <div class="tabs">${SORTS.map(([k, ic, l]) => `<button data-s="${k}" title="${l}">${icon(ic)} ${l}</button>`).join('')}</div>
    <div class="card" id="lb"></div>
    <div class="sec-title"><span>Find friends</span>${icon('user-plus')}</div>
    <p class="small muted" style="margin-top:-4px">Everyone on this server. They see your activities once they accept.</p>
    <input id="find" type="search" placeholder="Search by name" autocomplete="off" style="margin-bottom:10px">
    <div class="card" id="people"></div>`;

  const drawBoard = () => {
    const key = { streak: (u) => u.streaks.week.current, distance: (u) => u.week.d, time: (u) => u.week.t, count: (u) => u.week.n }[sort];
    const list = [...users].sort((a, b) => key(b) - key(a));
    $('#lb').innerHTML = (list.length < 2 ? `<p class="muted small" style="margin:4px 0 10px">${icon('users')} No friends yet. Add someone below, then you see each other's workouts and streaks here.</p>` : '')
      + list.map((u, i) => `<a class="lb" href="#/athlete/${u.id}"><span class="rank ${i < 3 && list.length > 1 ? 'top' : ''}">${i < 3 && list.length > 1 ? icon(['crown', 'medal', 'award'][i]) : i + 1}</span>${avatar(u, 40)}
      <span class="ellipsis"><b>${esc(u.display_name)}</b>${u.id === state.me.id ? ' <span class="pill">you</span>' : ''}<br><span class="small muted">${icon('flame')} ${u.streaks.week.current} ${isGerman() ? 'Wo' : 'wk'} · ${icon('calendar')} ${u.streaks.week.sessions} ${isGerman() ? (u.streaks.week.sessions === 1 ? 'Training' : 'Trainings') : (u.streaks.week.sessions === 1 ? 'workout' : 'workouts')}</span></span>
      <b>${{ streak: `${u.streaks.week.current} ${isGerman() ? 'Wo' : 'wk'}`, distance: `${km(u.week.d, 1)} km`, time: durationWords(u.week.t), count: u.week.n }[sort]}</b></a>`).join('');
    view.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.s === sort));
  };
  const drawPeople = () => {
    $('#requests').innerHTML = fr.incoming.length ? `<div class="card req-card"><h3>${icon('user-plus')} Friend requests</h3>${fr.incoming.map(personRow).join('')}</div>` : '';
    const match = (u) => !q || `${u.display_name} ${u.username}`.toLowerCase().includes(q);
    const list = [...fr.sent, ...fr.others].filter(match);
    $('#people').innerHTML = list.length ? list.map(personRow).join('') : `<p class="muted small" style="margin:4px 0">${q ? 'Nobody found.' : 'You are friends with everyone here.'}</p>`;
    markRequests(fr.incoming.length);
  };
  const load = async () => {
    [users, fr] = await Promise.all([get(`/users?tz=${tz()}`), get('/friends')]);
    drawBoard(); drawPeople();
  };
  view.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { sort = b.dataset.s; drawBoard(); } };
  $('#find').oninput = (e) => { q = e.target.value.trim().toLowerCase(); drawPeople(); };
  bindFriendButtons(view, load);
  await load();
}
