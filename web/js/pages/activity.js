import { loc } from '../i18n.js';
import { get, post, patch, del, api, mediaUrl, isNative } from '../api.js';
import { routeMap, flyover } from '../map.js';
import { shareCard, shareFile, shareText } from '../share.js';
import { state } from '../state.js';
import { likeBtn, onLikeClick, flyoverFirst } from './feedcard.js';
import { viewerLinks } from '../viewer.js';
import { $, $$, esc, avatar, when, km, dec, num, duration, durationWords, paceParts, pace, sportIcon, sportBadge, distLabel, toast, confirmBox, modal, SPORTS, icon, FEELINGS, sqlDate, md, drinkCard, feelPicker, bindFeel, NO_POSTER } from '../ui.js';

export async function render(view, { params }) {
  const a = await get(`/activities/${params[0]}`);
  const t = a.moving_s || a.elapsed_s;
  const hasMap = a.track?.length > 1;
  let map = null;
  const [pv, pu] = paceParts(a.sport, a.distance_m, t);

  const tiles = a.sport === 'gym'
    ? [['clock', durationWords(t), 'Time'], ...(a.gym?.exercises?.length ? [['dumbbell', a.gym.exercises.length, 'Exercises'], ['weight', `${Math.round(a.volume_kg).toLocaleString(loc())}`, 'kg lifted']] : [])]
    : [['route', km(a.distance_m), 'km'], ['timer', duration(t), 'Moving'], ['gauge', pv, pu],
       ['trending-up', Math.round(a.elev_gain_m), 'm climb'], ['clock', duration(a.elapsed_s), 'Elapsed'],
       ...(a.mine ? [[a.feeling ? FEELINGS[a.feeling - 1][0] : 'meh', a.feeling ? FEELINGS[a.feeling - 1][1] : '–', 'Feeling']] : [])]; // how it felt is yours alone

  view.innerHTML = `
    <div class="row nowrap" style="margin-bottom:12px"><button class="icon-btn" id="back" title="Back">${icon('arrow-left')}</button>
      <a href="#/athlete/${a.user.id}" class="row nowrap grow" style="gap:10px">${avatar(a.user, 40)}<div class="grow"><b>${esc(a.user.display_name)}</b><div class="muted small">${when(a.start_time)}${a.source === 'garmin' ? ` · <span title="Synced from Garmin">${icon('watch')}</span>` : a.source === 'strava' ? ` · <span title="Imported from Strava" style="color:#fc4c02">${icon('route')}</span>` : ''}${a.visibility === 'private' ? ` · ${icon('lock')}` : ''}</div></div></a>
      <button class="icon-btn" id="share" title="Share">${icon('share-2')}</button>
      ${a.mine ? `<button class="icon-btn" id="edit" title="Edit">${icon('pencil')}</button><button class="icon-btn" id="del" title="Delete">${icon('trash-2')}</button>` : ''}</div>
    <div class="row nowrap" style="margin-bottom:8px">${sportBadge(a.sport, 40)}<h1 style="margin:0" class="grow">${esc(a.title)}</h1></div>
    ${a.description ? `<div class="md muted">${md(a.description)}</div>` : ''}
    ${hasMap ? `<div class="detail-map" id="map"><div class="map-actions"><button class="btn primary" id="fly">${icon('clapperboard')} Flyover</button><button class="btn" id="terrain">${icon('layers')} 3D</button></div></div>` : ''}
    <div class="card"><div class="tiles">${tiles.map(([ic, v, l]) => `<div class="tile">${icon(ic)}<b>${v}</b><small ${l === 'Feeling' ? 'data-k="feeling"' : ''}>${l}</small></div>`).join('')}</div></div>
    ${a.mine && !a.feeling ? `<div class="card feel-ask" id="feelAsk"><b>${icon('smile')} How did it feel?</b>${feelPicker(null, 'afeel')}</div>` : ''}
    ${a.hydration && Date.now() - Date.parse(a.start_time) - a.elapsed_s * 1000 < 24 * 3600e3 ? `<div style="margin-bottom:14px">${drinkCard(a.hydration)}</div>` : ''}
    ${bestsHtml(a)}
    ${a.gym ? gymHtml(a) : ''}
    ${a.splits?.length ? splitsHtml(a) : ''}
    ${hasMap && a.track.some((p) => p[2] != null) ? `<div class="card"><h3>${icon('mountain')} Elevation</h3>${elevationSvg(a.track)}</div>` : ''}
    ${a.media.length || a.mine ? `<div class="card" id="mediaCard"><h3 class="row between" style="display:flex"><span class="row" style="gap:8px">${icon('image')} Media</span>${a.mine ? `<label class="btn sm" style="margin:0;color:var(--text);font-size:.85rem">${icon('plus')} Add<input type="file" id="up" accept="image/*,video/*" multiple hidden></label>` : ''}</h3>
      <div class="media-grid" id="media">${mediaHtml(a)}</div></div>` : ''}
    <div class="card" id="comments">
      <div class="kudos-row"><button class="btn ${a.kudoed ? 'primary' : 'ghost'}" id="kudo" ${a.mine ? 'disabled' : ''}>${icon('thumbs-up')} <span>${a.kudos}</span></button>
        <div class="avatars">${a.kudos_by.slice(0, 8).map((u) => avatar(u, 30)).join('')}</div></div>
      <div id="clist">${commentsHtml(a.comments)}</div>
      <form class="row nowrap" id="cform" style="margin-top:10px"><input name="text" placeholder="Comment" class="grow" maxlength="1000"><button class="fab" title="Send" style="background:var(--accent);color:#fff">${icon('send')}</button></form>
    </div>`;

  $('#back').onclick = () => (history.length > 1 ? history.back() : (location.hash = '#/'));
  $('#share').onclick = () => shareModal(a);
  if (hasMap) {
    const mk = (terrain) => { map?.remove(); map = routeMap($('#map'), a.track, { terrain }); if (terrain) map.once('load', () => map.easeTo({ pitch: 60, duration: 1200 })); };
    const waitLib = setInterval(() => { if (window.maplibregl) { clearInterval(waitLib); try { mk(false); } catch (e) { console.warn(e); } } }, 100);
    let terrainOn = false;
    $('#terrain').onclick = () => { terrainOn = !terrainOn; mk(terrainOn); $('#terrain').classList.toggle('primary', terrainOn); };
    $('#fly').onclick = () => openFlyover(a, () => watchFlyover(a));
  }

  $('#kudo').onclick = async () => {
    const r = await post(`/activities/${a.id}/kudos`);
    $('#kudo').className = `btn ${r.kudoed ? 'primary' : 'ghost'}`;
    $('#kudo span').textContent = r.kudos;
  };
  $('#cform').onsubmit = async (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text) return;
    $('#clist').innerHTML = commentsHtml(await post(`/activities/${a.id}/comments`, { text }));
    e.target.reset();
  };
  $('#clist').onclick = async (e) => {
    if (await onLikeClick(e)) return;
    const b = e.target.closest('[data-del-comment]');
    if (!b || !(await confirmBox('Delete this comment?', 'Delete'))) return;
    await del(`/comments/${b.dataset.delComment}`);
    b.closest('.comment').remove();
  };

  if (a.mine) {
    $('#del').onclick = async () => {
      if (!(await confirmBox('Delete this activity permanently?', 'Delete'))) return;
      await del(`/activities/${a.id}`);
      toast('Activity deleted', 'ok');
      location.hash = '#/';
    };
    $('#edit').onclick = () => editModal(a);
    // never asked for imports (Garmin, Strava) or when skipped on saving: ask here
    bindFeel($('#afeel'), async (v) => {
      try { await patch(`/activities/${a.id}`, { feeling: v }); } catch (err) { toast(err.message, 'error'); return; }
      a.feeling = v;
      const tile = $('.tile small[data-k="feeling"]')?.parentElement;
      if (tile) tile.innerHTML = `${icon(FEELINGS[v - 1][0])}<b>${FEELINGS[v - 1][1]}</b><small data-k="feeling">Feeling</small>`;
      setTimeout(() => { const box = $('#feelAsk'); if (box) box.hidden = true; }, 450);
      toast('Saved', 'ok');
    });
    $('#up').onchange = async (e) => {
      const files = [...e.target.files];
      if (!files.length) return;
      toast(`Uploading ${files.length}…`);
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      try { a.media = await api('POST', `/activities/${a.id}/media`, fd); $('#media').innerHTML = mediaHtml(a); toast('Uploaded', 'ok'); } catch (err) { toast(err.message, 'error'); }
    };
    $('#media').onclick = async (e) => {
      const b = e.target.closest('[data-del-media]');
      if (!b || !(await confirmBox('Delete this file?', 'Delete'))) return;
      await del(`/media/${b.dataset.delMedia}`);
      b.closest('.m').remove();
    };
  }

  if ($('#media')) viewerLinks($('#media')); // photos open full screen in the app
  if (a.mine && hasMap) watchFlyover(a); // a video the server is still making
  return () => map?.remove();
}

