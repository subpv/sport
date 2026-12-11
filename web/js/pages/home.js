import { loc, isGerman } from '../i18n.js';
import { get, tz, outbox, flushOutbox } from '../api.js';
import { state, refreshMe } from '../state.js';
import { $, esc, avatar, logo, icon, loading, errorBox, empty, sportBadge, sportColor, SPORTS, niceDate, stat, km, duration, durationWords, toast, weatherChip, weatherWarn } from '../ui.js';
import { feedCard, bindFeed } from './feedcard.js';
import { friendButtons, bindFriendButtons, markRequests } from './friends.js';
import { useSessions } from '../reminders.js';
import { askFeelings, initFeelAsk } from '../feel-ask.js';

const DAY_LETTERS = isGerman() ? ['M', 'D', 'M', 'D', 'F', 'S', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** What's left this week: "1 more workout (10+ min) this week and your streak is 3 weeks" or "... to start your streak". */
export function streakToGo(left, prev) {
  const what = `${left} more workout${left === 1 ? '' : 's'} (10+ min)`;
  return prev ? `${what} this week and your streak is ${prev + 1} weeks` : `${what} this week to start your streak`;
}

/** Streak hero: week streak (2+ workouts of 10+ min a week), this week's days, this week's totals. */
export function streakCard(s, week = null) {
  const w = s.week, days = s.weekDays || [];
  const goal = w.goal || 2, left = Math.max(0, goal - (w.sessions || 0));
  // Active streak: the card burns, a little hotter every week (up to 6 weeks).
  const heat = w.current ? Math.min(1, 0.55 + w.current * 0.075).toFixed(2) : 0;
  return `<div class="card hero ${w.current ? 'lit' : ''}" style="--heat:${heat}">
    ${w.current ? `<div class="fire" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="embers" aria-hidden="true">${'<i></i>'.repeat(9)}</div>` : ''}
    <div class="flame ${w.current ? '' : 'cold'}" title="Weeks in a row with ${goal}+ workouts of 10+ min">${icon('flame')}<b>${w.current}</b></div>
    <div class="grow">
      <div class="top"><b>${w.current ? `${w.current} week streak` : (w.previous ?? 0) ? 'This week is still open' : 'No streak yet'}</b>
        ${w.done ? `<span class="pill done">${icon('check')} Week done</span>` : ''}</div>
      <div class="dots">${days.map((on, i) => `<span class="${on ? 'on' : ''} ${i === w.todayIdx ? 'today' : ''}">${on ? icon('check') : DAY_LETTERS[i]}</span>`).join('')}</div>
      <div class="small muted streak-hint">${w.done ? (w.current > 1 ? 'Streak extended. Rest well.' : 'Streak started. Rest well.') : streakToGo(left, w.previous ?? w.current)}</div>
      ${week ? `<div class="week-label">This week</div><div class="week-row">${stat('route', km(week.distance_m, 1), 'km', 'This week')}${stat('clock', durationWords(week.moving_s), '', 'This week')}${stat('activity', week.count, week.count === 1 ? 'workout' : 'workouts', 'This week')}</div>` : ''}
    </div></div>`;
}

/** Compact planned-session card. */
export function sessionCard(s, { actions = '', label = '', move = '' } = {}) {
  const d = s.details || {};
  const meta = [
    s.weather ? weatherChip(s.weather) : '',
    d.duration_min ? `<span>${icon('clock')}${d.duration_min} min</span>` : '',
    d.distance_km ? `<span>${icon('route')}${d.distance_km} km</span>` : '',
    d.target ? `<span>${icon('gauge')}${esc(d.target)}</span>` : '',
    d.intervals ? `<span>${icon('timer')}${esc(d.intervals)}</span>` : '',
  ].join('');
  return `<div class="card session-card" style="--c:${sportColor(s.sport)}">
    <div class="session-head">${sportBadge(s.sport, 46)}<div class="grow">${label ? `<small class="muted">${label}</small>` : ''}<b>${esc(s.title)}</b></div>
      ${s.activity_id ? `<span class="pill done">${icon('check')} done</span>` : d.intensity ? `<span class="pill ${d.intensity}">${d.intensity}</span>` : ''}</div>
    ${meta ? `<div class="session-meta">${meta}</div>` : ''}
    ${!s.activity_id && !s.skipped ? weatherWarn(s.weather, s.sport, move) : ''}
    ${d.description ? `<div class="session-desc">${esc(d.description)}</div>` : ''}
    ${d.exercises?.length ? `<ul class="ex-list">${d.exercises.map((e) => `<li><span class="ellipsis">${esc(e.name)}</span><b>${e.sets}×${esc(e.reps)}${e.weight_kg ? ` · ${e.weight_kg} kg` : ''}</b></li>`).join('')}</ul>` : ''}
    ${actions}
  </div>`;
}

const sumWeek = (totals) => Object.values(totals.week || {}).reduce((a, t) => ({ distance_m: a.distance_m + t.distance_m, moving_s: a.moving_s + t.moving_s, count: a.count + t.count }), { distance_m: 0, moving_s: 0, count: 0 });

const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };

let renderPending = () => {};
window.addEventListener('sport:outbox', () => renderPending());

