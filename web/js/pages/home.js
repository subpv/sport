import { get, tz } from '../api.js';
import { state, refreshMe } from '../state.js';
import { $, esc, avatar, loading, errorBox, sportIcon, SPORTS, niceDate } from '../ui.js';
import { feedCard, bindFeed } from './feedcard.js';

export function streakCard(streaks) {
  const s = streaks;
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const todayIdx = (new Date().getDay() + 6) % 7;
  const labels = s.last7.map((_, i) => days[(todayIdx - 6 + i + 14) % 7]);
  const msg = s.day.current === 0 ? 'Start a streak today!' : s.day.trainedToday ? 'Streak secured for today 💪' : 'Train today to keep it alive!';
  return `<div class="card streak-card">
    <div class="streak-flame">${s.day.current ? '🔥' : '🌱'}</div>
    <div>
      <div class="row between"><div><span class="streak-num">${s.day.current}</span> <span class="muted">day streak</span></div>
      <div class="muted small" title="Weeks in a row with at least one activity">📅 ${s.week.current} wk</div></div>
      <div class="small muted">${msg} · best ${s.day.longest} days</div>
      <div class="week-dots">${s.last7.map((on, i) => `<span class="${on ? 'on' : ''}">${labels[i]}</span>`).join('')}</div>
    </div></div>`;
}

export function sessionSummary(s, { title = true } = {}) {
  const d = s.details || {};
  const bits = [d.duration_min ? `${d.duration_min} min` : '', d.distance_km ? `${d.distance_km} km` : '', d.target || ''].filter(Boolean).join(' · ');
  return `${title ? `<div class="row between"><h3 style="margin:0">${sportIcon(s.sport)} ${esc(s.title)}</h3>${d.intensity ? `<span class="pill ${d.intensity}">${d.intensity}</span>` : ''}</div>` : d.intensity ? `<span class="pill ${d.intensity}">${d.intensity}</span>` : ''}
    ${bits ? `<p class="small muted">${esc(bits)}</p>` : ''}
    ${d.intervals ? `<p class="small">⏱ ${esc(d.intervals)}</p>` : ''}
    ${d.description ? `<p class="small">${esc(d.description)}</p>` : ''}
    ${d.exercises?.length ? `<ul class="session-ex">${d.exercises.map((e) => `<li>${esc(e.name)}: ${e.sets}×${esc(e.reps)}${e.weight_kg ? ` @ ${e.weight_kg} kg` : ''}</li>`).join('')}</ul>` : ''}`;
}

export async function render(view) {
  const me = state.me;
  const h = new Date().getHours();
  view.innerHTML = `
    <div class="hello"><div><div class="muted small">${h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}</div><h1 style="margin:0">${esc(me.display_name)}</h1></div>
      <a href="#/settings">${avatar(me, 42)}</a></div>
    <div id="streak"></div>
    <div id="today"></div>
    <div class="card"><h3>Start training</h3><div class="quick">
      ${['run', 'ride', 'walk', 'gym'].map((s) => `<button data-sport="${s}"><span>${SPORTS[s].icon}</span>${SPORTS[s].label}</button>`).join('')}
    </div></div>
    <div id="friends"></div>
    <h2 style="margin-top:20px">Feed</h2>
    <div id="feed">${loading()}</div>
    <div class="row" style="justify-content:center"><button class="btn ghost hidden" id="more">Load more</button></div>`;

  view.querySelectorAll('.quick button').forEach((b) => (b.onclick = () => (location.hash = `#/record/${b.dataset.sport}`)));

  refreshMe().then(() => ($('#streak').innerHTML = streakCard(state.streaks))).catch(() => {});
  $('#streak').innerHTML = streakCard(state.streaks);

  get(`/coach/upcoming?tz=${tz()}`).then(({ today, sessions }) => {
    const todays = sessions.filter((s) => s.date === today && !s.skipped);
    const next = sessions.find((s) => s.date > today && !s.activity_id && !s.skipped);
    if (!todays.length && !next) {
      $('#today').innerHTML = `<div class="card today-card"><div class="row between"><div><h3 style="margin:0">🧠 No plan for today</h3><p class="small muted">Let the coach build a plan or a gym workout for you.</p></div><a class="btn sm" href="#/coach">Open coach</a></div></div>`;
      return;
    }
    $('#today').innerHTML = todays.map((s) => `<div class="card today-card">
        <div class="muted small">TODAY'S SESSION ${s.activity_id ? '· <span class="pill done">done ✓</span>' : ''}</div>
        ${sessionSummary(s)}
        ${s.activity_id ? `<a class="btn ghost block" style="margin-top:10px" href="#/activity/${s.activity_id}">View activity</a>` : `<a class="btn primary big block" href="#/record/session/${s.id}">▶ Start training</a>`}
      </div>`).join('') + (next && !todays.some((s) => !s.activity_id) ? `<div class="card"><div class="muted small">NEXT UP · ${niceDate(next.date)}</div>${sessionSummary(next)}</div>` : '');
  }).catch(() => {});

  get(`/users?tz=${tz()}`).then((users) => {
    if (users.length < 2) return;
    $('#friends').innerHTML = `<div class="card"><div class="row between"><h3 style="margin:0">Friends</h3><a class="small muted" href="#/friends">Leaderboard ›</a></div>
      <div class="friends-strip" style="margin-top:10px">${users.map((u) => `<a href="#/athlete/${u.id}">${avatar(u, 46)}${u.streaks.day.current ? `<span class="fire">🔥${u.streaks.day.current}</span>` : ''}<span>${esc(u.display_name.split(' ')[0])}</span></a>`).join('')}</div></div>`;
  }).catch(() => {});

  const feed = $('#feed');
  bindFeed(feed);
  let last = null;
  async function load() {
    try {
      const items = await get(`/activities?limit=15${last ? `&before=${encodeURIComponent(last)}` : ''}`);
      if (!last) feed.innerHTML = items.length ? '' : `<div class="empty"><div class="big">🏁</div>No activities yet. Hit record and get moving!</div>`;
      feed.insertAdjacentHTML('beforeend', items.map(feedCard).join(''));
      last = items.at(-1)?.start_time;
      $('#more').classList.toggle('hidden', items.length < 15);
    } catch (e) { feed.innerHTML = errorBox(e); }
  }
  $('#more').onclick = load;
  await load();
}
