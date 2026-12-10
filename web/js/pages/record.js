import { get, saveActivity, api, tz } from '../api.js';
import { Recorder } from '../gps.js';
import { liveMap } from '../map.js';
import { $, $$, esc, mmss, SPORTS, sportIcon, sportLabel, duration, km, pace, toast, celebrate, confirmBox, loading, uuid, modal } from '../ui.js';
import { sessionSummary } from './home.js';
import { gymLogger } from './gymlog.js';

export async function render(view, { mode, params }) {
  if (mode === 'session') {
    view.innerHTML = loading();
    const s = await get(`/coach/sessions/${params[0]}`);
    if (s.sport === 'gym') return gymLogger(view, { session: s });
    return SPORTS[s.sport]?.gps ? gpsRecorder(view, s.sport, s) : timerRecorder(view, s.sport, s);
  }
  if (mode === 'sport') {
    const sport = SPORTS[params[0]] ? params[0] : 'run';
    if (sport === 'gym') return gymLogger(view, {});
    return SPORTS[sport].gps ? gpsRecorder(view, sport) : timerRecorder(view, sport);
  }
  return picker(view);
}

// ---------------------------------------------------------------------------
function picker(view) {
  const saved = Recorder.saved();
  const gymSaved = localStorage.getItem('gymlog');
  view.innerHTML = `
    <h1>Record</h1>
    ${saved ? `<div class="card today-card"><b>⏺ Unfinished ${sportLabel(saved.sport).toLowerCase()}</b><p class="small muted">${km(saved.distance)} km recorded. Continue where you left off?</p>
      <div class="row"><a class="btn primary" href="#/record/${saved.sport}">Continue</a><button class="btn ghost" id="discard">Discard</button></div></div>` : ''}
    ${gymSaved ? `<div class="card today-card"><b>🏋️ Unfinished gym session</b><div class="row" style="margin-top:8px"><a class="btn primary" href="#/record/gym">Continue</a></div></div>` : ''}
    <div class="sport-pick">${Object.entries(SPORTS).map(([k, s]) => `<button data-s="${k}"><span>${s.icon}</span>${s.label}</button>`).join('')}</div>
    <div class="card" style="margin-top:16px"><h3>Add without recording</h3>
      <div class="row"><button class="btn" id="manual">✍️ Manual entry</button><label class="btn" style="margin:0;color:var(--text)">📂 Import GPX<input type="file" id="gpx" accept=".gpx,application/gpx+xml" hidden></label></div>
      <p class="small muted" style="margin-top:8px">Recorded on a watch? Export the activity as GPX (Garmin, Coros, Polar, Suunto all can) and import it here.</p></div>`;

  $$('.sport-pick button', view).forEach((b) => (b.onclick = () => (location.hash = `#/record/${b.dataset.s}`)));
  $('#discard', view)?.addEventListener('click', async () => { if (await confirmBox('Discard the unfinished recording?', 'Discard')) { Recorder.clear(); picker(view); } });
  $('#manual', view).onclick = () => manualEntry();
  $('#gpx', view).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const parsed = parseGpx(await f.text());
      saveScreen(view, { sport: parsed.sport, start_time: parsed.start, elapsed_s: parsed.elapsed, track: parsed.track, title: parsed.name });
    } catch (err) { toast(err.message, 'error'); }
  };
}

