import { get, del, saveActivity, api, tz } from '../api.js';
import { Recorder } from '../gps.js';
import { liveMap } from '../map.js';
import { $, $$, esc, mmss, icon, SPORTS, sportBadge, sportIcon, sportLabel, duration, km, pace, toast, confirmBox, loading, uuid, modal, FEELINGS } from '../ui.js';
import { sessionCard } from './home.js';
import { gymLogger } from './gymlog.js';
import { celebrateSave } from '../celebrate.js';
import { t, isGerman } from '../i18n.js';

let stopActive = null; // cleanup of the GPS recorder currently on screen

export async function render(view, { mode, params }) {
  const cleanup = () => { stopActive?.(); stopActive = null; };
  if (mode === 'session') {
    view.innerHTML = loading();
    const s = await get(`/coach/sessions/${params[0]}`);
    if (s.sport === 'gym') return gymLogger(view, { session: s });
    if (SPORTS[s.sport]?.gps) { gpsRecorder(view, s.sport, s); return cleanup; }
    return timerRecorder(view, s.sport, s);
  }
  if (mode === 'sport') {
    const sport = SPORTS[params[0]] ? params[0] : 'run';
    if (sport === 'gym') return gymLogger(view, {});
    if (SPORTS[sport].gps) { gpsRecorder(view, sport); return cleanup; }
    return timerRecorder(view, sport);
  }
  return picker(view);
}

const sportChips = (name, selected, gpsOnly = false) => `<div class="chips" data-pick="${name}">${Object.entries(SPORTS).filter(([, s]) => !gpsOnly || s.gps).map(([k, s]) => `<span class="chip ${k === selected ? 'on' : ''}" data-v="${k}">${sportIcon(k)} ${s.label}</span>`).join('')}</div>`;
function bindChips(root) {
  $$('[data-pick]', root).forEach((g) => g.addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    $$('.chip', g).forEach((x) => x.classList.toggle('on', x === c));
  }));
}
const chipValue = (root, name) => $(`[data-pick="${name}"] .chip.on`, root)?.dataset.v;

// ---------------------------------------------------------------------------
function picker(view) {
  const saved = Recorder.saved();
  const gymSaved = localStorage.getItem('gymlog');
  view.innerHTML = `
    <h1>Record</h1>
    ${saved ? `<div class="card row nowrap">${sportBadge(saved.sport, 44)}<div class="grow"><b>Unfinished ${sportLabel(saved.sport).toLowerCase()}</b><div class="small muted">${km(saved.distance)} km</div></div>
      <button class="icon-btn" id="discard" title="Discard">${icon('trash-2')}</button><a class="btn primary" href="#/record/${saved.sport}">${icon('play')} Resume</a></div>` : ''}
    ${gymSaved ? `<div class="card row nowrap">${sportBadge('gym', 44)}<div class="grow"><b>Unfinished gym session</b></div><button class="icon-btn" id="gymDiscard" title="Discard">${icon('trash-2')}</button><a class="btn primary" href="#/record/gym">${icon('play')} Resume</a></div>` : ''}
    <div class="sport-pick">${Object.entries(SPORTS).map(([k, s]) => `<button data-s="${k}">${sportBadge(k, 52)}${s.label}</button>`).join('')}
      <button id="manual" class="alt"><span class="badge" style="--c:#8d96a7;width:52px;height:52px">${icon('pencil')}</span>Manual</button>
      <label class="alt" title="Import a GPX file from your watch"><span class="badge" style="--c:#8d96a7;width:52px;height:52px">${icon('file-up')}</span>GPX file<input type="file" id="gpx" accept=".gpx,application/gpx+xml,application/octet-stream" hidden></label>
    </div>`;

  $$('.sport-pick button[data-s]', view).forEach((b) => (b.onclick = () => (location.hash = `#/record/${b.dataset.s}`)));
  $('#gymDiscard', view)?.addEventListener('click', async () => {
    if (!(await confirmBox('Discard the unfinished gym session?', 'Discard'))) return;
    const id = JSON.parse(localStorage.getItem('gymlog') || '{}')?.sessionId;
    localStorage.removeItem('gymlog');
    if (id) await del(`/coach/sessions/${id}`).catch(() => {});
    picker(view);
  });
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
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This is not a valid GPX file');
  const pts = [...doc.getElementsByTagName('trkpt'), ...doc.getElementsByTagName('rtept')];
  if (pts.length < 2) throw new Error('No track points found in this GPX file');
  const raw = pts.map((p) => ({
    lat: +p.getAttribute('lat'), lon: +p.getAttribute('lon'),
    ele: p.getElementsByTagName('ele')[0] ? +p.getElementsByTagName('ele')[0].textContent : null,
    time: p.getElementsByTagName('time')[0] ? Date.parse(p.getElementsByTagName('time')[0].textContent) : null,
  })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const t0 = raw.find((p) => p.time)?.time || Date.now();
  const track = raw.map((p, i) => [p.lat, p.lon, p.ele, p.time ? (p.time - t0) / 1000 : i, 0]);
  const type = (doc.getElementsByTagName('type')[0]?.textContent || '').toLowerCase();
  const sport = /bik|cycl|rid/.test(type) ? 'ride' : /walk/.test(type) ? 'walk' : /hik/.test(type) ? 'hike' : /swim/.test(type) ? 'swim' : 'run';
  return { track, sport, start: new Date(t0).toISOString(), elapsed: Math.max(0, track.at(-1)[3]), name: doc.getElementsByTagName('name')[0]?.textContent?.trim() || '' };
}

function manualEntry() {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  modal(`<h2>${icon('pencil')} Manual activity</h2><form id="mf">
      ${sportChips('sport', 'run')}
      <label>${icon('pencil')} Title</label><input name="title" placeholder="Optional">
      <label>${icon('calendar')} Start</label><input name="start" type="datetime-local" value="${now}" required>
      <div class="grid2"><div><label>${icon('clock')} Minutes</label><input name="minutes" type="number" min="1" step="any" inputmode="decimal" required></div>
      <div><label>${icon('route')} Km</label><input name="km" type="number" min="0" step="any" inputmode="decimal"></div></div>
      <div class="row end" style="margin-top:16px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${icon('check')} Save</button></div></form>`, {
    onMount: (m, close) => {
      bindChips(m);
      m.querySelector('#mf').onsubmit = async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        const secs = Math.round(Number(f.minutes) * 60);
        const res = await saveActivity({ sport: chipValue(m, 'sport'), title: f.title || undefined, start_time: new Date(f.start).toISOString(), tz_offset_min: tz(), elapsed_s: secs, moving_s: secs, distance_m: Number(f.km || 0) * 1000, client_uuid: uuid() }).catch((err) => { toast(err.message, 'error'); return null; });
        if (!res) return;
        close();
        if (res.queued) { toast('Saved offline: uploads when you are online'); return; }
        location.hash = `#/activity/${res.activity.id}`;
        celebrateSave(res.activity, res);
      };
    },
  });
}

