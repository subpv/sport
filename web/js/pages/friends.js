import { isGerman } from '../i18n.js';
import { get, tz } from '../api.js';
import { state } from '../state.js';
import { $, esc, avatar, icon, km, durationWords } from '../ui.js';

const SORTS = [['streak', 'flame', 'Streak'], ['distance', 'route', 'Km'], ['time', 'clock', 'Time'], ['count', 'activity', 'Workouts']];

export async function render(view) {
  const users = await get(`/users?tz=${tz()}`);
  let sort = 'streak';
  const draw = () => {
    const key = { streak: (u) => u.streaks.week.current, distance: (u) => u.week.d, time: (u) => u.week.t, count: (u) => u.week.n }[sort];
    const list = [...users].sort((a, b) => key(b) - key(a));
    $('#lb').innerHTML = list.map((u, i) => `<a class="lb" href="#/athlete/${u.id}"><span class="rank ${i < 3 ? 'top' : ''}">${i < 3 ? icon(['crown', 'medal', 'award'][i]) : i + 1}</span>${avatar(u, 40)}
      <span class="ellipsis"><b>${esc(u.display_name)}</b>${u.id === state.me.id ? ' <span class="pill">you</span>' : ''}<br><span class="small muted">${icon('flame')} ${u.streaks.week.current} ${isGerman() ? 'Wo' : 'wk'} · ${icon('calendar')} ${u.streaks.week.sessions} ${isGerman() ? (u.streaks.week.sessions === 1 ? 'Training' : 'Trainings') : (u.streaks.week.sessions === 1 ? 'workout' : 'workouts')}</span></span>
      <b>${{ streak: `${u.streaks.week.current} ${isGerman() ? 'Wo' : 'wk'}`, distance: `${km(u.week.d, 1)} km`, time: durationWords(u.week.t), count: u.week.n }[sort]}</b></a>`).join('');
    view.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.s === sort));
  };
  view.innerHTML = `<h1>Friends</h1><p class="small muted">${icon('calendar')} Last 7 days</p>
    <div class="tabs">${SORTS.map(([k, ic, l]) => `<button data-s="${k}" title="${l}">${icon(ic)} ${l}</button>`).join('')}</div>
    <div class="card" id="lb"></div>`;
  view.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { sort = b.dataset.s; draw(); } };
  draw();
}