export function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const pts = [...doc.getElementsByTagName('trkpt'), ...doc.getElementsByTagName('rtept')];
  if (pts.length < 2) throw new Error('No track points found in this GPX file');
  const raw = pts.map((p) => ({
    lat: +p.getAttribute('lat'), lon: +p.getAttribute('lon'),
    ele: p.getElementsByTagName('ele')[0] ? +p.getElementsByTagName('ele')[0].textContent : null,
    time: p.getElementsByTagName('time')[0] ? Date.parse(p.getElementsByTagName('time')[0].textContent) : null,
  }));
  const t0 = raw[0].time || Date.now();
  const track = raw.map((p, i) => [p.lat, p.lon, p.ele, p.time ? (p.time - t0) / 1000 : i, 0]);
  const type = (doc.getElementsByTagName('type')[0]?.textContent || '').toLowerCase();
  const sport = /bik|cycl|rid/.test(type) ? 'ride' : /walk/.test(type) ? 'walk' : /hik/.test(type) ? 'hike' : /swim/.test(type) ? 'swim' : 'run';
  return { track, sport, start: new Date(t0).toISOString(), elapsed: track.at(-1)[3], name: doc.getElementsByTagName('name')[0]?.textContent || '' };
}

function manualEntry() {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  modal(`<h2>Manual activity</h2><form id="mf">
      <label>Sport</label><select name="sport">${Object.entries(SPORTS).map(([k, s]) => `<option value="${k}">${s.icon} ${s.label}</option>`).join('')}</select>
      <label>Title</label><input name="title" placeholder="Optional">
      <label>Start</label><input name="start" type="datetime-local" value="${now}" required>
      <div class="grid2"><div><label>Duration (min)</label><input name="minutes" type="number" min="1" step="any" required></div>
      <div><label>Distance (km)</label><input name="km" type="number" min="0" step="any"></div></div>
      <label>Notes</label><textarea name="description"></textarea>
      <div class="row end" style="margin-top:12px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, {
    onMount: (m, close) => {
      m.querySelector('#mf').onsubmit = async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        const secs = Math.round(Number(f.minutes) * 60);
        const res = await saveActivity({ sport: f.sport, title: f.title || undefined, description: f.description, start_time: new Date(f.start).toISOString(), tz_offset_min: tz(), elapsed_s: secs, moving_s: secs, distance_m: Number(f.km || 0) * 1000, client_uuid: uuid() });
        close();
        if (res.queued) { toast('Saved offline, will upload when you are back online'); return; }
        celebrate(res.newTrophies);
        location.hash = `#/activity/${res.activity.id}`;
      };
    },
  });
}

