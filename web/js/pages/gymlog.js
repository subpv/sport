// Gym logger: shows the coach's prescription (weights, sets, reps, rest) and lets you
// tick off each set with what you actually did. The effort rating per exercise tells the
// coach whether to add weight next time.
import { get, post, tz, waitForJob } from '../api.js';
import { $, $$, esc, duration, toast, confirmBox } from '../ui.js';
import { saveScreen } from './record.js';

const STORE = 'gymlog';
const firstNum = (s) => { const m = String(s ?? '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };

function fromPrescription(ex) {
  return {
    name: ex.name, equipment: ex.equipment || '', presc: ex,
    sets: Array.from({ length: ex.sets || 3 }, () => ({ reps: firstNum(ex.reps) || 10, weight_kg: ex.weight_kg ?? 0, done: false })),
    effort: null,
  };
}

export async function gymLogger(view, { session = null }) {
  let st = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (st && session && st.sessionId !== session.id) {
    if (await confirmBox('You have an unfinished gym session. Discard it and start this one?', 'Start new')) st = null;
  }
  if (!st) {
    st = { sessionId: session?.id || null, title: session?.title || '', startedAt: null, exercises: (session?.details?.exercises || []).map(fromPrescription), details: session?.details || null };
  }
  const save = () => localStorage.setItem(STORE, JSON.stringify(st));

  let restEnd = null, restEl = null;
  const tick = setInterval(() => {
    if (st.startedAt) $('#clock') && ($('#clock').textContent = duration((Date.now() - st.startedAt) / 1000));
    if (restEnd) {
      const left = Math.round((restEnd - Date.now()) / 1000);
      if (left <= 0) { restEnd = null; restEl?.remove(); restEl = null; navigator.vibrate?.([200, 100, 200]); toast('Rest over: next set! 💪'); }
      else if (restEl) restEl.textContent = `Rest ${duration(left)} · tap to skip`;
    }
  }, 250);

  function startRest(sec) {
    if (!sec) return;
    restEnd = Date.now() + sec * 1000;
    if (!restEl) { restEl = document.createElement('div'); restEl.className = 'rest-timer'; restEl.onclick = () => { restEnd = null; restEl.remove(); restEl = null; }; document.body.append(restEl); }
  }

  function draw() {
    const d = st.details;
    view.innerHTML = `
      <div class="gym-top"><div><div class="muted small">🏋️ ${esc(st.title || 'Gym session')}</div><div class="clock" id="clock">${st.startedAt ? duration((Date.now() - st.startedAt) / 1000) : '0:00'}</div></div>
        <div class="row">${st.startedAt ? `<button class="btn primary" id="finish">Finish</button>` : `<button class="btn primary" id="start">▶ Start</button>`}</div></div>
      ${d?.warmup ? `<div class="card small"><b>Warm-up:</b> ${esc(d.warmup)}</div>` : ''}
      ${!st.exercises.length ? `<div class="card"><h3>No exercises yet</h3><p class="small muted">Let the coach pick exercises, weights, sets and reps from your gym's equipment, or add your own.</p>
          <label>Focus (optional)</label><input id="focus" placeholder="e.g. legs, push, full body, upper body">
          <div class="grid2"><div><label>Minutes</label><input id="mins" type="number" value="45"></div><div style="align-self:end"><button class="btn green block" id="ask">🧠 Ask coach</button></div></div>
          <p class="small muted" id="askStatus"></p></div>` : ''}
      <div id="exs">${st.exercises.map(exHtml).join('')}</div>
      <div class="card"><div class="row"><input id="newEx" placeholder="Add exercise…" list="exList" class="grow" style="flex:1"><button class="btn" id="addEx">Add</button></div><datalist id="exList"></datalist></div>
      ${d?.cooldown ? `<div class="card small"><b>Cool-down:</b> ${esc(d.cooldown)}</div>` : ''}
      <div class="row"><button class="btn ghost" id="discard">Discard session</button></div>`;
    bind();
  }

  function exHtml(ex, i) {
    const p = ex.presc;
    return `<div class="card ex" data-i="${i}">
      <div class="ex-head"><div><h3>${esc(ex.name)}</h3>${ex.equipment ? `<div class="small muted">${esc(ex.equipment)}</div>` : ''}</div><button class="icon-btn" data-act="rm" title="Remove">✕</button></div>
      ${p ? `<div class="presc">🧠 ${p.sets}×${esc(p.reps)}${p.weight_kg != null ? ` @ <b>${p.weight_kg} kg</b>` : ' bodyweight'} · rest ${p.rest_s || 90}s${p.notes ? ` · ${esc(p.notes)}` : ''}</div>` : ''}
      <table class="sets"><tr><th>Set</th><th>kg</th><th>Reps</th><th></th></tr>
      ${ex.sets.map((s, j) => `<tr class="${s.done ? 'done' : ''}" data-j="${j}"><td>${j + 1}</td>
        <td><input type="number" inputmode="decimal" step="any" value="${s.weight_kg}" data-f="weight_kg"></td>
        <td><input type="number" inputmode="numeric" value="${s.reps}" data-f="reps"></td>
        <td><button class="done-btn" data-act="done">✓</button></td></tr>`).join('')}
      </table>
      <div class="row between"><button class="btn sm ghost" data-act="addset">+ Set</button>
      <div class="effort">${['easy', 'ok', 'hard', 'failed'].map((e) => `<span class="chip ${ex.effort === e ? 'on' : ''}" data-act="effort" data-v="${e}">${{ easy: '😌 easy', ok: '👍 ok', hard: '🥵 hard', failed: '❌ failed' }[e]}</span>`).join('')}</div></div>
    </div>`;
  }

  function bind() {
    $('#start')?.addEventListener('click', () => { st.startedAt = Date.now(); save(); draw(); });
    $('#finish')?.addEventListener('click', finish);
    $('#discard').onclick = async () => { if (await confirmBox('Discard this gym session?', 'Discard')) { localStorage.removeItem(STORE); location.hash = '#/'; } };
    $('#addEx').onclick = () => {
      const name = $('#newEx').value.trim();
      if (!name) return;
      st.exercises.push({ name, equipment: '', presc: null, sets: [{ reps: 10, weight_kg: 0, done: false }], effort: null });
      save(); draw();
    };
    $('#ask')?.addEventListener('click', async () => {
      $('#ask').disabled = true;
      try {
        const { job } = await post('/coach/workout', { focus: $('#focus').value, minutes: $('#mins').value, tz: tz() });
        const r = await waitForJob(job, (s) => ($('#askStatus').innerHTML = `<span class="spinner"></span> Coach is building your workout… ${s}s`));
        const s = await get(`/coach/sessions/${r.session_id}`);
        st = { ...st, sessionId: s.id, title: s.title, details: s.details, exercises: s.details.exercises.map(fromPrescription) };
        save(); draw();
      } catch (e) { $('#askStatus').textContent = '⚠️ ' + e.message; $('#ask').disabled = false; }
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
      save(); draw();
    });
    // suggestions: equipment names + exercises done before
    get('/stats').then((s) => { $('#exList') && ($('#exList').innerHTML = s.lifts.map((l) => `<option value="${esc(l.name)}">`).join('')); }).catch(() => {});
  }

  async function finish() {
    const done = st.exercises.filter((e) => e.sets.some((s) => s.done));
    if (!done.length && !(await confirmBox('No sets ticked off. Save anyway (all sets count as done)?', 'Save anyway'))) return;
    const exercises = (done.length ? done : st.exercises).map((e) => ({ name: e.name, equipment: e.equipment, effort: e.effort, sets: e.sets.map((s) => ({ ...s, done: done.length ? s.done : true })) }));
    const missingEffort = exercises.some((e) => !e.effort);
    if (missingEffort) toast('Tip: rate each exercise (easy / ok / hard) so the coach knows when to add weight.');
    clearInterval(tick); restEl?.remove();
    const startedAt = st.startedAt || Date.now();
    saveScreen(view, {
      sport: 'gym', title: st.title, start_time: new Date(startedAt).toISOString(),
      elapsed_s: Math.round((Date.now() - startedAt) / 1000), gym: { exercises }, plan_session_id: st.sessionId,
    }, () => localStorage.removeItem(STORE));
  }

  draw();
  return () => { clearInterval(tick); restEl?.remove(); };
}