export async function render(view) {
  const me = state.me;
  view.innerHTML = `
    <div class="topbar"><div class="brandline">${logo(34)}Sport</div>
      <div class="greet"><b>${greeting()}, ${esc(me.display_name.split(' ')[0])}</b><small>${new Date().toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' })}</small></div>
      <a href="#/settings">${avatar(me, 38)}</a></div>
    <div class="home-grid"><aside class="home-side">
      <div id="streak">${streakCard(state.streaks)}</div>
      <div id="today"></div>
      <div id="friends"></div>
    </aside><section class="home-main">
      <div class="sec-title"><span>Feed</span>${icon('activity')}</div>
      <div id="pending"></div>
      <div id="feed">${loading()}</div>
      <div class="row" style="justify-content:center"><button class="btn ghost hidden" id="more">${icon('chevron-right')} More</button></div>
    </section></div>`;
  view.classList.add('wide');

  // Activities saved without internet: shown until they are uploaded.
  renderPending = () => {
    const el = $('#pending'); if (!el) return;
    const list = outbox();
    el.innerHTML = list.length ? `<div class="card pending-card">${icon('cloud-upload')}<div class="grow"><b>${list.length === 1 ? '1 activity waiting to upload' : `${list.length} activities waiting to upload`}</b>
      <div class="small muted">${list.map((a) => esc(`${SPORTS[a.sport]?.label || 'Activity'} · ${a.distance_m ? `${km(a.distance_m)} km` : duration(a.moving_s || a.elapsed_s)}`)).slice(0, 3).join('<br>')}</div><div class="small muted">Uploads automatically when you're online.</div></div>
      <button class="btn sm" id="upNow">${icon('refresh-cw')}</button></div>` : '';
    $('#upNow')?.addEventListener('click', async () => { const n = await flushOutbox(); if (!n) toast("Still offline. It'll upload later.", 'error'); });
  };
  renderPending();


  Promise.all([refreshMe(), get(`/stats?tz=${tz()}`)]).then(([, st]) => { $('#streak') && ($('#streak').innerHTML = streakCard(state.streaks, sumWeek(st.totals))); }).catch(() => {});

  get(`/coach/upcoming?tz=${tz()}`).then(({ today, sessions }) => {
    useSessions(sessions);
    const el = $('#today');
    if (!el) return;
    const todays = sessions.filter((s) => s.date === today && !s.skipped);
    const next = sessions.find((s) => s.date > today && !s.activity_id && !s.skipped);
    if (!todays.length && !next) { el.innerHTML = ''; return; } // nothing planned: the coach is one tap away in the nav
    el.innerHTML = todays.map((s) => sessionCard(s, {
      label: 'Today',
      actions: s.activity_id ? `<a class="btn ghost block" style="margin-top:12px" href="#/activity/${s.activity_id}">${icon('eye')} View</a>`
        : `<a class="btn primary big block" style="margin-top:12px" href="#/record/session/${s.id}">${icon('play')} Start training</a>`,
    })).join('') + (next && !todays.some((s) => !s.activity_id) ? sessionCard(next, { label: niceDate(next.date) }) : '');
  }).catch(() => {});

  // friends: requests waiting for your answer, then the strip (or a way to find some)
  const friendsBox = async () => {
    const [users, fr] = await Promise.all([get(`/users?tz=${tz()}`), get('/friends')]);
    const el = $('#friends');
    if (!el) return;
    markRequests(fr.incoming.length);
    const req = fr.incoming.map((u) => `<div class="card req-card row nowrap">${avatar(u, 44)}<div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(u.display_name)}</b><div class="small muted">wants to be friends</div></div><span class="row nowrap" style="gap:6px">${friendButtons(u)}</span></div>`).join('');
    const others = users.filter((u) => u.id !== state.me.id);
    el.innerHTML = req + (others.length
      ? `<div class="sec-title"><span>Friends</span><a href="#/friends" class="icon-btn">${icon('trophy')}</a></div>
      <div class="friends-strip">${users.map((u) => { const n = u.streaks.week.current; return `<a href="#/athlete/${u.id}"><span class="pic-ring ${n ? 'on' : ''}">${avatar(u, 50)}</span><span class="ellipsis" style="max-width:60px">${esc(u.display_name.split(' ')[0])}</span>${n ? `<span class="streak-tag" title="${n} week streak">${icon('flame')}${n}</span>` : ''}</a>`; }).join('')}
        <a href="#/friends" class="add-friend"><span class="pic-ring"><span class="avatar add">${icon('user-plus')}</span></span><span>Add</span></a></div>`
      : fr.others.length || fr.sent.length ? `<a class="card row nowrap find-friends" href="#/friends">${icon('user-plus')}<div class="grow"><b>Add friends</b><div class="small muted">${fr.sent.length ? 'Waiting for an answer. Add more people from this server.' : 'See each other\'s workouts and streaks.'}</div></div><span class="chev">${icon('chevron-right')}</span></a>` : '');
  };
  friendsBox().catch(() => {});
  bindFriendButtons($('#friends'), () => { friendsBox(); last = null; load(); }); // a new friend: their posts show up

  const feed = $('#feed');
  bindFeed(feed);
  initFeelAsk();
  setTimeout(askFeelings, 1200); // new Garmin/Strava imports: how did it feel?
  let last = null;
  async function load() {
    try {
      const items = await get(`/activities?limit=15${last ? `&before=${encodeURIComponent(last)}` : ''}`);
      if (!last) feed.innerHTML = items.length ? '' : empty('person-running', 'No activities yet. Hit <b>+</b> and get moving!');
      feed.insertAdjacentHTML('beforeend', items.map(feedCard).join(''));
      last = items.at(-1)?.start_time;
      $('#more').classList.toggle('hidden', items.length < 15);
    } catch (e) { feed.innerHTML = errorBox(e); }
  }
  $('#more').onclick = load;
  await load();
}