function bestsHtml(a) {
  const entries = Object.entries(a.bests || {});
  if (!entries.length) return '';
  return `<div class="card"><h3>${icon('medal')} Best efforts</h3><table>${entries.map(([d, s]) => `<tr><td><b>${distLabel(Number(d))}</b></td><td><b>${duration(s)}</b></td><td class="muted">${a.sport === 'ride' ? `${((Number(d) / s) * 3.6).toFixed(1)} km/h` : `${pace(Number(d), s)} /km`}</td></tr>`).join('')}</table></div>`;
}

function gymHtml(a) {
  const EFF = { easy: 'laugh', ok: 'smile', hard: 'frown', failed: 'circle-x' };
  return `<div class="card"><h3>${icon('dumbbell')} Exercises</h3>${a.gym.gym_name ? `<p class="small muted" style="margin:-4px 0 8px">${icon('map-pin')} <a href="#/gym/${a.gym.gym_id}" data-noi18n>${esc(a.gym.gym_name)}</a></p>` : ''}${a.gym.exercises.map((ex) => `
    <div class="pr-row"><div class="grow"><b>${esc(ex.name)}</b><div class="small muted">${ex.sets.map((s) => `<span style="${s.done ? '' : 'text-decoration:line-through'}">${s.reps}×${num(s.weight_kg)}</span>`).join(' · ')}</div></div>
    ${ex.effort ? `<span class="pill" title="${esc(ex.effort)}">${icon(EFF[ex.effort] || 'meh')} ${esc(ex.effort)}</span>` : ''}</div>`).join('')}</div>`;
}

