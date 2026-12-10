import { get, tz } from '../api.js';
import { state } from '../state.js';
import { $, esc, avatar, km, durationWords } from '../ui.js';

export async function render(view) {
  const users = await get(`/users?tz=${tz()}`);
  let sort = 'streak';
  const draw = () => {
    const key = { streak: (u) => u.streaks.day.current, distance: (u) => u.week.d, time: (u) => u.week.t, count: (u) => u.week.n }[sort];
    const list = [...users].sort((a, b) => key(b) - key(a));
    $('#lb').innerHTML = list.map((u, i) => `<a class="lb" href="#/athlete/${u.id}"><span class="rank">${['🥇', '🥈', '🥉'][i] || i + 1}</span>${avatar(u, 40)}
      <span><b>${esc(u.display_name)}</b>${u.id === state.me.id ? ' <span class="pill">you</span>' : ''}<br><span class="small muted">🔥 ${u.streaks.day.current} days · 📅 ${u.streaks.week.current} weeks</span></span>
      <b>${{ streak: `${u.streaks.day.current} d`, distance: `${km(u.week.d, 1)} km`, time: durationWords(u.week.t), count: u.week.n }[sort]}</b></a>`).join('');
    view.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.s === sort));
  };
  view.innerHTML = `<h1>👥 Friends</h1>
    <div class="tabs">${[['streak', '🔥 Streak'], ['distance', 'Km (7d)'], ['time', 'Time (7d)'], ['count', 'Workouts (7d)']].map(([k, l]) => `<button data-s="${k}">${l}</button>`).join('')}</div>
    <div class="card" id="lb"></div>`;
  view.querySelector('.tabs').onclick = (e) => { if (e.target.dataset.s) { sort = e.target.dataset.s; draw(); } };
  draw();
}