// ---------------------------------------------------------------------------
function gpsRecorder(view, sport, session = null) {
  const rec = new Recorder(sport, (u) => update(u));
  if (session) rec.planSessionId = session.id;
  const resumed = !!rec.startedAt;

  view.innerHTML = `
  <div class="rec">
    <div class="rec-map" id="rmap"><div class="rec-gps" id="gps">📡 Searching GPS…</div></div>
    <div class="rec-panel">
      ${session ? `<details class="plan-hint"><summary>${sportIcon(sport)} ${esc(session.title)}</summary>${sessionSummary(session)}</details>` : ''}
      <div class="rec-time" id="time">0:00</div>
      <div class="rec-stats">
        <div><b id="dist">0.00</b><small>km</small></div>
        <div><b id="pace">–</b><small>${sport === 'ride' ? 'km/h' : 'current /km'}</small></div>
        <div><b id="avg">–</b><small>${sport === 'ride' ? 'avg km/h' : 'avg /km'}</small></div>
      </div>
      <div class="rec-btns" id="btns"></div>
      <p class="small muted" style="text-align:center;margin-top:10px" id="tip">${window.Capacitor?.isNativePlatform?.() ? 'Tracking keeps running with the screen off.' : 'Keep this screen open while recording (the screen will stay on).'}</p>
    </div>
  </div>`;

  let live = null;
  const initMap = () => { if (window.maplibregl && !live) { live = liveMap($('#rmap')); live.update(rec.track, rec.lastFix); } };
  initMap();
  const mapTimer = setInterval(initMap, 300);

  // Show position before the user presses start
  rec.watch().then(() => rec.keepAwake());

  function buttons() {
    const b = $('#btns');
    if (!rec.startedAt) b.innerHTML = `<a class="btn ghost" href="#/record">Back</a><button class="round start" id="go">START</button><span style="width:62px"></span>`;
    else if (rec.paused) b.innerHTML = `<button class="round resume" id="resume">▶</button><button class="round stop" id="finish">■</button>`;
    else b.innerHTML = `<button class="round pause" id="pause">❚❚</button>`;
    $('#go')?.addEventListener('click', () => { rec.start(); buttons(); });
    $('#pause')?.addEventListener('click', () => { rec.pause(); buttons(); });
    $('#resume')?.addEventListener('click', () => { rec.resume(); buttons(); });
    $('#finish')?.addEventListener('click', finish);
  }
  buttons();
  if (resumed) toast('Recording resumed');

  function update(u = {}) {
    if (u.error) $('#gps').textContent = '⚠️ ' + u.error;
    else if (rec.accuracy != null) $('#gps').textContent = rec.accuracy > 35 ? `📡 Weak GPS (±${Math.round(rec.accuracy)} m)` : `📡 GPS ±${Math.round(rec.accuracy)} m`;
    if (live && (u.point || rec.lastFix)) live.update(rec.track, rec.lastFix);
  }

  const tick = setInterval(() => {
    $('#time').textContent = duration(rec.moving);
    $('#dist').textContent = km(rec.distance);
    const cp = rec.currentPace();
    if (sport === 'ride') {
      $('#pace').textContent = cp ? (3600 / cp).toFixed(1) : '–';
      $('#avg').textContent = rec.moving > 0 && rec.distance > 0 ? ((rec.distance / rec.moving) * 3.6).toFixed(1) : '–';
    } else {
      $('#pace').textContent = cp && cp < 3600 ? mmss(cp) : '–';
      $('#avg').textContent = pace(rec.distance, rec.moving);
    }
  }, 500);

  async function finish() {
    await rec.stop();
    clearInterval(tick);
    saveScreen(view, {
      sport, start_time: new Date(rec.startedAt).toISOString(), elapsed_s: Math.round(rec.elapsed), moving_s: Math.round(rec.moving),
      track: rec.track, plan_session_id: rec.planSessionId, title: session?.title,
    }, () => Recorder.clear(), () => gpsRecorder(view, sport, session));
  }

  return () => {
    clearInterval(tick); clearInterval(mapTimer);
    if (!rec.startedAt) rec.stop();          // only previewing: stop GPS
    else rec.stop();                         // recording keeps its saved state and can be continued from Record
    live?.map.remove();
  };
}

// Swim / other: a simple stopwatch with optional manual distance.
function timerRecorder(view, sport, session = null) {
  let start = null, pausedTotal = 0, pausedAt = null;
  view.innerHTML = `
    <h1>${sportIcon(sport)} ${sportLabel(sport)}</h1>
    ${session ? `<div class="card">${sessionSummary(session)}</div>` : ''}
    <div class="card"><div class="rec-time" id="time">0:00</div><div class="rec-btns" id="btns" style="margin-top:16px"></div></div>`;
  const moving = () => (start ? (Date.now() - start - pausedTotal - (pausedAt ? Date.now() - pausedAt : 0)) / 1000 : 0);
  const tick = setInterval(() => ($('#time').textContent = duration(moving())), 500);
  function buttons() {
    const b = $('#btns');
    if (!start) b.innerHTML = `<button class="round start" id="go">START</button>`;
    else if (pausedAt) b.innerHTML = `<button class="round resume" id="resume">▶</button><button class="round stop" id="finish">■</button>`;
    else b.innerHTML = `<button class="round pause" id="pause">❚❚</button>`;
    $('#go')?.addEventListener('click', () => { start = Date.now(); buttons(); });
    $('#pause')?.addEventListener('click', () => { pausedAt = Date.now(); buttons(); });
    $('#resume')?.addEventListener('click', () => { pausedTotal += Date.now() - pausedAt; pausedAt = null; buttons(); });
    $('#finish')?.addEventListener('click', () => {
      clearInterval(tick);
      saveScreen(view, { sport, start_time: new Date(start).toISOString(), elapsed_s: Math.round((Date.now() - start) / 1000), moving_s: Math.round(moving()), plan_session_id: session?.id, title: session?.title, askDistance: true });
    });
  }
  buttons();
  return () => clearInterval(tick);
}

