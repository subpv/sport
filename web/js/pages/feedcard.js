import { loc } from '../i18n.js';
// Activity card used in the home feed and on athlete pages.
import { post, mediaUrl } from '../api.js';
import { esc, avatar, when, km, duration, durationWords, paceParts, sportBadge, distLabel, icon, stat } from '../ui.js';
import { staticMap } from '../map.js';

export function statsHtml(a) {
  const t = a.moving_s || a.elapsed_s;
  if (a.sport === 'gym' && a.gym?.exercises?.length) {
    const sets = (a.gym?.exercises || []).reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
    return `<div class="stats">${stat('clock', durationWords(t))}${stat('dumbbell', a.gym?.exercises?.length || 0, 'ex')}${stat('list-checks', sets, 'sets')}${stat('weight', Math.round(a.volume_kg).toLocaleString(loc()), 'kg')}</div>`;
  }
  const [p, unit] = paceParts(a.sport, a.distance_m, t);
  return `<div class="stats">
    ${a.distance_m ? stat('route', km(a.distance_m), 'km', 'Distance') : ''}
    ${a.distance_m ? stat('gauge', p, unit, a.sport === 'ride' ? 'Speed' : 'Pace') : ''}
    ${stat('clock', duration(t), '', 'Time')}
    ${a.elev_gain_m > 5 ? stat('trending-up', Math.round(a.elev_gain_m), 'm', 'Elevation') : ''}
  </div>`;
}

export function feedCard(a) {
  const lifts = a.sport === 'gym' && a.gym?.exercises?.length
    ? `<div class="lift-chips">${a.gym.exercises.slice(0, 5).map((e) => { const top = Math.max(0, ...e.sets.filter((s) => s.done).map((s) => s.weight_kg)); return `<span>${esc(e.name)}${top ? ` <b>${top}</b>` : ''}</span>`; }).join('')}${a.gym.exercises.length > 5 ? `<span>+${a.gym.exercises.length - 5}</span>` : ''}</div>` : '';
  const bests = Object.keys(a.bests || {}).filter((d) => [1000, 5000, 10000, 21097, 42195].includes(Number(d)));
  const media = a.media?.length
    ? `<a class="media-strip" href="#/activity/${a.id}">${a.media.slice(0, 3).map((m) => m.mime.startsWith('video') ? `<video src="${mediaUrl(m.id)}#t=0.5" muted playsinline preload="metadata"></video>` : `<img src="${mediaUrl(m.id)}" loading="lazy" alt="">`).join('')}</a>` : '';
  return `
  <article class="card act" data-id="${a.id}">
    <div class="act-head">
      <a href="#/athlete/${a.user.id}">${avatar(a.user, 40)}</a>
      <div class="grow"><a class="who" href="#/athlete/${a.user.id}">${esc(a.user.display_name)}</a><div class="muted small">${when(a.start_time)}${a.source === 'garmin' ? ` · <span title="Synced from Garmin">${icon('watch')}</span>` : a.source === 'strava' ? ` · <span title="Imported from Strava" style="color:#fc4c02">${icon('route')}</span>` : ''}${a.visibility === 'private' ? ` · ${icon('lock')}` : ''}</div></div>
      ${sportBadge(a.sport, 36)}
    </div>
    <a class="act-body" href="#/activity/${a.id}">
      <span class="act-title">${esc(a.title)}</span>
      ${a.description ? `<p class="act-desc">${esc(a.description).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>` : ''}
      ${statsHtml(a)}
      ${lifts}
      ${bests.length ? `<div class="pr-badges">${bests.map((d) => `<span>${icon('medal')} ${distLabel(Number(d))} ${duration(a.bests[d])}</span>`).join('')}</div>` : ''}
    </a>
    ${a.route ? `<a href="#/activity/${a.id}">${staticMap(a.route)}</a>` : ''}
    ${media}
    <div class="act-foot">
      <button class="kudo ${a.kudoed ? 'on' : ''}" ${a.mine ? 'disabled' : ''} title="Kudos">${icon('thumbs-up')} <span>${a.kudos}</span></button>
      <a href="#/activity/${a.id}" title="Comments">${icon('message-circle')} ${a.comment_count}</a>
      ${a.media?.some((m) => m.kind === 'flyover') ? `<a href="#/activity/${a.id}" title="3D flyover" style="margin-left:auto">${icon('clapperboard')}</a>` : ''}
    </div>
  </article>`;
}

export function bindFeed(root) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('.kudo');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      const id = b.closest('[data-id]').dataset.id;
      const r = await post(`/activities/${id}/kudos`);
      b.classList.toggle('on', r.kudoed);
      b.querySelector('span').textContent = r.kudos;
    } finally { b.disabled = false; }
  });
}