function splitsHtml(a) {
  const unit = a.sport === 'ride' ? 5 : 1;
  const times = a.splits.filter((s) => !s.partial).map((s) => s.time_s);
  const fastest = Math.min(...times), slowest = Math.max(...times);
  return `<div class="card"><h3>${icon('list-checks')} Splits</h3><table><tr><th>${unit === 1 ? 'Km' : '5 km'}</th><th>${a.sport === 'ride' ? 'Speed' : 'Pace'}</th><th style="width:40%"></th><th>Elev</th></tr>
    ${a.splits.map((s) => {
      const p = a.sport === 'ride' ? `${dec((s.dist_m / s.time_s) * 3.6, 1)} km/h` : pace(s.dist_m, s.time_s);
      const norm = s.partial ? (s.time_s * unit * 1000) / s.dist_m : s.time_s;
      const w = slowest === fastest ? 100 : 40 + 60 * ((slowest - norm) / (slowest - fastest));
      return `<tr><td>${s.partial ? dec(s.dist_m / 1000, 2) : s.n * unit}</td><td><b>${p}</b></td><td><div class="bar" style="width:${Math.max(5, Math.min(100, w))}%;${s.time_s === fastest ? 'background:var(--teal)' : ''}"></div></td><td class="muted">${s.elev_m != null ? (s.elev_m > 0 ? '+' : '') + s.elev_m : ''}</td></tr>`;
    }).join('')}</table></div>`;
}

function elevationSvg(track) {
  const pts = track.filter((p) => p[2] != null);
  const R = 6371008.8, rad = (d) => (d * Math.PI) / 180;
  let d = 0; const xs = [0];
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; const s = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2; d += 2 * R * Math.asin(Math.sqrt(s)); xs.push(d); }
  const eles = pts.map((p) => p[2]);
  const lo = Math.min(...eles), hi = Math.max(...eles), span = Math.max(10, hi - lo);
  const W = 600, H = 110;
  const path = pts.map((p, i) => `${((xs[i] / (d || 1)) * W).toFixed(1)},${(H - 8 - ((p[2] - lo) / span) * (H - 20)).toFixed(1)}`);
  return `<svg class="elev" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <polygon points="0,${H} ${path.join(' ')} ${W},${H}" fill="rgba(247,103,7,.25)"/>
    <polyline points="${path.join(' ')}" fill="none" stroke="#f76707" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <div class="row between small muted"><span>Lowest ${Math.round(lo)} m</span><span>Highest ${Math.round(hi)} m</span></div>`;
}

/** Tiles: photos and videos as clean thumbnails (the flyover first and big); a tap opens them full screen. */
const mediaHtml = (a) => {
  const list = flyoverFirst(a.media);
  return list.map((m, i) => {
    const vid = m.mime.startsWith('video');
    const size = list.length === 1 ? 'only' : i === 0 && vid && list.length > 2 ? 'big' : '';
    return `<div class="m ${size}"><a href="${mediaUrl(m.id)}" data-view="media" data-mime="${esc(m.mime)}">${vid
      ? `<video src="${mediaUrl(m.id)}#t=0.5" poster="${NO_POSTER}" muted playsinline preload="metadata"></video><span class="m-play">${icon('play')}</span>`
      : `<img src="${mediaUrl(m.id)}" loading="lazy" alt="">`}</a>
      ${m.kind === 'flyover' ? `<span class="tag">${icon('clapperboard')} 3D</span>` : ''}${a.mine ? `<button class="m-del" data-del-media="${m.id}" title="Delete">${icon('x')}</button>` : ''}</div>`;
  }).join('');
};

