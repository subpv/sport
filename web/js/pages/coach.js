import { loc, isGerman } from '../i18n.js';
import { get, put, post, patch, del, tz, waitForJob } from '../api.js';
import { $, $$, esc, md, icon, logo, sportIcon, sportBadge, SPORTS, ymd, niceDate, toast, confirmBox, loading, errorBox, empty, modal, weatherIcon } from '../ui.js';
import { useSessions } from '../reminders.js';
import { sessionCard } from './home.js';
import { loadLimits, bindLimits, poweredBy, limitsModal, limitsStrip, onLimits, isLimited, resetLabel } from '../limits.js';
import { ageFrom } from './about.js';

const TABS = [['plan', 'calendar-days', 'Plan'], ['chat', 'message-circle', 'Chat'], ['profile', 'user-round', 'Profile']];

export async function render(view, { params }) {
  const profile = await get('/coach/profile');
  const tab = TABS.some(([t]) => t === params[0]) ? params[0] : profile?.level ? 'plan' : 'profile';

  view.innerHTML = `
    <div class="coach-head">${logo(48)}<div><h1 style="margin:0">Coach</h1><div class="small muted" id="powered">${icon('sparkles')} ${poweredBy()}</div></div></div>
    <div class="tabs-sticky" id="tabsWrap"><div class="tabs" id="tabs">${TABS.map(([t, ic, l]) => `<button data-t="${t}">${icon(ic)} ${l}</button>`).join('')}</div>
      <button class="lim-strip" id="limits" data-noi18n title="Claude usage"></button></div>
    <div id="pane"></div>`;
  const pane = $('#pane');
  const show = (t) => {
    history.replaceState(null, '', `#/coach/${t}`);
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    pane.onclick = null;
    pane.innerHTML = loading();
    ({ plan: planTab, chat: chatTab, profile: profileTab })[t](pane, show).catch((e) => (pane.innerHTML = errorBox(e)));
  };
  $('#tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.t); };
  // Claude's 5-hour and weekly limits stay on screen with the tabs: you see if the coach can answer
  const unbind = bindLimits($('#limits'), limitsStrip);
  $('#limits').onclick = () => limitsModal();
  const unbindP = bindLimits($('#powered'), (l) => `${icon('sparkles')} ${poweredBy(l)}`);
  loadLimits(true);
  // Plan / Chat / Profile stay on screen while scrolling (like a chat app's header)
  const wrap = $('#tabsWrap');
  const stuck = () => wrap.classList.toggle('stuck', wrap.getBoundingClientRect().top <= (parseFloat(getComputedStyle(wrap).top) || 0) + 1 && scrollY > 0);
  addEventListener('scroll', stuck, { passive: true });
  show(tab);
  return () => { unbind(); unbindP(); removeEventListener('scroll', stuck); };
}

// ---------------------------------------------------------------------------
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const mondayOf = (s) => { const d = new Date(s + 'T12:00:00'); return addDays(s, -((d.getDay() + 6) % 7)); };

const shortDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short' });

async function planTab(pane, show) {
  const [plan, profile] = await Promise.all([get('/coach/plan'), get('/coach/profile')]);
  if (!profile?.level) {
    pane.innerHTML = `<div class="card">${empty('user-round', 'Tell me your sports and goals first.')}<button class="btn primary block" id="go">${icon('chevron-right')} Set up profile</button></div>`;
    $('#go').onclick = () => show('profile');
    return;
  }
  const today = ymd();
  if (!plan) {
    pane.innerHTML = `<div class="card">${empty('calendar-days', 'No plan yet. I build one from your goals, gym and history.')}
      <button class="btn primary big block" id="new">${icon('sparkles')} Create plan</button></div>${workoutLink()}`;
    $('#new').onclick = () => newPlanModal(null, show);
    return;
  }

  const byDate = {};
  plan.sessions.forEach((s) => (byDate[s.date] ||= []).push(s));
  const done = plan.sessions.filter((s) => s.activity_id).length;
  const planStart = mondayOf(plan.start_date), planEnd = addDays(plan.start_date, plan.weeks * 7 - 1);
  let week = mondayOf(today < plan.start_date ? plan.start_date : today > planEnd ? planEnd : today);
  let sel = today >= plan.start_date && today <= planEnd ? today : plan.sessions.find((s) => s.date >= today)?.date || plan.start_date;

  pane.innerHTML = `
    <div class="card">
      <div class="row nowrap"><div class="grow" style="min-width:0"><b class="ellipsis" style="font-size:1.1rem;display:block" title="${esc(plan.name)}">${esc(plan.name)}</b><div class="small muted">${icon('calendar')} ${plan.weeks} ${isGerman() ? 'Wo' : 'wk'} · ${shortDate(plan.start_date)} – ${shortDate(planEnd)}</div>
          ${plan.city ? `<div class="small muted ellipsis" data-noi18n>${icon('map-pin')} ${esc(plan.city)}</div>` : `<a class="small" href="#/coach/profile" id="addCity">${icon('cloud-rain')} Add your city for rain warnings</a>`}</div>
        <button class="icon-btn" id="info" title="About this plan">${icon('info')}</button><button class="icon-btn" id="new" title="New plan">${icon('refresh-cw')}</button><button class="icon-btn" id="endPlan" title="Stop plan">${icon('trash-2')}</button></div>
      <div class="row between small" style="margin-top:12px"><span>${icon('circle-check', 'green')} ${done}/${plan.sessions.length}</span><span class="muted ellipsis" id="focus" style="max-width:60%"></span></div>
      <div class="progress" style="margin-top:6px"><div style="width:${plan.sessions.length ? (done / plan.sessions.length) * 100 : 0}%;background:var(--teal)"></div></div>
    </div>
    <div class="card">
      <div class="row between" style="margin-bottom:10px"><button class="icon-btn" id="prev">${icon('chevron-left')}</button><b id="wlabel"></b><button class="icon-btn" id="next">${icon('chevron-right')}</button></div>
      <div class="week-strip" id="strip"></div>
    </div>
    <div id="day"></div>
    ${workoutLink()}`;

  // Rainy day for an outdoor session: offer the nearest dry day without another session.
  const wetDay = (w) => w.rain_prob >= 50 || w.code >= 51;
  function dryDayFor(s) {
    for (const n of [1, -1, 2, -2, 3, -3, 4, 5]) {
      const d = addDays(s.date, n), w = plan.weather?.[d];
      if (d < today || d > planEnd || !w || wetDay(w)) continue;
      if (!(byDate[d] || []).some((x) => !x.skipped)) return d;
    }
    return null;
  }
  function moveButton(s) {
    if (!s.weather?.warn || s.activity_id) return '';
    const d = dryDayFor(s);
    if (!d) return '';
    const day = new Date(d + 'T12:00:00').toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' });
    return `<button class="btn sm" data-move="${s.id}" data-to="${d}">${icon('calendar-sync')} ${isGerman() ? `Auf ${day} verschieben` : `Move to ${day}`}</button>`;
  }
  useSessions(plan.sessions);

  const status = (s) => (s.activity_id ? 'done' : s.skipped ? 'skipped' : s.date < today ? 'missed' : '');
  function drawWeek() {
    // Plan weeks run from the start date (a plan can start on a Friday), the strip shows Mon–Sun.
    const pw = (d) => Math.floor((Date.parse(d) - Date.parse(plan.start_date)) / (7 * 86400000)) + 1;
    const from = week < plan.start_date ? plan.start_date : week, to = addDays(week, 6) > planEnd ? planEnd : addDays(week, 6);
    const wa = pw(from), wb = pw(to);
    $('#wlabel').textContent = wa === wb ? `Week ${wa}` : `Week ${wa}–${wb}`;
    $('#focus').textContent = plan.weekly_focus[wa - 1] || '';
    $('#prev').disabled = week <= planStart;
    $('#next').disabled = addDays(week, 7) > planEnd;
    $('#strip').innerHTML = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(week, i), list = byDate[d] || [], dt = new Date(d + 'T12:00:00');
      const w = plan.weather?.[d];
      return `<div class="wday ${d === today ? 'today' : ''} ${d === sel ? 'sel' : ''}" data-d="${d}">${dt.toLocaleDateString(loc(), { weekday: 'narrow' })}<b>${dt.getDate()}</b>
        ${w && d >= today ? `<span class="wx ${wetDay(w) ? 'wet' : ''}" title="${w.rain_prob} %">${icon(weatherIcon(w.code))}${Math.round(w.tmax)}°</span>` : ''}
        ${list.length ? list.slice(0, 2).map((s) => sportBadge(s.sport, 26)).join('') : `<span class="rest">${icon('bed')}</span>`}
        ${list.length ? `<span class="st ${status(list[0])}"></span>` : ''}</div>`;
    }).join('');
    drawDay();
  }
  function drawDay() {
    const list = byDate[sel] || [];
    $('#day').innerHTML = list.length ? list.map((s) => sessionCard(s, {
      label: niceDate(s.date),
      move: moveButton(s),
      actions: s.activity_id ? `<a class="btn ghost block" style="margin-top:12px" href="#/activity/${s.activity_id}">${icon('eye')} View</a>`
        : s.date >= today ? `<div class="row nowrap" style="margin-top:12px"><a class="btn primary grow" href="#/record/session/${s.id}">${icon('play')} Start training</a>
          <button class="btn ghost" data-skip="${s.id}" data-val="${s.skipped ? 0 : 1}" title="${s.skipped ? 'Unskip' : 'Skip'}">${icon(s.skipped ? 'rotate-ccw' : 'skip-forward')}</button></div>`
        : `<div style="margin-top:10px"><span class="pill ${status(s)}">${status(s)}</span></div>`,
    })).join('') : `<div class="card">${empty('bed', 'Rest day')}</div>`;
  }
  drawWeek();

  $('#prev').onclick = () => { week = addDays(week, -7); drawWeek(); };
  $('#next').onclick = () => { week = addDays(week, 7); drawWeek(); };
  $('#strip').onclick = (e) => { const d = e.target.closest('.wday'); if (d) { sel = d.dataset.d; drawWeek(); } };
  $('#info').onclick = () => modal(`<h2>${esc(plan.name)}</h2><p>${esc(plan.summary)}</p>${plan.weekly_focus.length ? `<ol class="small">${plan.weekly_focus.map((f) => `<li>${esc(f)}</li>`).join('')}</ol>` : ''}<div class="row end"><button class="btn" data-close>OK</button></div>`);
  $('#new').onclick = () => newPlanModal(plan, show);
  $('#endPlan').onclick = async () => {
    if (!(await confirmBox('Stop this plan? Upcoming sessions are removed.', 'Stop plan'))) return;
    await del(`/coach/plan?tz=${tz()}`);
    show('plan');
  };
  pane.onclick = async (e) => {
    const mv = e.target.closest('[data-move]');
    if (mv) {
      mv.disabled = true;
      try { await patch(`/coach/sessions/${mv.dataset.move}`, { date: mv.dataset.to }); } catch (err) { toast(err.message, 'error'); mv.disabled = false; return; }
      toast('Moved to a dry day', 'ok');
      show('plan');
      return;
    }
    const b = e.target.closest('[data-skip]');
    if (!b) return;
    await patch(`/coach/sessions/${b.dataset.skip}`, { skipped: b.dataset.val === '1' });
    show('plan');
  };
}

