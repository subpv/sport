import { get, post, patch, del, api, mediaUrl, isNative } from '../api.js';
import { routeMap, flyover } from '../map.js';
import { state } from '../state.js';
import { $, $$, esc, avatar, when, km, duration, durationWords, paceLabel, pace, sportIcon, distLabel, toast, confirmBox, modal, SPORTS } from '../ui.js';

export async function render(view, { params }) {
  const a = await get(`/activities/${params[0]}`);
  const t = a.moving_s || a.elapsed_s;
  const hasMap = a.track?.length > 1;
  let map = null;

  const metrics = a.sport === 'gym'
    ? [[durationWords(t), 'Time'], [a.gym?.exercises?.length || 0, 'Exercises'], [`${Math.round(a.volume_kg).toLocaleString()} kg`, 'Volume']]
    : [[`${km(a.distance_m)} km`, 'Distance'], [duration(t), 'Moving time'], [paceLabel(a.sport, a.distance_m, t), a.sport === 'ride' ? 'Avg speed' : 'Avg pace'],
       [`${Math.round(a.elev_gain_m)} m`, 'Elevation'], [duration(a.elapsed_s), 'Elapsed'], [a.feeling ? ['😫', '😕', '🙂', '😀', '🤩'][a.feeling - 1] : '–', 'Feeling']];

  view.innerHTML = `
    <div class="row" style="margin-bottom:10px"><button class="icon-btn" onclick="history.back()">← Back</button></div>
    <div class="row" style="margin-bottom:10px">${avatar(a.user, 44)}<div class="grow"><b>${esc(a.user.display_name)}</b><div class="muted small">${sportIcon(a.sport)} ${when(a.start_time)}${a.visibility === 'private' ? ' · 🔒 Only you' : ''}</div></div>
      ${a.mine ? `<button class="icon-btn" id="edit" title="Edit">✏️</button><button class="icon-btn" id="del" title="Delete">🗑️</button>` : ''}</div>
    <h1>${esc(a.title)}</h1>
    ${a.description ? `<p>${esc(a.description).replace(/\n/g, '<br>')}</p>` : ''}
    ${hasMap ? `<div class="detail-map" id="map"></div>
      <div class="row" style="margin:-4px 0 14px"><button class="btn primary" id="fly">🎬 3D flyover</button><button class="btn ghost" id="terrain">⛰️ 3D terrain</button></div>` : ''}
    <div class="card"><div class="big-metrics">${metrics.map(([v, l]) => `<div><b>${v}</b><small>${l}</small></div>`).join('')}</div></div>
    ${bestsHtml(a)}
    ${a.gym ? gymHtml(a) : ''}
    ${a.splits?.length ? splitsHtml(a) : ''}
    ${hasMap && a.track.some((p) => p[2] != null) ? `<div class="card"><h3>Elevation</h3>${elevationSvg(a.track)}</div>` : ''}
    <div class="card" id="mediaCard"><h2>Photos & videos ${a.mine ? `<label class="btn sm" style="margin:0;color:var(--text)">+ Add<input type="file" id="up" accept="image/*,video/*" multiple hidden></label>` : ''}</h2>
      <div class="media-grid" id="media">${mediaHtml(a)}</div>${a.media.length ? '' : `<p class="muted small" id="noMedia">${a.mine ? 'Add photos or a video of your session, or record a 3D flyover.' : 'No media.'}</p>`}</div>
    <div class="card" id="comments">
      <div class="row between"><button class="btn ${a.kudoed ? 'primary' : 'ghost'}" id="kudo" ${a.mine ? 'disabled' : ''}>👏 ${a.kudos} kudos</button>
        <span class="small muted">${a.kudos_by.map((u) => esc(u.display_name)).join(', ')}</span></div>
      <div id="clist">${commentsHtml(a.comments)}</div>
      <form class="row" id="cform" style="margin-top:8px"><input name="text" placeholder="Add a comment…" class="grow" style="flex:1" maxlength="1000"><button class="btn">Send</button></form>
    </div>`;

  if (hasMap) {
    const mk = (terrain) => { map?.remove(); map = routeMap($('#map'), a.track, { terrain }); if (terrain) map.once('load', () => map.easeTo({ pitch: 60, duration: 1200 })); };
    const waitLib = setInterval(() => { if (window.maplibregl) { clearInterval(waitLib); mk(false); } }, 100);
    let terrainOn = false;
    $('#terrain').onclick = () => { terrainOn = !terrainOn; mk(terrainOn); $('#terrain').classList.toggle('primary', terrainOn); };
    $('#fly').onclick = () => openFlyover(a);
  }

  $('#kudo').onclick = async () => {
    const r = await post(`/activities/${a.id}/kudos`);
    $('#kudo').className = `btn ${r.kudoed ? 'primary' : 'ghost'}`;
    $('#kudo').textContent = `👏 ${r.kudos} kudos`;
  };
  $('#cform').onsubmit = async (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text) return;
    $('#clist').innerHTML = commentsHtml(await post(`/activities/${a.id}/comments`, { text }));
    e.target.reset();
  };
  $('#clist').onclick = async (e) => {
    const b = e.target.closest('[data-del-comment]');
    if (!b) return;
    await del(`/comments/${b.dataset.delComment}`);
    b.closest('.comment').remove();
  };

  if (a.mine) {
    $('#del').onclick = async () => {
      if (!(await confirmBox('Delete this activity permanently?', 'Delete'))) return;
      await del(`/activities/${a.id}`);
      toast('Activity deleted');
      location.hash = '#/';
    };
    $('#edit').onclick = () => editModal(a);
    $('#up').onchange = async (e) => {
      const files = [...e.target.files];
      if (!files.length) return;
      toast(`Uploading ${files.length} file(s)…`);
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      try { a.media = await api('POST', `/activities/${a.id}/media`, fd); $('#media').innerHTML = mediaHtml(a); $('#noMedia')?.remove(); toast('Uploaded ✅'); } catch (err) { toast(err.message, 'error'); }
    };
    $('#media').onclick = async (e) => {
      const b = e.target.closest('[data-del-media]');
      if (!b || !(await confirmBox('Delete this file?', 'Delete'))) return;
      await del(`/media/${b.dataset.delMedia}`);
      b.closest('.m').remove();
    };
  }

  return () => map?.remove();
}