const commentsHtml = (list) => list.map((c) => `<div class="comment">${avatar({ id: c.user_id, display_name: c.display_name, avatar_color: c.avatar_color, avatar_v: c.avatar_v }, 32)}
  <div class="bubble"><b class="small">${esc(c.display_name)}</b> <span class="muted small">${when(sqlDate(c.created_at))}</span>
  ${c.user_id !== state.me?.id ? '' : `<button class="icon-btn" style="position:absolute;top:2px;right:2px;padding:4px" data-del-comment="${c.id}" title="Delete">${icon('x')}</button>`}<div data-noi18n>${esc(c.text)}</div></div>${likeBtn(c)}</div>`).join('');

function editModal(a) {
  modal(`<h2>${icon('pencil')} Edit</h2><form id="ef">
    <label>${icon('pencil')} Title</label><input name="title" value="${esc(a.title)}" required>
    <label>${icon('smile')} How did it feel?</label>${feelPicker(a.feeling, 'efeel')}
    <label>${icon('message-circle')} Notes</label><textarea name="description">${esc(a.description || '')}</textarea>
    ${a.sport === 'gym' ? '' : `<label>${icon('activity')} Sport</label><div class="chips" id="esport">${Object.entries(SPORTS).filter(([k, s]) => k !== 'gym' && (!a.track?.length || s.gps)).map(([k, s]) => `<span class="chip ${k === a.sport ? 'on' : ''}" data-v="${k}">${sportIcon(k)} ${s.label}</span>`).join('')}</div>`}
    <label class="switch-row private-row"><span>${icon('lock')} Only me</span><input type="checkbox" class="switch" name="private" ${a.visibility === 'private' ? 'checked' : ''}></label>
    <div class="row end" style="margin-top:12px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${icon('check')} Save</button></div></form>`, {
    onMount: (m, close) => {
      bindFeel(m.querySelector('#efeel'));
      m.querySelector('#esport')?.addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) $$('#esport .chip', m).forEach((x) => x.classList.toggle('on', x === c)); });
      m.querySelector('#ef').onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        await patch(`/activities/${a.id}`, { title: f.get('title'), description: f.get('description'), sport: $('#esport .chip.on', m)?.dataset.v, visibility: f.get('private') ? 'private' : 'everyone', feeling: Number(m.querySelector('#efeel').dataset.v) || undefined });
        close();
        location.reload();
      };
    },
  });
}