const workoutLink = () => `<a class="card row nowrap" href="#/record/gym" style="display:flex">${sportBadge('gym', 44)}<div class="grow"><b>Gym workout now</b><div class="small muted">Weights, sets & reps for your gym</div></div>${icon('chevron-right', 'muted')}</a>`;

function newPlanModal(plan, show) {
  let weeks = 4;
  modal(`<h2>${icon('sparkles')} ${plan ? 'New plan' : 'Create plan'}</h2>
    <div class="grid2"><div><label>${icon('calendar')} Weeks</label><div class="row nowrap"><button class="fab" id="wm">${icon('minus')}</button><b id="wv" style="font-size:1.4rem;min-width:30px;text-align:center">4</b><button class="fab" id="wp">${icon('plus')}</button></div></div>
    <div><label>${icon('calendar')} Start date</label><input id="start" type="date" value="${ymd()}"></div></div>
    <label>${icon('message-circle')} Wishes (optional)</label><textarea id="notes" placeholder="Race on 12 April, away in week 2, more upper body…"></textarea>
    ${plan ? `<p class="small muted">${icon('info')} Replaces your current plan. Finished sessions stay.</p>` : ''}
    <button class="btn primary big block" id="gen" style="margin-top:12px">${icon('sparkles')} Build</button>
    <p class="small muted" id="genStatus"></p>`, {
    onMount: (m, close) => {
      const upd = () => ($('#wv', m).textContent = weeks);
      $('#wm', m).onclick = () => { weeks = Math.max(1, weeks - 1); upd(); };
      $('#wp', m).onclick = () => { weeks = Math.min(16, weeks + 1); upd(); };
      $('#gen', m).onclick = async () => {
        $('#gen', m).disabled = true;
        try {
          const { job } = await post('/coach/plan', { weeks, start_date: $('#start', m).value, notes: $('#notes', m).value, tz: tz() });
          await waitForJob(job, (s) => ($('#genStatus', m).innerHTML = `<span class="thinking"><span class="spinner"></span>Building your plan… ${s}s</span>`));
          close();
          toast('Your plan is ready', 'ok');
          show('plan');
        } catch (e) { $('#genStatus', m).textContent = e.message; $('#gen', m).disabled = false; }
      };
    },
  });
}

