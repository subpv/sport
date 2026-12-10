// Activity card used in the home feed and on athlete pages.
import { post, mediaUrl } from '../api.js';
import { esc, avatar, when, km, duration, durationWords, paceLabel, sportIcon, distLabel } from '../ui.js';
import { staticMap } from '../map.js';

export function metricsHtml(a) {
  const t = a.moving_s || a.elapsed_s;
  if (a.sport === 'gym') {
    const sets = (a.gym?.exercises || []).reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
    return `<div class="metrics"><div class="metric"><small>Time</small><b>${durationWords(t)}</b></div>
      <div class="metric"><small>Exercises</small><b>${a.gym?.exercises?.length || 0}</b></div>
      <div class="metric"><small>Sets</small><b>${sets}</b></div>
      <div class="metric"><small>Volume</small><b>${Math.round(a.volume_kg).toLocaleString()} kg</b></div></div>`;
  }
  return `<div class="metrics">
    ${a.distance_m ? `<div class="metric"><small>Distance</small><b>${km(a.distance_m)} km</b></div>` : ''}
    ${a.distance_m ? `<div class="metric"><small>${a.sport === 'ride' ? 'Speed' : 'Pace'}</small><b>${paceLabel(a.sport, a.distance_m, t)}</b></div>` : ''}
    <div class="metric"><small>Time</small><b>${durationWords(t)}</b></div>
    ${a.elev_gain_m > 5 ? `<div class="metric"><small>Elev</small><b>${Math.round(a.elev_gain_m)} m</b></div>` : ''}
  </div>`;
}

export function feedCard(a) {
  const gymLine = a.sport === 'gym' && a.gym?.exercises?.length
    ? `<p class="gym-summary">${a.gym.exercises.slice(0, 4).map((e) => { const top = Math.max(0, ...e.sets.filter((s) => s.done).map((s) => s.weight_kg)); return `<b>${esc(e.name)}</b> ${e.sets.filter((s) => s.done).length}×${top ? ` ${top} kg` : ''}`; }).join(' · ')}${a.gym.exercises.length > 4 ? ' …' : ''}</p>` : '';
  const bests = Object.keys(a.bests || {}).filter((d) => [1000, 5000, 10000, 21097, 42195].includes(Number(d)));
  const media = a.media?.length
    ? `<div class="media-strip">${a.media.slice(0, 3).map((m) => m.mime.startsWith('video') ? `<video src="${mediaUrl(m.id)}#t=0.5" muted playsinline preload="metadata"></video>` : `<img src="${mediaUrl(m.id)}" loading="lazy" alt="">`).join('')}</div>` : '';
  return `
  <article class="card act" data-id="${a.id}">
    <div class="act-head">
      <a href="#/athlete/${a.user.id}">${avatar(a.user, 40)}</a>
      <div class="grow"><a class="who" href="#/athlete/${a.user.id}">${esc(a.user.display_name)}</a><div class="muted small">${sportIcon(a.sport)} ${when(a.start_time)}${a.visibility === 'private' ? ' · 🔒 Only you' : ''}</div></div>
    </div>
    <a class="act-body" href="#/activity/${a.id}" style="display:block">
      <span class="act-title">${esc(a.title)}</span>
      ${a.description ? `<p class="muted small">${esc(a.description.slice(0, 180))}${a.description.length > 180 ? '…' : ''}</p>` : ''}
      ${metricsHtml(a)}
      ${gymLine}
      ${bests.length ? `<div class="bests-badges">${bests.map((d) => `<span>🏅 ${distLabel(d)} ${duration(a.bests[d])}</span>`).join('')}</div>` : ''}
    </a>
    ${a.route ? `<a href="#/activity/${a.id}">${staticMap(a.route)}</a>` : ''}
    ${media}
    <div class="act-foot">
      <button class="kudo ${a.kudoed ? 'on' : ''}" ${a.mine ? 'disabled title="You can\'t give yourself kudos"' : ''}>👏 <span>${a.kudos}</span></button>
      <a href="#/activity/${a.id}"><button>💬 ${a.comment_count}</button></a>
    </div>
  </article>`;
}

export function bindFeed(root) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('.kudo');
    if (!b || b.disabled) return;
    const id = b.closest('[data-id]').dataset.id;
    const r = await post(`/activities/${id}/kudos`);
    b.classList.toggle('on', r.kudoed);
    b.querySelector('span').textContent = r.kudos;
  });
}
