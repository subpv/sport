import { get, put, post, patch, del, tz, waitForJob } from '../api.js';
import { $, $$, esc, md, sportIcon, SPORTS, ymd, niceDate, toast, confirmBox, loading, errorBox } from '../ui.js';
import { sessionSummary } from './home.js';

export async function render(view, { params }) {
  const profile = await get('/coach/profile');
  let tab = params[0] || (profile ? 'plan' : 'profile');

  view.innerHTML = `
    <h1>🧠 Coach</h1>
    <div class="tabs" id="tabs">${['plan', 'chat', 'profile'].map((t) => `<button data-t="${t}">${{ plan: '📋 Plan', chat: '💬 Chat', profile: '👤 Profile' }[t]}</button>`).join('')}</div>
    <div id="pane"></div>`;
  const pane = $('#pane');
  const show = (t) => {
    tab = t;
    history.replaceState(null, '', `#/coach/${t}`);
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    pane.innerHTML = loading();
    ({ plan: planTab, chat: chatTab, profile: profileTab })[t](pane, show).catch((e) => (pane.innerHTML = errorBox(e)));
  };
  $('#tabs').onclick = (e) => e.target.dataset.t && show(e.target.dataset.t);
  show(tab);
}

// ---------------------------------------------------------------------------
async function planTab(pane, show) {
  const [plan, profile] = await Promise.all([get('/coach/plan'), get('/coach/profile')]);
  if (!profile) {
    pane.innerHTML = `<div class="card"><h3>Tell the coach about yourself first</h3><p class="muted">Which sports, your goals and how often you can train. Then the coach builds your plan.</p><button class="btn primary" id="go">Set up my profile</button></div>`;
    $('#go').onclick = () => show('profile');
    return;
  }
  const today = ymd();
  const byWeek = {};
  for (const s of plan?.sessions || []) {
    const w = Math.floor((Date.parse(s.date) - Date.parse(plan.start_date)) / (7 * 86400000));
    (byWeek[w] ||= []).push(s);
  }

  pane.innerHTML = `
    ${plan ? `<div class="card"><div class="row between"><h2 style="margin:0">${esc(plan.name)}</h2><button class="icon-btn" id="endPlan" title="Stop this plan">🗑️</button></div>
      <p class="muted small">${plan.weeks} weeks from ${niceDate(plan.start_date)}</p><p>${esc(plan.summary)}</p>
      ${progressHtml(plan, today)}</div>
      ${Object.entries(byWeek).map(([w, list]) => `<div class="card"><h3>Week ${+w + 1}${plan.weekly_focus[w] ? ` · <span class="muted">${esc(plan.weekly_focus[w])}</span>` : ''}</h3>
        ${list.map((s) => dayHtml(s, today)).join('')}</div>`).join('')}`
    : `<div class="card"><h3>No plan yet</h3><p class="muted">The coach looks at your profile, your gym's equipment and your history and creates a week-by-week plan.</p></div>`}
    <div class="card"><h3>${plan ? 'Make a new plan' : 'Create my plan'}</h3>
      <div class="grid2"><div><label>Weeks</label><input id="weeks" type="number" min="1" max="16" value="4"></div>
      <div><label>Start</label><input id="start" type="date" value="${today}"></div></div>
      <label>Anything special? (optional)</label><textarea id="notes" placeholder="e.g. race on 12 April, I'm travelling week 2, focus more on upper body…"></textarea>
      <button class="btn primary block" id="gen" style="margin-top:10px">🧠 ${plan ? 'Replace plan' : 'Create plan'}</button>
      <p class="small muted" id="genStatus"></p></div>
    <div class="card"><div class="row between"><div><h3 style="margin:0">🏋️ Just a gym workout?</h3><p class="small muted">Get today's exercises with exact weights, sets and reps.</p></div><a class="btn" href="#/record/gym">Open</a></div></div>`;

  $('#gen').onclick = async () => {
    if (plan && !(await confirmBox('Replace your current plan? Completed sessions are kept.', 'Replace'))) return;
    $('#gen').disabled = true;
    try {
      const { job } = await post('/coach/plan', { weeks: Number($('#weeks').value), start_date: $('#start').value, notes: $('#notes').value, tz: tz() });
      await waitForJob(job, (s) => ($('#genStatus').innerHTML = `<span class="thinking"><span class="spinner"></span> Coach is designing your plan… ${s}s (this can take a minute or two)</span>`));
      toast('Your new plan is ready 🎉');
      show('plan');
    } catch (e) { $('#genStatus').textContent = '⚠️ ' + e.message; $('#gen').disabled = false; }
  };
  $('#endPlan')?.addEventListener('click', async () => {
    if (!(await confirmBox('Stop this plan? Upcoming sessions are removed.', 'Stop plan'))) return;
    await del(`/coach/plan?tz=${tz()}`);
    show('plan');
  });
  pane.onclick = async (e) => {
    const b = e.target.closest('[data-skip]');
    if (!b) return;
    await patch(`/coach/sessions/${b.dataset.skip}`, { skipped: b.dataset.val === '1' });
    show('plan');
  };
}