// ---------------------------------------------------------------------------
/** Shared "save activity" screen for GPS, timer, GPX and gym recordings. */
export function saveScreen(view, data, onSaved = () => {}, onResume = null) {
  view.className = '';
  const uid = uuid();
  const feelings = ['😫', '😕', '🙂', '😀', '🤩'];
  view.innerHTML = `
    <h1>Save ${sportLabel(data.sport).toLowerCase()}</h1>
    <form class="card" id="sf">
      <label>Title</label><input name="title" placeholder="${esc(data.title || 'Give it a name')}" value="${esc(data.title || '')}">
      <label>How did it feel?</label>
      <div class="chips" id="feel">${feelings.map((f, i) => `<span class="chip" data-v="${i + 1}" style="font-size:1.4rem">${f}</span>`).join('')}</div>
      <label>Description</label><textarea name="description" placeholder="How did it go?"></textarea>
      ${data.askDistance ? `<label>Distance (km, optional)</label><input name="km" type="number" step="any" min="0">` : ''}
      ${data.track ? '' : `<label>Sport</label><select name="sport">${Object.entries(SPORTS).map(([k, s]) => `<option value="${k}" ${k === data.sport ? 'selected' : ''}>${s.icon} ${s.label}</option>`).join('')}</select>`}
      <label>Photos / videos</label><input type="file" name="files" accept="image/*,video/*" multiple>
      <label class="check"><input type="checkbox" name="private"> 🔒 Only visible to me</label>
      <div class="row between" style="margin-top:14px">
        <div class="row">${onResume ? `<button type="button" class="btn ghost" id="resume">Resume</button>` : ''}<button type="button" class="btn ghost" id="discard">Discard</button></div>
        <button class="btn primary" id="save">Save</button>
      </div>
      <p class="small muted" id="status"></p>
    </form>`;
  let feeling = null;
  $$('#feel .chip').forEach((c) => (c.onclick = () => { feeling = Number(c.dataset.v); $$('#feel .chip').forEach((x) => x.classList.toggle('on', x === c)); }));
  $('#resume')?.addEventListener('click', onResume);
  $('#discard').onclick = async () => {
    if (!(await confirmBox('Discard this activity? It will be lost.', 'Discard'))) return;
    onSaved(); location.hash = '#/';
  };
  $('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    $('#save').disabled = true;
    $('#status').textContent = 'Saving…';
    const body = {
      sport: f.get('sport') || data.sport, title: f.get('title') || undefined, description: f.get('description') || undefined,
      start_time: data.start_time, tz_offset_min: tz(), elapsed_s: data.elapsed_s, moving_s: data.moving_s,
      distance_m: f.get('km') ? Number(f.get('km')) * 1000 : data.distance_m, track: data.track, gym: data.gym, feeling,
      visibility: f.get('private') ? 'private' : 'everyone', plan_session_id: data.plan_session_id || undefined, client_uuid: uid,
    };
    try {
      const res = await saveActivity(body);
      onSaved();
      if (res.queued) { toast('No connection: saved on this device, it uploads automatically when you are online.'); location.hash = '#/'; return; }
      const files = f.getAll('files').filter((x) => x.size);
      if (files.length) {
        $('#status').textContent = `Uploading ${files.length} file(s)…`;
        const fd = new FormData();
        files.forEach((x) => fd.append('files', x));
        await api('POST', `/activities/${res.activity.id}/media`, fd).catch((err) => toast('Upload failed: ' + err.message, 'error'));
      }
      celebrate(res.newTrophies);
      location.hash = `#/activity/${res.activity.id}`;
    } catch (err) {
      $('#save').disabled = false;
      $('#status').textContent = '⚠️ ' + err.message;
    }
  };
}