function bestsHtml(a) {
  const entries = Object.entries(a.bests || {});
  if (!entries.length) return '';
  return `<div class="card"><h3>Best efforts</h3><table>${entries.map(([d, s]) => `<tr><td>${distLabel(Number(d))}</td><td><b>${duration(s)}</b></td><td class="muted">${a.sport === 'ride' ? `${((Number(d) / s) * 3.6).toFixed(1)} km/h` : `${pace(Number(d), s)} /km`}</td></tr>`).join('')}</table></div>`;
}

function gymHtml(a) {
  return `<div class="card"><h3>Exercises</h3>${a.gym.exercises.map((ex) => `
    <div style="margin:10px 0"><div class="row between"><b>${esc(ex.name)}</b>${ex.effort ? `<span class="pill">${esc(ex.effort)}</span>` : ''}</div>
    <div class="small muted">${ex.sets.map((s) => `<span style="${s.done ? '' : 'text-decoration:line-through'}">${s.reps} × ${s.weight_kg} kg</span>`).join(' · ')}</div></div>`).join('')}</div>`;
}

function splitsHtml(a) {
  const unit = a.sport === 'ride' ? 5 : 1;
  const times = a.splits.filter((s) => !s.partial).map((s) => s.time_s);
  const fastest = Math.min(...times), slowest = Math.max(...times);
  return `<div class="card"><h3>Splits</h3><table><tr><th>${unit === 1 ? 'Km' : '5 km'}</th><th>${a.sport === 'ride' ? 'Speed' : 'Pace'}</th><th style="width:40%"></th><th>Elev</th></tr>
    ${a.splits.map((s) => {
      const p = a.sport === 'ride' ? `${((s.dist_m / s.time_s) * 3.6).toFixed(1)} km/h` : pace(s.dist_m, s.time_s);
      const norm = s.partial ? (s.time_s * unit * 1000) / s.dist_m : s.time_s;
      const w = slowest === fastest ? 100 : 40 + 60 * ((slowest - norm) / (slowest - fastest));
      return `<tr><td>${s.partial ? (s.dist_m / 1000).toFixed(2) : s.n * unit}</td><td><b>${p}</b></td><td><div class="bar" style="width:${Math.max(5, Math.min(100, w))}%;${s.time_s === fastest ? 'background:var(--accent2)' : ''}"></div></td><td class="muted">${s.elev_m != null ? (s.elev_m > 0 ? '+' : '') + s.elev_m : ''}</td></tr>`;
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
    <polygon points="0,${H} ${path.join(' ')} ${W},${H}" fill="rgba(255,90,31,.25)"/>
    <polyline points="${path.join(' ')}" fill="none" stroke="#ff5a1f" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <div class="row between small muted"><span>min ${Math.round(lo)} m</span><span>max ${Math.round(hi)} m</span></div>`;
}

