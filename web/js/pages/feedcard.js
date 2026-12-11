import { loc } from '../i18n.js';
// Activity card used in the home feed and on athlete pages.
import { post, patch, mediaUrl } from '../api.js';
import { state } from '../state.js';
import { esc, avatar, when, km, num, duration, durationWords, paceParts, sportBadge, distLabel, icon, stat, toast, feelPicker, NO_POSTER } from '../ui.js';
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
    ? `<div class="lift-chips">${a.gym.exercises.slice(0, 5).map((e) => { const top = Math.max(0, ...e.sets.filter((s) => s.done).map((s) => s.weight_kg)); return `<span>${esc(e.name)}${top ? ` <b>${num(top)}</b>` : ''}</span>`; }).join('')}${a.gym.exercises.length > 5 ? `<span>+${a.gym.exercises.length - 5}</span>` : ''}</div>` : '';
  const bests = Object.keys(a.bests || {}).filter((d) => [1000, 5000, 10000, 21097, 42195].includes(Number(d)));
  const slides = carousel(a);
  return `
  <article class="card act" data-id="${a.id}">
    <div class="act-head">
      <a href="#/athlete/${a.user.id}">${avatar(a.user, 40)}</a>
      <div class="grow"><a class="who" href="#/athlete/${a.user.id}">${esc(a.user.display_name)}</a><div class="muted small">${when(a.start_time)}${a.source === 'garmin' ? ` · <span title="Synced from Garmin">${icon('watch')}</span>` : a.source === 'strava' ? ` · <span title="Imported from Strava" style="color:#fc4c02">${icon('route')}</span>` : ''}${a.visibility === 'private' ? ` · ${icon('lock')}` : ''}</div></div>
      ${sportBadge(a.sport, 36)}
    </div>
    <a class="act-body" href="#/activity/${a.id}">
      <span class="act-title">${esc(a.title)}</span>
      ${a.gym?.gym_name ? `<div class="act-place small muted">${icon('map-pin')} <span data-noi18n>${esc(a.gym.gym_name)}</span></div>` : ''}
      ${a.description ? `<p class="act-desc">${esc(a.description).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>` : ''}
      ${statsHtml(a)}
      ${lifts}
      ${bests.length ? `<div class="pr-badges">${bests.map((d) => `<span>${icon('medal')} ${distLabel(Number(d))} ${duration(a.bests[d])}</span>`).join('')}</div>` : ''}
    </a>
    ${a.mine && !a.feeling && Date.now() - Date.parse(a.start_time) < 2 * 86400e3 ? `<div class="act-feel" data-feel="${a.id}"><small>How did it feel?</small>${feelPicker(null, `feel${a.id}`)}</div>` : ''}
    ${slides}
    <div class="act-foot">
      <button class="kudo ${a.kudoed ? 'on' : ''}" ${a.mine ? 'disabled' : ''} title="Kudos">${icon('thumbs-up')} <span>${a.kudos}</span></button>
      <a class="c-count" href="#/activity/${a.id}" title="Comments">${icon('message-circle')} ${a.comment_count}</a>
      ${a.media?.some((m) => m.kind === 'flyover') ? `<a href="#/activity/${a.id}" title="3D flyover" style="margin-left:auto">${icon('clapperboard')}</a>` : ''}
    </div>
    <div class="fc-comments">
      ${a.comment_count > (a.comments_preview?.length || 0) ? `<a class="fc-all small muted" href="#/activity/${a.id}">${a.comment_count === 1 ? 'View 1 comment' : `View all ${a.comment_count} comments`}</a>` : ''}
      <div class="fc-list">${(a.comments_preview || []).map(feedComment).join('')}</div>
      <form class="fc-add">${state.me ? avatar(state.me, 26) : ''}<input name="text" placeholder="Add a comment…" maxlength="1000" autocomplete="off"><button class="fc-send" title="Send">${icon('send')}</button></form>
    </div>
  </article>`;
}

/** The 3D flyover first, then the rest in upload order. */
export const flyoverFirst = (media = []) => [...media].sort((x, y) => (y.kind === 'flyover') - (x.kind === 'flyover'));