// ---------------------------------------------------------------------------

async function chatTab(pane) {
  const msgs = await get('/coach/messages');
  pane.innerHTML = `
    <div class="chat" id="chat">${msgs.length ? msgs.map(msgHtml).join('') : empty('message-circle', 'Ask me anything about your training.')}</div>
    <form class="chat-input" id="cf"><textarea name="m" placeholder="Message" rows="1"></textarea><button class="fab" title="Send">${icon('send')}</button></form>`;
  const chat = $('#chat');
  const scroll = () => window.scrollTo(0, document.body.scrollHeight);
  scroll();
  const ta = $('#cf textarea');
  // grows with the text (up to ~5 lines) instead of a resize handle
  const fit = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 140)}px`; };
  ta.addEventListener('input', fit);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); $('#cf').requestSubmit(); } });
  let busy = false;
  // Claude's limit reached: no sending until it resets (then it unlocks by itself)
  const btn = $('#cf button');
  let wake = null;
  const unLim = onLimits((l) => {
    if (!ta.isConnected) return unLim?.();
    const off = isLimited(l);
    ta.disabled = off; btn.disabled = off;
    $('#cf').classList.toggle('limited', off);
    ta.placeholder = off ? (isGerman() ? `Claude-Limit erreicht · wieder ab ${resetLabel(l.limited_until)}` : `Claude limit reached · back ${resetLabel(l.limited_until)}`) : (isGerman() ? 'Nachricht' : 'Message');
    clearTimeout(wake);
    if (off && l.limited_until) wake = setTimeout(() => loadLimits(true), Math.min(Math.max(new Date(l.limited_until) - Date.now() + 5000, 5000), 2 ** 31 - 1));
  });
  // Only now, with the chat open, the coach comments on the newest workout (if it hasn't yet).
  const typing = (id = 'typing') => `<div class="msg-row" id="${id}">${logo(30)}<div class="msg coach thinking"><span class="spinner"></span></div></div>`;
  post('/coach/feedback', {}).then(async ({ job }) => {
    if (!job || !chat.isConnected) return;
    if (!chat.querySelector('.msg')) chat.innerHTML = '';
    chat.insertAdjacentHTML('beforeend', typing('fbtyping'));
    scroll();
    try {
      const r = await waitForJob(job);
      $('#fbtyping') && ($('#fbtyping').outerHTML = msgHtml({ role: 'coach', content: r.reply }));
    } catch { $('#fbtyping')?.remove(); }
    scroll();
  }).catch(() => {});
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const message = ta.value.trim();
    if (!message || busy || isLimited()) return;
    busy = true;
    ta.value = ''; fit();
    if (!chat.querySelector('.msg')) chat.innerHTML = '';
    chat.insertAdjacentHTML('beforeend', msgHtml({ role: 'user', content: message }) + typing());
    scroll();
    try {
      const { job } = await post('/coach/chat', { message, tz: tz() });
      const r = await waitForJob(job, (s) => { const t = $('#typing .msg'); if (t && s > 15) t.innerHTML = `<span class="spinner"></span> ${s}s`; });
      $('#typing').outerHTML = msgHtml({ role: 'coach', content: r.reply });
    } catch (err) { $('#typing') && ($('#typing').outerHTML = msgHtml({ role: 'coach', content: `⚠ ${err.message}` })); }
    busy = false;
    scroll();
  };
}

const msgHtml = (m) => m.role === 'coach'
  ? `<div class="msg-row">${logo(30)}<div class="msg coach">${md(m.content)}</div></div>`
  : `<div class="msg-row user"><div class="msg user">${esc(m.content).replace(/\n/g, '<br>')}</div></div>`;

// ---------------------------------------------------------------------------
async function profileTab(pane, show) {
  const [p, gyms] = await Promise.all([get('/coach/profile'), get('/gyms')]);
  const v = p || { sports: ['run'], level: 'beginner', days_per_week: 2, session_min: 45, preferred_days: [] };
  const days = isGerman() ? ['M', 'D', 'M', 'D', 'F', 'S', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const LEVELS = ['beginner', 'intermediate', 'advanced'];
  const age = v.birthdate ? ageFrom(v.birthdate) : v.age; // by the phone's clock: goes up on the birthday
  pane.innerHTML = `
    ${p ? '' : `<div class="card row nowrap">${logo(44)}<div><b>Hi, I'm your coach!</b><div class="small muted">Tell me about you. I use it for every plan and workout.</div></div></div>`}
    <form class="card" id="pf">
      <label>${icon('activity')} Sports</label>
      <div class="chips" id="sports">${Object.entries(SPORTS).filter(([k]) => k !== 'other').map(([k, s]) => `<span class="chip ${v.sports.includes(k) ? 'on' : ''}" data-v="${k}">${sportIcon(k)} ${s.label}</span>`).join('')}</div>
      <label>${icon('target')} Goals</label><textarea name="goals" placeholder="10K under 50 min by June · bench 100 kg · lose 5 kg">${esc(v.goals || '')}</textarea>
      <label>${icon('gauge')} Level</label>
      <div class="chips" id="level">${LEVELS.map((l) => `<span class="chip ${v.level === l ? 'on' : ''}" data-v="${l}">${l[0].toUpperCase() + l.slice(1)}</span>`).join('')}</div>
      <div class="grid2"><div><label>${icon('calendar')} Days / week</label><input name="days_per_week" type="number" min="1" max="14" value="${v.days_per_week ?? 2}"></div>
      <div><label>${icon('clock')} Min / session</label><input name="session_min" type="number" min="10" max="300" value="${v.session_min ?? 45}"></div></div>
      <label>${icon('calendar-days')} Preferred days</label>
      <div class="chips" id="pdays">${days.map((d, i) => `<span class="chip ${v.preferred_days.includes(i + 1) ? 'on' : ''}" data-v="${i + 1}" style="width:38px;justify-content:center">${d}</span>`).join('')}</div>
      <label>${icon('dumbbell')} Gym</label>
      <div class="row nowrap" style="align-items:flex-start"><div class="chips grow" id="gymPick"><span class="chip ${v.gym_id ? '' : 'on'}" data-v="">None (bodyweight)</span>${gyms.map((g) => `<span class="chip ${v.gym_id === g.id ? 'on' : ''}" data-v="${g.id}"><span data-noi18n>${esc(g.name)}</span> <small class="muted">${g.items}</small></span>`).join('')}</div><a class="fab" href="#/gym" title="Manage gyms">${icon('settings')}</a></div>
      <label>${icon('map-pin')} City <span class="muted">(for the weather)</span></label><input name="city" autocomplete="address-level2" placeholder="Berlin" value="${esc(v.city || '')}">
      <div class="small muted city-found" id="cityFound" data-noi18n>${v.city && v.lat != null ? `${icon('cloud-sun')} ${esc(v.city)}` : ''}</div>
      <a class="card list-row body-link" href="#/body">${icon('user-round')}<div class="grow"><b>Age, weight, height, injuries</b><div class="small muted">${[age != null ? (isGerman() ? `${age} Jahre` : `${age} years`) : '', v.weight_kg ? `${v.weight_kg} kg` : '', v.height_cm ? `${v.height_cm} cm` : ''].filter(Boolean).join(' · ') || 'On the Body page'}</div></div><span class="chev">${icon('chevron-right')}</span></a>
      <button class="btn primary big block" style="margin-top:14px">${icon('check')} Save</button>
    </form>`;
  $$('#sports .chip, #pdays .chip').forEach((c) => (c.onclick = () => c.classList.toggle('on')));
  $$('#level .chip').forEach((c) => (c.onclick = () => $$('#level .chip').forEach((x) => x.classList.toggle('on', x === c))));
  $$('#gymPick .chip').forEach((c) => (c.onclick = () => $$('#gymPick .chip').forEach((x) => x.classList.toggle('on', x === c))));
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    body.sports = $$('#sports .chip.on').map((c) => c.dataset.v);
    body.preferred_days = $$('#pdays .chip.on').map((c) => Number(c.dataset.v));
    body.level = $('#level .chip.on')?.dataset.v || 'beginner';
    body.gym_id = $('#gymPick .chip.on')?.dataset.v || null;
    if (!body.sports.length) { toast('Pick at least one sport', 'error'); return; }
    let saved;
    try { saved = await put('/coach/profile', body); } catch (err) { toast(err.message, 'error'); return; }
    toast('Saved', 'ok');
    // show the place the city was matched to ("Freiburg, Schweiz"), so a wrong match is easy to see
    if (saved.city) { $('#pf [name=city]').value = saved.city; $('#cityFound').innerHTML = saved.lat != null ? `${icon('cloud-sun')} ${esc(saved.city)}` : ''; }
    if (!p) show('plan');
  };
}