// ---- voice coach: speaks every kilometre ------------------------------------------
function speak(text) {
  const tts = window.Capacitor?.isNativePlatform?.() && window.Capacitor.registerPlugin?.('TextToSpeech');
  const l = isGerman() ? 'de-DE' : 'en-US';
  if (tts) { tts.speak({ text, lang: l, rate: 1.0 }).catch(() => {}); return; }
  if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(text); u.lang = l; speechSynthesis.speak(u); }
}
const spokenTime = (s) => {
  s = Math.round(s); const m = Math.floor(s / 60), x = s % 60;
  return isGerman() ? `${m} ${m === 1 ? 'Minute' : 'Minuten'}${x ? ` ${x}` : ''}` : `${m} minute${m === 1 ? '' : 's'}${x ? ` ${x}` : ''}`;
};

// ---------------------------------------------------------------------------
function gpsRecorder(view, sport, session = null) {
  const rec = new Recorder(sport, (u) => update(u));
  if (session) rec.planSessionId = session.id;
  const resumed = !!rec.startedAt;
  let voice = localStorage.getItem('voice') !== 'off';
  let lastKm = Math.floor(rec.distance / 1000), lastKmTime = rec.moving;

  view.innerHTML = `
  <div class="rec">
    <div class="rec-map" id="rmap">
      <div class="rec-top"><span class="gps-pill" id="gps"><span class="dot"></span>${icon('satellite')} GPS</span>
        <button class="fab ${voice ? 'on' : ''}" id="voice" title="Voice updates every km">${icon(voice ? 'volume-2' : 'volume-x')}</button></div>
    </div>
    <div class="rec-panel">
      ${session ? `<div class="plan-hint">${sportIcon(sport)}<b class="grow ellipsis">${esc(session.title)}</b>${session.details?.target ? `<span class="muted ellipsis">${esc(session.details.target)}</span>` : ''}</div>` : `<div class="rec-sport">${sportIcon(sport)} ${sportLabel(sport)}</div>`}
      <div class="rec-time" id="time">0:00</div>
      <div class="rec-stats">
        <div><b id="dist">0.00</b><small>${icon('route')} km</small></div>
        <div><b id="pace">–</b><small>${icon('gauge')} ${sport === 'ride' ? 'km/h' : 'pace'}</small></div>
        <div><b id="avg">–</b><small>${icon('activity')} avg</small></div>
      </div>
      <div class="rec-btns" id="btns"></div>
    </div>
  </div>`;

  let live = null;
  const initMap = () => { if (window.maplibregl && !live) { try { live = liveMap($('#rmap')); live.update(rec.track, rec.lastFix); } catch { /* no WebGL */ } } };
  initMap();
  const mapTimer = setInterval(initMap, 300);

  rec.watch().then(() => rec.keepAwake());

  $('#voice').onclick = () => {
    voice = !voice;
    localStorage.setItem('voice', voice ? 'on' : 'off');
    $('#voice').classList.toggle('on', voice);
    $('#voice').innerHTML = icon(voice ? 'volume-2' : 'volume-x');
    if (voice) speak(t('Voice updates on'));
  };

  function buttons() {
    const b = $('#btns');
    if (!rec.startedAt) b.innerHTML = `<a class="round back" href="#/record" title="Back">${icon('arrow-left')}</a><button class="round start" id="go" title="Start">${icon('play')}</button><span style="width:60px"></span>`;
    else if (rec.paused) b.innerHTML = `<button class="round resume" id="resume" title="Resume">${icon('play')}</button><button class="round stop" id="finish" title="Finish">${icon('square')}</button>`;
    else b.innerHTML = `<button class="round pause" id="pause" title="Pause">${icon('pause')}</button>`;
    $('#go')?.addEventListener('click', () => { rec.start(); buttons(); if (voice) speak(t('Go!')); });
    $('#pause')?.addEventListener('click', () => { rec.pause(); buttons(); });
    $('#resume')?.addEventListener('click', () => { rec.resume(); buttons(); });
    $('#finish')?.addEventListener('click', finish);
  }
  buttons();
  if (resumed) toast('Recording resumed', 'ok');

  function update(u = {}) {
    const pill = $('#gps');
    if (!pill) return;
    if (u.error) { pill.className = 'gps-pill bad'; pill.innerHTML = `<span class="dot"></span>${esc(u.error)}`; }
    else if (rec.accuracy != null) {
      const good = rec.accuracy <= 35;
      pill.className = `gps-pill ${good ? 'good' : 'weak'}`;
      pill.innerHTML = `<span class="dot"></span>${icon('satellite')} ±${Math.round(rec.accuracy)} m`;
    }
    if (live && (u.point || rec.lastFix)) live.update(rec.track, rec.lastFix);
    // spoken split every km
    const k = Math.floor(rec.distance / 1000);
    if (u.point && k > lastKm) {
      const split = rec.moving - lastKmTime;
      lastKm = k; lastKmTime = rec.moving;
      if (voice) speak(isGerman()
        ? (sport === 'ride'
          ? `${k} Kilometer. Zeit ${spokenTime(rec.moving)}. Durchschnitt ${(rec.distance / rec.moving * 3.6).toFixed(1).replace('.', ',')} Kilometer pro Stunde.`
          : `${k} Kilometer. Zeit ${spokenTime(rec.moving)}. Letzter Kilometer ${spokenTime(split)}.`)
        : sport === 'ride'
          ? `${k} kilometres. Time ${spokenTime(rec.moving)}. Average ${(rec.distance / rec.moving * 3.6).toFixed(1)} kilometres per hour.`
          : `${k} kilometre${k > 1 ? 's' : ''}. Time ${spokenTime(rec.moving)}. Last kilometre ${spokenTime(split)}.`);
    }
  }

  const tick = setInterval(() => {
    if (!$('#time')) return;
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
    if (voice) speak(isGerman() ? `Fertig. ${km(rec.distance).replace('.', ',')} Kilometer in ${spokenTime(rec.moving)}.` : `Done. ${km(rec.distance)} kilometres in ${spokenTime(rec.moving)}.`);
    saveScreen(view, {
      sport, start_time: new Date(rec.startedAt).toISOString(), elapsed_s: Math.round(rec.elapsed), moving_s: Math.round(rec.moving),
      track: rec.track, plan_session_id: rec.planSessionId, title: session?.title,
    }, () => Recorder.clear(), () => gpsRecorder(view, sport, session));
  }

  stopActive?.();
  stopActive = () => {
    clearInterval(tick); clearInterval(mapTimer);
    rec.stop();              // a started recording keeps its saved state and can be resumed from Record
    live?.map.remove(); live = null;
  };
}

// Swim / other: a stopwatch.
function timerRecorder(view, sport, session = null) {
  let start = null, pausedTotal = 0, pausedAt = null;
  view.innerHTML = `
    <div class="rec-sport" style="justify-content:flex-start;margin-bottom:12px">${sportBadge(sport, 44)}<h1 style="margin:0">${sportLabel(sport)}</h1></div>
    ${session ? sessionCard(session) : ''}
    <div class="card"><div class="rec-time" id="time">0:00</div><div class="rec-btns" id="btns" style="margin-top:16px"></div></div>`;
  const moving = () => (start ? (Date.now() - start - pausedTotal - (pausedAt ? Date.now() - pausedAt : 0)) / 1000 : 0);
  const tick = setInterval(() => { if ($('#time')) $('#time').textContent = duration(moving()); }, 500);
  function buttons() {
    const b = $('#btns');
    if (!start) b.innerHTML = `<button class="round start" id="go">${icon('play')}</button>`;
    else if (pausedAt) b.innerHTML = `<button class="round resume" id="resume">${icon('play')}</button><button class="round stop" id="finish">${icon('square')}</button>`;
    else b.innerHTML = `<button class="round pause" id="pause">${icon('pause')}</button>`;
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
export function saveScreen(view, data, onSaved = () => {}, onResume = null, onDiscard = null) {
  view.className = '';
  const uid = uuid();
  view.innerHTML = `
    <div class="row nowrap" style="margin-bottom:12px">${sportBadge(data.sport, 44)}<h1 style="margin:0" class="grow">Save</h1>
      <span class="muted">${duration(data.moving_s || data.elapsed_s)}</span></div>
    <form class="card" id="sf">
      <input name="title" placeholder="${esc(data.title || 'Title')}" value="${esc(data.title || '')}" style="font-size:1.1rem;font-weight:700">
      <label>${icon('smile')} How did it feel?</label>
      <div class="feel" id="feel">${FEELINGS.map(([ic, l], i) => `<button type="button" data-v="${i + 1}">${icon(ic)}${l}</button>`).join('')}</div>
      <label>${icon('message-circle')} Notes</label><textarea name="description" placeholder="How did it go?"></textarea>
      ${data.askDistance ? `<label>${icon('route')} Distance (km)</label><input name="km" type="number" step="any" min="0" inputmode="decimal">` : ''}
      ${data.sport === 'gym' ? '' : `<label>${icon('activity')} Sport</label>${sportChips('sport', data.sport, !!data.track)}`}
      <label>${icon('camera')} Photos & videos</label>
      <label class="upload-drop" id="drop" style="margin:0">${icon('cloud-upload')}<span id="dropText">Add</span><input type="file" name="files" accept="image/*,video/*" multiple hidden></label>
      <label class="check"><input type="checkbox" name="private"> ${icon('lock')} Only me</label>
      <div class="row between" style="margin-top:14px">
        <div class="row">${onResume ? `<button type="button" class="btn ghost" id="resume">${icon('play')} Resume</button>` : ''}<button type="button" class="icon-btn" id="discard" title="Discard">${icon('trash-2')}</button></div>
        <button class="btn primary big" id="save">${icon('check')} Save</button>
      </div>
      <p class="small muted" id="status"></p>
    </form>`;
  bindChips(view);
  let feeling = null;
  $$('#feel button').forEach((c) => (c.onclick = () => { feeling = Number(c.dataset.v); $$('#feel button').forEach((x) => x.classList.toggle('on', x === c)); }));
  $('#drop input').onchange = (e) => { const n = e.target.files.length; $('#dropText').textContent = n ? `${n} file${n > 1 ? 's' : ''}` : 'Add'; $('#drop').classList.toggle('has', !!n); };
  $('#resume')?.addEventListener('click', onResume);
  $('#discard').onclick = async () => {
    if (!(await confirmBox('Discard this activity? It will be lost.', 'Discard'))) return;
    if (onDiscard) return onDiscard();
    onSaved(); location.hash = '#/';
  };
  $('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    $('#save').disabled = true;
    $('#status').innerHTML = `<span class="thinking"><span class="spinner"></span>Saving…</span>`;
    const body = {
      sport: chipValue(view, 'sport') || data.sport, title: f.get('title') || undefined, description: f.get('description') || undefined,
      start_time: data.start_time, tz_offset_min: tz(), elapsed_s: data.elapsed_s, moving_s: data.moving_s,
      distance_m: f.get('km') ? Number(f.get('km')) * 1000 : data.distance_m, track: data.track, gym: data.gym, feeling,
      visibility: f.get('private') ? 'private' : 'everyone', plan_session_id: data.plan_session_id || undefined, client_uuid: uid,
    };
    try {
      const res = await saveActivity(body);
      onSaved();
      if (res.queued) { toast('No connection: saved on this device, uploads automatically later.'); location.hash = '#/'; return; }
      const files = f.getAll('files').filter((x) => x.size);
      if (files.length) {
        $('#status').innerHTML = `<span class="thinking"><span class="spinner"></span>Uploading ${files.length}…</span>`;
        const fd = new FormData();
        files.forEach((x) => fd.append('files', x));
        await api('POST', `/activities/${res.activity.id}/media`, fd).catch((err) => toast('Upload failed: ' + err.message, 'error'));
      }
      location.hash = `#/activity/${res.activity.id}`;
      celebrateSave(res.activity, res);
    } catch (err) {
      $('#save').disabled = false;
      $('#status').textContent = err.message;
    }
  };
}