/** Flyover, map and photos/videos side by side: swipe sideways like an Instagram post. */
function carousel(a) {
  const all = flyoverFirst(a.media);
  const fly = all[0]?.kind === 'flyover' ? [all[0]] : [];
  const media = all.slice(fly.length);
  const h = a.route ? 240 : 340;
  const slide = (m) => (m.mime.startsWith('video')
      ? `<div class="car-slide vid"><video src="${mediaUrl(m.id)}#t=0.5" poster="${NO_POSTER}" muted playsinline loop preload="metadata"></video><span class="car-play">${icon('play')}</span></div>`
      : `<a class="car-slide" href="#/activity/${a.id}"><img src="${mediaUrl(m.id)}" loading="lazy" alt=""></a>`);
  const items = [
    ...fly.map(slide),
    ...(a.route ? [`<a class="car-slide" href="#/activity/${a.id}">${staticMap(a.route, { height: h })}</a>`] : []),
    ...media.map(slide),
  ];
  if (!items.length) return '';
  const n = items.length;
  return `<div class="carousel" style="--h:${h}px"><div class="car-track">${items.join('')}</div>
    ${n > 1 ? `<span class="car-count" data-noi18n>1/${n}</span><div class="car-dots">${items.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}</div>`;
}

/** Keeps the dots and the counter in step, and plays the video you swiped to. */
function onCarouselScroll(track) {
  const i = Math.round(track.scrollLeft / track.clientWidth);
  const car = track.parentElement;
  if (car.dataset.i === String(i)) return;
  car.dataset.i = i;
  car.querySelectorAll('.car-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
  const c = car.querySelector('.car-count'); if (c) c.textContent = `${i + 1}/${track.children.length}`;
  [...track.children].forEach((sl, k) => { const v = sl.querySelector('video'); if (!v) return; if (k === i) v.play().catch(() => {}); else v.pause(); });
}

/** A flyover in the first slide plays (muted, looping) while the post is on screen, like a reel. */
function autoplayFirst(root) {
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    for (const { target: v, isIntersecting } of entries) {
      const car = v.closest('.carousel');
      const first = !car || !car.dataset.i || car.dataset.i === '0';
      if (isIntersecting && first) v.play().catch(() => {}); else v.pause();
    }
  }, { threshold: 0.6 });
  const scan = () => root.querySelectorAll('.car-track > .car-slide.vid:first-child video:not([data-auto])').forEach((v) => { v.dataset.auto = 1; io.observe(v); });
  scan();
  new MutationObserver(scan).observe(root, { childList: true, subtree: true });
}

const feedComment = (c) => `<div class="fc-row"><a href="#/athlete/${c.user_id}">${avatar({ id: c.user_id, display_name: c.display_name, avatar_color: c.avatar_color, avatar_v: c.avatar_v }, 26)}</a>
  <div class="fc-text grow"><a class="who" href="#/athlete/${c.user_id}">${esc(c.display_name)}</a> <span data-noi18n>${esc(c.text)}</span></div>${likeBtn(c)}</div>`;

/** Heart on a comment. Your own comments only show the count. */
export const likeBtn = (c) => `<button class="c-like ${c.liked ? 'on' : ''}" data-like="${c.id}" ${c.user_id === state.me?.id ? 'disabled' : ''} title="Like">${icon('heart')}<span>${c.likes || ''}</span></button>`;

/** Click handler for comment hearts (feed and activity page). */
export async function onLikeClick(e) {
  const b = e.target.closest('.c-like');
  if (!b || b.disabled) return false;
  e.preventDefault();
  const on = !b.classList.contains('on');
  b.classList.toggle('on', on); // answer right away, fix up after the server replies
  b.classList.add('pop'); setTimeout(() => b.classList.remove('pop'), 300);
  if (on) navigator.vibrate?.(8);
  try {
    const r = await post(`/comments/${b.dataset.like}/like`);
    b.classList.toggle('on', r.liked);
    b.querySelector('span').textContent = r.likes || '';
  } catch (err) { b.classList.toggle('on', !on); toast(err.message, 'error'); }
  return true;
}

export function bindFeed(root) {
  // comment right in the feed
  root.addEventListener('submit', async (e) => {
    const f = e.target.closest('.fc-add');
    if (!f) return;
    e.preventDefault();
    const input = f.querySelector('input'), text = input.value.trim();
    if (!text) return;
    input.disabled = true;
    try {
      const card = f.closest('[data-id]');
      const all = await post(`/activities/${card.dataset.id}/comments`, { text });
      input.value = '';
      card.querySelector('.fc-list').innerHTML = all.slice(-3).map(feedComment).join('');
      const more = card.querySelector('.fc-all');
      if (all.length > 3) {
        const html = `<a class="fc-all small muted" href="#/activity/${card.dataset.id}">View all ${all.length} comments</a>`;
        if (more) more.outerHTML = html; else card.querySelector('.fc-comments').insertAdjacentHTML('afterbegin', html);
      }
      const count = card.querySelector('.c-count');
      if (count) count.innerHTML = `${icon('message-circle')} ${all.length}`;
    } catch (err) { toast(err.message, 'error'); }
    input.disabled = false;
  });
  root.addEventListener('play', (e) => e.target.closest?.('.car-slide')?.classList.add('playing'), true);
  root.addEventListener('pause', (e) => e.target.closest?.('.car-slide')?.classList.remove('playing'), true);
  root.addEventListener('scroll', (e) => { if (e.target.classList?.contains('car-track')) onCarouselScroll(e.target); }, true);
  autoplayFirst(root);
  root.addEventListener('click', async (e) => {
    const fb = e.target.closest('.act-feel button[data-v]');
    if (fb) { // "How did it feel?" on your own fresh activity (imports never ask)
      const feel = fb.closest('.act-feel');
      feel.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === fb));
      navigator.vibrate?.(8);
      try { await patch(`/activities/${feel.dataset.feel}`, { feeling: Number(fb.dataset.v) }); toast('Saved', 'ok'); setTimeout(() => { feel.hidden = true; }, 450); } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const vid = e.target.closest('.car-slide.vid');
    if (vid) { const v = vid.querySelector('video'); if (v.paused) v.play().catch(() => {}); else v.pause(); return; }
    if (await onLikeClick(e)) return;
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