function progressHtml(plan, today) {
  const past = plan.sessions.filter((s) => s.date < today);
  const done = plan.sessions.filter((s) => s.activity_id).length;
  const pct = plan.sessions.length ? Math.round((done / plan.sessions.length) * 100) : 0;
  return `<div class="row between small"><span>${done} of ${plan.sessions.length} sessions done</span><span class="muted">${past.length ? Math.round((past.filter((s) => s.activity_id).length / past.length) * 100) : 100}% on track</span></div>
    <div class="progress" style="margin-top:6px"><div style="width:${pct}%;background:var(--accent2)"></div></div>`;
}

function dayHtml(s, today) {
  const d = new Date(s.date + 'T12:00:00');
  const status = s.activity_id ? `<a class="pill done" href="#/activity/${s.activity_id}">done ✓</a>` : s.skipped ? '<span class="pill">skipped</span>' : s.date < today ? '<span class="pill hard">missed</span>' : '';
  return `<div class="day ${s.date === today ? 'today' : ''} ${s.date < today && !s.activity_id ? 'past' : ''}">
    <div class="date">${d.toLocaleDateString([], { weekday: 'short' })}<b>${d.getDate()}</b></div>
    <div><details ${s.date === today ? 'open' : ''}><summary class="row between" style="list-style:none;cursor:pointer"><span>${sportIcon(s.sport)} <b>${esc(s.title)}</b></span>${status}</summary>
      <div style="margin-top:6px">${sessionSummary(s, { title: false })}</div>
      ${!s.activity_id && s.date >= today ? `<div class="row" style="margin-top:8px"><a class="btn primary sm" href="#/record/session/${s.id}">▶ Start</a>
        <button class="btn ghost sm" data-skip="${s.id}" data-val="${s.skipped ? 0 : 1}">${s.skipped ? 'Unskip' : 'Skip'}</button></div>` : ''}
    </details></div></div>`;
}

// ---------------------------------------------------------------------------
async function chatTab(pane) {
  pane.onclick = null;
  const msgs = await get('/coach/messages');
  pane.innerHTML = `
    <div class="chat" id="chat">${msgs.length ? msgs.map(msgHtml).join('') : `<div class="empty"><div class="big">💬</div>Ask your coach anything: <br>"Why is my pace dropping on long runs?", "Can I swap Thursday's session?", "My knee hurts after squats"…</div>`}</div>
    <form class="chat-input" id="cf"><textarea name="m" placeholder="Message your coach…" rows="1"></textarea><button class="btn primary">Send</button></form>
    ${msgs.length ? `<p style="text-align:center"><button class="btn sm ghost" id="clear">Clear conversation</button></p>` : ''}`;
  const chat = $('#chat');
  const scroll = () => window.scrollTo(0, document.body.scrollHeight);
  scroll();
  const ta = $('#cf textarea');
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); $('#cf').requestSubmit(); } });
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const message = ta.value.trim();
    if (!message) return;
    ta.value = '';
    if (!chat.querySelector('.msg')) chat.innerHTML = '';
    chat.insertAdjacentHTML('beforeend', msgHtml({ role: 'user', content: message }) + `<div class="msg coach thinking" id="typing"><span class="spinner"></span> thinking…</div>`);
    scroll();
    try {
      const { job } = await post('/coach/chat', { message, tz: tz() });
      const r = await waitForJob(job, (s) => s > 20 && ($('#typing').innerHTML = `<span class="spinner"></span> still thinking… ${s}s`));
      $('#typing').outerHTML = msgHtml({ role: 'coach', content: r.reply });
    } catch (err) { $('#typing').outerHTML = `<div class="msg coach">⚠️ ${esc(err.message)}</div>`; }
    scroll();
  };
  $('#clear')?.addEventListener('click', async () => { if (await confirmBox('Clear the whole conversation?', 'Clear')) { await del('/coach/messages'); chatTab(pane); } });
}