// ---- share card ----------------------------------------------------------------
function shareModal(a) {
  const fname = `${(a.title || 'activity').replace(/[^\w-]+/g, '_')}.png`;
  let blob = null;
  modal(`<h2>${icon('share-2')} Share</h2>
    <div class="share-prev" id="sharePrev"><div class="sk" style="width:100%;height:100%"></div></div>
    <div class="row nowrap" style="gap:8px;margin-top:14px">
      <button class="btn primary big grow" id="shareGo" disabled>${icon('send')} Share</button>
      ${isNative() ? '' : `<button class="btn big" id="shareSave" disabled title="Save image">${icon('download')}</button>`}</div>`, {
    onMount: async (m, close) => {
      try {
        blob = await shareCard(a);
        const url = URL.createObjectURL(blob);
        $('#sharePrev', m).innerHTML = `<img src="${url}" alt="">`;
        $('#shareGo', m).disabled = false; if ($('#shareSave', m)) $('#shareSave', m).disabled = false;
      } catch (e) { $('#sharePrev', m).innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
      $('#shareGo', m).onclick = async () => {
        try { const r = await shareFile(blob, fname, { text: shareText(a), title: a.title }); if (r === 'downloaded') toast('Image saved', 'ok'); else if (r === 'shared') close(); }
        catch (e) { toast(e.message, 'error'); }
      };
      $('#shareSave', m)?.addEventListener('click', () => { const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = fname; l.click(); });
    },
  });
}

// ---- 3D flyover: plays straight away on the phone; the video itself is made by the server ----
async function openFlyover(a, onQueued) {
  const st = a.mine ? await get(`/activities/${a.id}/flyover`).catch(() => null) : null;
  const server = !!st?.available;
  const record = a.mine && !server && 'MediaRecorder' in window; // old servers: record on the phone as before
  const el = document.createElement('div');
  el.className = 'fly';
  el.innerHTML = `<div class="fly-map" id="flymap"></div>
    <button class="fab fly-close" id="flyClose" title="Close">${icon('x')}</button>
    <div class="fly-status ${record ? 'recording' : ''}" id="flyStatus">${record ? 'REC' : `<span class="spinner sm"></span>`}</div>
    <div class="fly-bar hidden" id="flyBar"></div>`;
  document.body.append(el);
  const fo = flyover($('#flymap', el), a);
  const status = $('#flyStatus', el), bar = $('#flyBar', el);
  let closed = false;
  const close = () => { closed = true; fo.destroy(); el.remove(); };
  $('#flyClose', el).onclick = close;
  const again = `<button class="btn big" id="flyAgain" title="Replay">${icon('rotate-ccw')}</button>`;
  const show = (html) => { bar.innerHTML = html + again; bar.classList.remove('hidden'); $('#flyAgain', el).onclick = () => { close(); openFlyover(a, onQueued); }; };
  const shareBlob = async (blob) => {
    const file = `${(a.title || 'flyover').replace(/[^\w-]+/g, '_')}-flyover.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`;
    try { const r = await shareFile(blob, file, { text: shareText(a), title: a.title }); if (r === 'downloaded') toast('Video saved', 'ok'); }
    catch (e) { toast(e.message, 'error'); }
  };

  let blob = null;
  try { blob = await fo.play(record); } catch (e) { if (!closed) toast(e.message, 'error'); }
  if (closed) return;
  status.classList.add('hidden');

  if (server) {
    const now = await get(`/activities/${a.id}/flyover`).catch(() => st);
    if (now.status === 'done' && now.media_id) {
      show(`<button class="btn primary big" id="flyShare">${icon('send')} Share video</button>`);
      $('#flyShare', el).onclick = async () => {
        const b = $('#flyShare', el); b.disabled = true;
        try { const r = await fetch(mediaUrl(now.media_id)); await shareBlob(await r.blob()); } catch (e) { toast(e.message, 'error'); }
        b.disabled = false;
      };
    } else if (now.status === 'queued' || now.status === 'running') {
      show(`<span class="fly-note">${icon('clapperboard')} The video is being made on the server</span>`);
    } else {
      show(`<button class="btn primary big" id="flyMake">${icon('clapperboard')} Make video</button>`);
      $('#flyMake', el).onclick = async () => {
        try {
          await post(`/activities/${a.id}/flyover`);
          toast('The server is making the video. It shows up with the activity when it is ready.', 'ok');
          close(); onQueued?.();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
    return;
  }
  if (!blob) { show(''); return; }
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  show(`<button class="btn primary big" id="flyShare">${icon('send')} Share</button>
    <button class="btn teal big" id="flyPost">${icon('upload')} Post</button>`);
  $('#flyShare', el).onclick = () => shareBlob(blob);
  $('#flyPost', el).onclick = async () => {
    const b = $('#flyPost', el); b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
    const fd = new FormData();
    fd.append('kind', 'flyover');
    fd.append('files', new File([blob], `flyover.${ext}`, { type: blob.type }));
    try { await api('POST', `/activities/${a.id}/media`, fd); toast('Flyover posted', 'ok'); close(); location.reload(); }
    catch (e) { toast(e.message, 'error'); b.disabled = false; b.innerHTML = `${icon('upload')} Post`; }
  };
}

/** While the server makes the flyover video: a tile with its progress; the video replaces it when done. */
function watchFlyover(a) {
  let timer = null;
  const tick = async () => {
    const grid = $('#media');
    if (!grid?.isConnected) return;
    const st = await get(`/activities/${a.id}/flyover`).catch(() => null);
    if (!st) return;
    grid.querySelector('.m.pending')?.remove();
    if (st.status === 'queued' || st.status === 'running') {
      const pct = st.status === 'running' ? ` · ${Math.round(st.progress * 100)} %` : '';
      grid.insertAdjacentHTML('afterbegin', `<div class="m pending"><span class="spinner"></span><small>3D video${pct}</small></div>`);
      timer = setTimeout(tick, 4000);
    } else if (st.status === 'done' && !a.media.some((m) => m.id === st.media_id)) {
      a.media = (await get(`/activities/${a.id}`)).media;
      grid.innerHTML = mediaHtml(a);
      toast('The 3D video is ready', 'ok');
    } else if (st.status === 'error') toast(`3D video: ${st.error}`, 'error');
  };
  tick();
  return () => clearTimeout(timer);
}