const mediaHtml = (a) => a.media.map((m) => `<div class="m">${m.mime.startsWith('video')
  ? `<video src="${mediaUrl(m.id)}" controls playsinline preload="metadata"></video>` : `<a href="${mediaUrl(m.id)}" target="_blank"><img src="${mediaUrl(m.id)}" loading="lazy" alt=""></a>`}
  ${m.kind === 'flyover' ? '<span class="tag">🎬 3D flyover</span>' : ''}${a.mine ? `<button class="icon-btn" data-del-media="${m.id}">✕</button>` : ''}</div>`).join('');

const commentsHtml = (list) => list.map((c) => `<div class="comment">${avatar({ display_name: c.display_name, avatar_color: c.avatar_color }, 32)}
  <div class="bubble"><b class="small">${esc(c.display_name)}</b> <span class="muted small">${when(c.created_at.replace(' ', 'T') + 'Z')}</span>
  ${c.user_id !== state.me?.id ? '' : `<button class="icon-btn small" style="float:right" data-del-comment="${c.id}" title="Delete">✕</button>`}<div>${esc(c.text)}</div></div></div>`).join('');

function editModal(a) {
  modal(`<h2>Edit activity</h2><form id="ef">
    <label>Title</label><input name="title" value="${esc(a.title)}">
    <label>Description</label><textarea name="description">${esc(a.description || '')}</textarea>
    <label>Sport</label><select name="sport">${Object.entries(SPORTS).map(([k, s]) => `<option value="${k}" ${k === a.sport ? 'selected' : ''}>${s.icon} ${s.label}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" name="private" ${a.visibility === 'private' ? 'checked' : ''}> 🔒 Only visible to me</label>
    <div class="row end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, {
    onMount: (m, close) => {
      m.querySelector('#ef').onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        await patch(`/activities/${a.id}`, { title: f.get('title'), description: f.get('description'), sport: f.get('sport'), visibility: f.get('private') ? 'private' : 'everyone' });
        close();
        location.reload();
      };
    },
  });
}

// ---- 3D flyover ----------------------------------------------------------------
function openFlyover(a) {
  const el = document.createElement('div');
  el.className = 'fly';
  el.innerHTML = `<div class="fly-map" id="flymap"></div>
    <button class="btn fly-close" id="flyClose">✕ Close</button>
    <div class="fly-status hidden" id="flyStatus"></div>
    <div class="fly-bar" id="flyBar">
      <button class="btn primary" id="flyPlay">▶ Play</button>
      ${a.mine ? `<button class="btn green" id="flyRec">⏺ Record video</button>` : ''}
    </div>`;
  document.body.append(el);
  const fo = flyover($('#flymap', el), a);
  const status = $('#flyStatus', el), bar = $('#flyBar', el);
  const close = () => { fo.destroy(); el.remove(); };
  $('#flyClose', el).onclick = close;

  const busy = (on, text = '', rec = false) => { bar.classList.toggle('hidden', on); status.classList.toggle('hidden', !on); status.classList.toggle('rec', rec); status.textContent = text; };

  $('#flyPlay', el).onclick = async () => { busy(true, 'Playing…'); await fo.play(false); busy(false); };
  $('#flyRec', el)?.addEventListener('click', async () => {
    busy(true, 'Recording', true);
    let blob;
    try { blob = await fo.play(true); } catch (e) { toast(e.message, 'error'); busy(false); return; }
    busy(false);
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const url = URL.createObjectURL(blob);
    bar.innerHTML = `<button class="btn green" id="flySave">⬆ Add to activity</button>${isNative() ? '' : `<a class="btn" href="${url}" download="${a.title.replace(/[^\w-]+/g, '_')}-flyover.${ext}">⬇ Download</a>`}<button class="btn ghost" id="flyAgain">↺ Again</button>`;
    $('#flyAgain', el).onclick = () => { URL.revokeObjectURL(url); close(); openFlyover(a); };
    $('#flySave', el).onclick = async () => {
      $('#flySave', el).disabled = true;
      $('#flySave', el).textContent = 'Uploading…';
      const fd = new FormData();
      fd.append('kind', 'flyover');
      fd.append('files', new File([blob], `flyover.${ext}`, { type: blob.type }));
      try {
        await api('POST', `/activities/${a.id}/media`, fd);
        toast('Flyover added to your activity 🎬 Everyone can watch it in the feed.');
        close();
        location.reload();
      } catch (e) { toast(e.message, 'error'); $('#flySave', el).disabled = false; $('#flySave', el).textContent = '⬆ Add to activity'; }
    };
  });
}