const msgHtml = (m) => `<div class="msg ${m.role}">${m.role === 'coach' ? md(m.content) : esc(m.content).replace(/\n/g, '<br>')}</div>`;

// ---------------------------------------------------------------------------
async function profileTab(pane, show) {
  const [p, gyms] = await Promise.all([get('/coach/profile'), get('/gyms')]);
  const v = p || { sports: ['run'], level: 'beginner', days_per_week: 3, session_min: 45, preferred_days: [] };
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  pane.innerHTML = `
    ${p ? '' : `<div class="card today-card"><b>👋 Hi! I'm your coach.</b><p class="small">Tell me what you do and what you want to achieve. I'll use this, your gym's equipment and your training history for every plan and workout.</p></div>`}
    <form class="card" id="pf">
      <label>Which sports should I plan for?</label>
      <div class="chips" id="sports">${Object.entries(SPORTS).filter(([k]) => k !== 'other').map(([k, s]) => `<span class="chip ${v.sports.includes(k) ? 'on' : ''}" data-v="${k}">${s.icon} ${s.label}</span>`).join('')}</div>
      <label>Goals</label><textarea name="goals" placeholder="e.g. Run a 10K under 50 min by June, get stronger, bench 100 kg, lose 5 kg…">${esc(v.goals || '')}</textarea>
      <label>Level</label><select name="level">${['beginner', 'intermediate', 'advanced'].map((l) => `<option ${v.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="grid2"><div><label>Training days / week</label><input name="days_per_week" type="number" min="1" max="14" value="${v.days_per_week ?? 3}"></div>
      <div><label>Minutes per session</label><input name="session_min" type="number" min="10" max="300" value="${v.session_min ?? 45}"></div></div>
      <label>Preferred days</label>
      <div class="chips" id="pdays">${days.map((d, i) => `<span class="chip ${v.preferred_days.includes(i + 1) ? 'on' : ''}" data-v="${i + 1}">${d}</span>`).join('')}</div>
      <label>My gym</label>
      <div class="row"><select name="gym_id" style="flex:1"><option value="">— none / bodyweight only —</option>${gyms.map((g) => `<option value="${g.id}" ${v.gym_id === g.id ? 'selected' : ''}>${esc(g.name)} (${g.items} items)</option>`).join('')}</select><a class="btn ghost sm" href="#/gym">Manage gyms</a></div>
      <div class="grid2"><div><label>Age</label><input name="age" type="number" value="${v.age ?? ''}"></div><div><label>Sex</label><select name="sex"><option value=""></option>${['male', 'female', 'other'].map((x) => `<option ${v.sex === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div><label>Weight (kg)</label><input name="weight_kg" type="number" step="any" value="${v.weight_kg ?? ''}"></div><div><label>Height (cm)</label><input name="height_cm" type="number" value="${v.height_cm ?? ''}"></div></div>
      <label>Injuries / limitations</label><textarea name="injuries" placeholder="e.g. sensitive left knee, no overhead pressing">${esc(v.injuries || '')}</textarea>
      <button class="btn primary block" style="margin-top:14px">Save</button>
    </form>`;
  $$('#pf .chips .chip').forEach((c) => (c.onclick = () => c.classList.toggle('on')));
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    body.sports = $$('#sports .chip.on').map((c) => c.dataset.v);
    body.preferred_days = $$('#pdays .chip.on').map((c) => Number(c.dataset.v));
    if (!body.sports.length) { toast('Pick at least one sport', 'error'); return; }
    await put('/coach/profile', body);
    toast('Saved ✅');
    if (!p) show('plan');
  };
}
