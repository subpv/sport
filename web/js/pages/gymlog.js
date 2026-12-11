// Gym logger: shows the coach's prescription (weights, sets, reps, rest) and lets you
// tick off each set with what you actually did. The effort rating per exercise tells the
// coach whether to add weight next time.
import { get, post, del, tz, waitForJob } from '../api.js';
import { $, esc, icon, logo, duration, toast, confirmBox, modal } from '../ui.js';
import { saveScreen } from './record.js';
import { loadLimits, limitsLine, currentLimits } from '../limits.js';

import { state } from '../state.js';
import { isGerman } from '../i18n.js';

/** Unfinished gym session, kept per account. Old versions kept one per device: it goes to whoever opens it first. */
export function gymStore() {
  const key = `gymlog:${state.me?.id ?? 'anon'}`;
  const legacy = state.me && localStorage.getItem('gymlog');
  if (legacy) { if (!localStorage.getItem(key)) localStorage.setItem(key, legacy); localStorage.removeItem('gymlog'); }
  return key;
}
const firstNum = (s) => { const m = String(s ?? '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
const EFFORTS = [['easy', 'laugh', 'Easy'], ['ok', 'smile', 'OK'], ['hard', 'frown', 'Hard'], ['failed', 'circle-x', 'Fail']];
const isEgym = (ex) => !!ex.presc?.egym || /\begym\b/i.test(ex.equipment || '');
const FOCUS = [['full body', 'Full body'], ['legs', 'Legs'], ['push', 'Push'], ['pull', 'Pull'], ['upper body', 'Upper'], ['core', 'Core']];

function fromPrescription(ex) {
  return {
    name: ex.name, equipment: ex.equipment || '', presc: ex,
    sets: Array.from({ length: ex.sets || 3 }, () => ({ reps: firstNum(ex.reps) || 10, weight_kg: ex.weight_kg ?? 0, done: false })),
    effort: null,
  };
}

export async function gymLogger(view, { session = null }) {
  let st = JSON.parse(localStorage.getItem(gymStore()) || 'null');
  if (st && session && st.sessionId !== session.id) {
    if (await confirmBox('You have an unfinished gym session. Discard it and start this one?', 'Start new')) st = null;
  }
  if (!st) st = { sessionId: session?.id || null, title: session?.title || '', startedAt: null, exercises: (session?.details?.exercises || []).map(fromPrescription), details: session?.details || null };
  const save = () => localStorage.setItem(gymStore(), JSON.stringify(st));
  let egym = null, rounds = 2;
  // Where you train today: your standard gym unless you pick another one; the coach plans with its equipment.
  let gyms = null, adapting = false;
  const gymName = () => gyms?.find((g) => g.id === st.gymId)?.name;

  let restEnd = null, restEl = null;
  const tick = setInterval(() => {
    if (st.startedAt && $('#clock b')) $('#clock b').textContent = duration((Date.now() - st.startedAt) / 1000);
    if (restEnd) {
      const left = Math.round((restEnd - Date.now()) / 1000);
      if (left <= 0) { restEnd = null; restEl?.remove(); restEl = null; navigator.vibrate?.([200, 100, 200]); toast('Rest over: next set!', 'ok'); }
      else if (restEl) restEl.innerHTML = `${icon('hourglass')} ${duration(left)} ${icon('skip-forward')}`;
    }
  }, 250);

  function startRest(sec) {
    if (!sec) return;
    restEnd = Date.now() + sec * 1000;
    if (!restEl) { restEl = document.createElement('div'); restEl.className = 'rest-timer'; restEl.title = 'Skip rest'; restEl.onclick = () => { restEnd = null; restEl.remove(); restEl = null; }; document.body.append(restEl); }
  }

  const progress = () => {
    const all = st.exercises.reduce((n, e) => n + e.sets.length, 0);
    const done = st.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
    return all ? (done / all) * 100 : 0;
  };

  function draw() {
    const d = st.details;
    view.innerHTML = `
      <div class="gym-top"><div class="grow"><div class="muted small ellipsis">${esc(st.title || 'Gym session')}</div><div class="clock" id="clock">${icon('timer')}<b>${st.startedAt ? duration((Date.now() - st.startedAt) / 1000) : '0:00'}</b></div></div>
        ${st.startedAt ? `<button class="btn primary" id="finish">${icon('check')} Finish</button>` : `<button class="btn primary" id="start">${icon('play')} Start</button>`}</div>
      <div class="gym-progress"><div style="width:${progress()}%"></div></div>
      ${gyms?.length ? `<button class="gym-where" id="where" title="${isGerman() ? 'Gym wechseln' : 'Change gym'}">${icon('map-pin')}<span class="grow ellipsis" data-noi18n>${st.gymId ? esc(gymName() || '') : (isGerman() ? 'Gym wählen' : 'Pick a gym')}</span>${gyms.find((g) => g.id === st.gymId)?.mine ? `<span class="pill">${isGerman() ? 'Standard' : 'Default'}</span>` : ''}${icon('chevron-down')}</button>` : ''}
      ${adapting ? `<div class="plan-hint"><span class="spinner"></span><span>${isGerman() ? `Der Coach passt das Training an ${esc(gymName())} an…` : `The coach is adapting the workout to ${esc(gymName())}…`}</span></div>` : ''}
      ${d?.warmup ? `<div class="plan-hint">${icon('flame')}<span>${esc(d.warmup)}</span></div>` : ''}
      ${!st.exercises.length ? `<div class="card"><div class="row nowrap" style="margin-bottom:10px">${logo(40)}<div><b>What do you want to train?</b><div class="small muted">The coach picks exercises and weights for your gym.</div></div></div>
          <div class="chips" id="focus">${FOCUS.map(([v, l], i) => `<span class="chip ${i === 0 ? 'on' : ''}" data-v="${v}">${l}</span>`).join('')}</div>
          <div class="row nowrap" style="margin-top:12px"><span class="chip" style="cursor:default">${icon('clock')}<input id="mins" type="number" value="45" min="10" max="180" style="width:56px;padding:2px 4px;border:0;background:none"> min</span>
          <button class="btn primary grow" id="ask">${icon('sparkles')} Build workout</button></div>
          <p class="small muted row between" style="margin:8px 0 0"><span id="askStatus"></span><span id="limLine">${limitsLine()}</span></p></div>
        ${egym?.machines.length ? egymCard() : ''}` : ''}
      <div id="exs">${st.exercises.map(exHtml).join('')}</div>
      <div class="card row nowrap"><input id="newEx" placeholder="Add exercise" list="exList" class="grow"><button class="fab" id="addEx" title="Add">${icon('plus')}</button><datalist id="exList"></datalist></div>
      ${d?.cooldown ? `<div class="plan-hint">${icon('moon')}<span>${esc(d.cooldown)}</span></div>` : ''}
      <div class="row" style="justify-content:center"><button class="btn ghost sm" id="discard">${icon('trash-2')} Discard</button></div>`;
    bind();
  }

  function egymCard() {
    return `<div class="card egym-card"><div class="row nowrap" style="margin-bottom:10px"><span class="badge" style="--c:var(--accent);width:40px;height:40px">${icon('refresh-cw')}</span>
        <div class="grow"><b>eGym circuit</b><div class="small muted"><span data-noi18n>${esc(egym.gym)}</span> · ${egym.machines.length} ${isGerman() ? (egym.machines.length === 1 ? 'Gerät' : 'Geräte') : (egym.machines.length === 1 ? 'machine' : 'machines')}</div></div></div>
      <div class="row nowrap"><span class="small muted">Rounds</span><div class="chips" id="rounds">${[1, 2, 3].map((n) => `<span class="chip ${n === rounds ? 'on' : ''}" data-v="${n}">${n}</span>`).join('')}</div>
      <button class="btn primary grow" id="circuit">${icon('play')} Start circuit</button></div></div>`;
  }

  async function loadEgym() {
    egym = null;
    try {
      if (st.gymId) {
        const full = await get(`/gyms/${st.gymId}`);
        const machines = full.equipment.filter((e) => e.category === 'egym').sort((a, b) => a.id - b.id);
        if (machines.length) egym = { gym: full.name, machines };
      }
    } catch { /* offline: no circuit card */ }
    if (!st.exercises.length && $('#exs')) draw();
  }

  async function loadGyms() {
    try { gyms = await get('/gyms'); } catch { return; } // offline: train without the picker
    if (st.gymId === undefined || (st.gymId && !gyms.some((g) => g.id === st.gymId))) { st.gymId = st.details?.gym_id || gyms.find((g) => g.mine)?.id || null; save(); }
    draw();
    if (!st.exercises.length) loadEgym();
  }

  function pickGym() {
    const de = isGerman();
    modal(`<h2>${icon('map-pin')} ${de ? 'Wo trainierst du heute?' : 'Where are you training today?'}</h2>
      <p class="small muted">${de ? 'Gilt nur für dieses Training. Dein Standard-Gym änderst du unter Gyms.' : 'Just for this workout. Change your default gym under Gyms.'}</p>
      <div class="gym-choices">${gyms.map((g) => `<button class="card list-row${g.id === st.gymId ? ' on' : ''}" data-g="${g.id}"><div class="grow"><b data-noi18n>${esc(g.name)}</b>${g.mine ? ` <span class="pill">${de ? 'Standard' : 'Default'}</span>` : ''}
        <div class="small muted">${icon('list-checks')} ${g.items}</div></div>${g.id === st.gymId ? icon('check') : ''}</button>`).join('')}</div>
      <a class="small" href="#/gym" data-close>${icon('settings')} ${de ? 'Gyms verwalten' : 'Manage gyms'}</a>`, {
      onMount: (m, close) => m.querySelector('.gym-choices').onclick = (e) => {
        const b = e.target.closest('[data-g]');
        if (b) { close(); switchGym(Number(b.dataset.g)); }
      },
    });
  }

  async function switchGym(id) {
    if (id === st.gymId) return;
    const prescribed = st.sessionId && st.exercises.some((e) => e.presc);
    const started = st.exercises.some((e) => e.sets.some((s) => s.done));
    st.gymId = id; save();
    if (!prescribed) { draw(); if (!st.exercises.length) loadEgym(); return; }
    if (started && !(await confirmBox(isGerman() ? 'Du hast schon Sätze abgehakt. Trotzdem das Training an das andere Gym anpassen? Die abgehakten Sätze gehen verloren.' : 'You already ticked off sets. Adapt the workout to the other gym anyway? Ticked sets are lost.', isGerman() ? 'Anpassen' : 'Adapt'))) { draw(); return; }
    adapting = true; draw();
    try {
      const { job } = await post('/coach/workout', { gym_id: id, session_id: st.sessionId, tz: tz() });
      const r = await waitForJob(job, () => {});
      const s = await get(`/coach/sessions/${r.session_id}`);
      st = { ...st, title: s.title, details: s.details, exercises: s.details.exercises.map(fromPrescription) };
      save();
      toast(isGerman() ? `Training an ${gymName()} angepasst` : `Workout adapted to ${gymName()}`, 'ok');
    } catch (e) { toast(e.message, 'error'); }
    adapting = false; draw();
  }

  async function startCircuit() {
    const names = egym.machines.map((m) => m.name);
    const last = await get(`/gym/last?names=${encodeURIComponent(names.join('|'))}`).catch(() => ({}));
    st.title = isGerman() ? 'eGym-Zirkel' : 'eGym circuit';
    st.startedAt = Date.now();
    st.exercises = names.map((name) => ({
      name, equipment: 'eGym', presc: { egym: true, rest_s: 30 }, effort: null,
      sets: Array.from({ length: rounds }, () => ({ reps: last[name]?.reps || 12, weight_kg: last[name]?.weight_kg || 0, done: false })),
    }));
    save(); draw();
  }

  function exHtml(ex, i) {
    const p = ex.presc;
    if (isEgym(ex)) return exCard(ex, i, `<div class="presc"><span class="pill">${icon('refresh-cw')} eGym · sets itself</span>${p?.sets ? `<span class="pill">${icon('list-checks')} ${p.sets}×${esc(p.reps || '')}</span>` : ''}</div>
      ${p?.notes ? `<p class="note">${esc(p.notes)}</p>` : ''}<p class="small muted" style="margin:0 0 6px">Enter the weight from the machine's display.</p>`);
    return exCard(ex, i, p ? `<div class="presc"><span class="pill">${icon('list-checks')} ${p.sets}×${esc(p.reps)}</span>${p.weight_kg != null ? `<span class="pill">${icon('weight')} ${p.weight_kg} kg</span>` : `<span class="pill">${icon('biceps-flexed')} bodyweight</span>`}<span class="pill">${icon('hourglass')} ${p.rest_s || 90}s</span></div>${p.notes ? `<p class="note">${esc(p.notes)}</p>` : ''}` : '');
  }

  function exCard(ex, i, presc) {
    return `<div class="card ex" data-i="${i}">
      <div class="ex-head"><div class="grow"><h3>${esc(ex.name)}</h3>${ex.equipment ? `<div class="small muted">${esc(ex.equipment)}</div>` : ''}</div><button class="icon-btn" data-act="rm" title="Remove">${icon('x')}</button></div>
      ${presc}
      <table class="sets"><tr><th>#</th><th>kg</th><th>reps</th><th></th></tr>
      ${ex.sets.map((s, j) => `<tr class="${s.done ? 'done' : ''}" data-j="${j}"><td class="muted">${j + 1}</td>
        <td><input type="number" inputmode="decimal" step="any" value="${s.weight_kg}" data-f="weight_kg"></td>
        <td><input type="number" inputmode="numeric" value="${s.reps}" data-f="reps"></td>
        <td><button class="done-btn" data-act="done" title="Done">${icon('check')}</button></td></tr>`).join('')}
      </table>
      <div class="ex-foot"><button class="icon-btn" data-act="addset" title="Add set">${icon('plus')}</button>
      <div class="effort">${EFFORTS.map(([v, ic, l]) => `<button class="${ex.effort === v ? 'on' : ''}" data-act="effort" data-v="${v}" title="${l}">${icon(ic)}${l}</button>`).join('')}</div></div>
    </div>`;
  }

  function bind() {
    $('#start')?.addEventListener('click', () => { st.startedAt = Date.now(); save(); draw(); });
    $('#where')?.addEventListener('click', () => { if (!adapting) pickGym(); });
    $('#finish')?.addEventListener('click', finish);
    $('#discard').onclick = async () => { if (await confirmBox('Discard this gym session?', 'Discard')) await discard(); };
    const add = () => {
      const name = $('#newEx').value.trim();
      if (!name) return;
      st.exercises.push({ name, equipment: '', presc: null, sets: [{ reps: 10, weight_kg: 0, done: false }], effort: null });
      save(); draw();
    };
    $('#addEx').onclick = add;
    $('#newEx').onkeydown = (e) => { if (e.key === 'Enter') add(); };
    $('#rounds')?.addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) { rounds = Number(c.dataset.v); [...$('#rounds').children].forEach((x) => x.classList.toggle('on', x === c)); } });
    $('#circuit')?.addEventListener('click', startCircuit);
    $('#focus')?.addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) [...$('#focus').children].forEach((x) => x.classList.toggle('on', x === c)); });
    if ($('#limLine') && !currentLimits()) loadLimits().then(() => { if ($('#limLine')) $('#limLine').innerHTML = limitsLine(); });
    $('#ask')?.addEventListener('click', async () => {
      $('#ask').disabled = true;
      try {
        const focus = $('#focus .chip.on')?.dataset.v || '';
        const { job } = await post('/coach/workout', { focus, minutes: $('#mins').value, tz: tz(), gym_id: st.gymId || undefined });
        const r = await waitForJob(job, (s) => { if ($('#askStatus')) $('#askStatus').innerHTML = `<span class="thinking"><span class="spinner"></span>Coach is thinking… ${s}s</span>`; });
        const s = await get(`/coach/sessions/${r.session_id}`);
        st = { ...st, sessionId: s.id, title: s.title, details: s.details, exercises: s.details.exercises.map(fromPrescription) };
        save(); draw();
      } catch (e) { if ($('#askStatus')) { $('#askStatus').textContent = e.message; $('#ask').disabled = false; } }
      finally { if ($('#limLine')) $('#limLine').innerHTML = limitsLine(currentLimits()); }
    });
    const exs = $('#exs');
    exs.addEventListener('input', (e) => {
      const inp = e.target.closest('input[data-f]');
      if (!inp) return;
      const i = inp.closest('[data-i]').dataset.i, j = inp.closest('[data-j]').dataset.j;
      st.exercises[i].sets[j][inp.dataset.f] = Number(inp.value) || 0;
      save();
    });
    exs.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const i = Number(b.closest('[data-i]').dataset.i), ex = st.exercises[i];
      if (b.dataset.act === 'done') {
        const j = Number(b.closest('[data-j]').dataset.j);
        ex.sets[j].done = !ex.sets[j].done;
        if (!st.startedAt) st.startedAt = Date.now();
        if (ex.sets[j].done) startRest(ex.presc?.rest_s || 90);
      } else if (b.dataset.act === 'addset') {
        const last = ex.sets.at(-1) || { reps: 10, weight_kg: 0 };
        ex.sets.push({ reps: last.reps, weight_kg: last.weight_kg, done: false });
      } else if (b.dataset.act === 'effort') ex.effort = ex.effort === b.dataset.v ? null : b.dataset.v;
      else if (b.dataset.act === 'rm') { if (!(await confirmBox(`Remove ${ex.name}?`, 'Remove'))) return; st.exercises.splice(i, 1); }
      save();
      const y = scrollY; draw(); scrollTo(0, y);
    });
    get('/stats').then((s) => { if ($('#exList')) $('#exList').innerHTML = s.lifts.map((l) => `<option value="${esc(l.name)}">`).join(''); }).catch(() => {});
  }

  // Throw away the local log and, if the coach built it just now, the workout on the server too
  // (otherwise it keeps showing up as today's session).
  async function discard() {
    const id = st.sessionId;
    localStorage.removeItem(gymStore());
    restEnd = null; restEl?.remove(); restEl = null;
    if (id) await del(`/coach/sessions/${id}`).catch(() => {});
    toast('Gym session discarded');
    location.hash = '#/';
  }

  async function finish() {
    const done = st.exercises.filter((e) => e.sets.some((s) => s.done));
    if (!st.exercises.length) { toast('Add at least one exercise', 'error'); return; }
    if (!done.length && !(await confirmBox('No sets ticked off. Save anyway (all sets count as done)?', 'Save anyway'))) return;
    const exercises = (done.length ? done : st.exercises).map((e) => ({ name: e.name, equipment: e.equipment, effort: e.effort, sets: e.sets.map((s) => ({ ...s, done: done.length ? s.done : true })) }));
    if (exercises.some((e) => !e.effort)) toast('Tip: rate each exercise so the coach knows when to add weight');
    restEnd = null; restEl?.remove(); restEl = null;
    const startedAt = st.startedAt || Date.now();
    saveScreen(view, {
      sport: 'gym', title: st.title, start_time: new Date(startedAt).toISOString(),
      elapsed_s: Math.round((Date.now() - startedAt) / 1000), gym: { exercises }, plan_session_id: st.sessionId,
    }, () => localStorage.removeItem(gymStore()), () => draw(), discard);
  }

  draw();
  loadGyms();
  return () => { clearInterval(tick); restEl?.remove(); };
}
