// First-run onboarding: a few quick, tappable steps that fill the coach profile
// (sports, body, schedule, goals) so plans and gym weights fit from day one. Skippable.
import { get, put } from '../api.js';
import { state } from '../state.js';
import { $, $$, esc, icon, logo, avatar, toast, SPORTS, sportIcon } from '../ui.js';
import { haptic, confetti } from '../celebrate.js';
import { cropModal } from './settings.js';
import { minmax } from '../ranges.js';
import { t } from '../i18n.js';
import { birthdayField, bindBirthday, youAre } from './about.js';

const GOALS = [
  ['Run a 5K', 'person-running'], ['Run a 10K', 'person-running'], ['Half marathon', 'route'], ['Marathon', 'medal'],
  ['Build muscle', 'biceps-flexed'], ['Get stronger', 'dumbbell'], ['Lose fat', 'flame'], ['Get fitter', 'heart-pulse'],
  ['Ride further', 'bike'], ['Stay consistent', 'calendar-days'],
];
const LEVELS = [['beginner', 'Just starting', 'sunrise'], ['intermediate', 'Train regularly', 'trending-up'], ['advanced', 'Experienced', 'rocket']];

export const skipKey = (id) => `welcome-skip-${id}`;

export async function render(view) {
  const me = state.me;
  const existing = await get('/coach/profile').catch(() => null);
  const v = {
    sports: existing?.sports?.length ? existing.sports : [], sex: existing?.sex || '', birthdate: existing?.birthdate || '', age: existing?.birthdate ? existing.age : null,
    height_cm: existing?.height_cm || 175, weight_kg: existing?.weight_kg || 75, level: existing?.level || '',
    days_per_week: existing?.days_per_week || 2, session_min: existing?.session_min || 45,
    goals: [], goalText: existing?.goals || '', injuries: existing?.injuries || '', city: existing?.city || '',
    touched: { height_cm: !!existing?.height_cm, weight_kg: !!existing?.weight_kg },
  };

  const steps = [
    () => `<div class="ob-hero">${logo(110)}<h1>Hi ${esc(me.display_name.split(' ')[0])}!</h1>
        <p>Let's set you up so your coach can plan around you. Takes about a minute.</p>
        <label class="ob-avatar" title="Add a profile picture"><span id="obAv">${avatar(me, 84)}</span><span class="cam">${icon('camera')}</span><input type="file" id="obFile" accept="image/*" hidden></label>
        <span class="small muted">Add a photo (optional)</span></div>`,
    () => `<h2>What do you do?</h2><p class="muted">Pick everything you want to train.</p>
        <div class="ob-grid">${Object.entries(SPORTS).filter(([k]) => k !== 'other').map(([k, s]) => `<button class="ob-tile ${v.sports.includes(k) ? 'on' : ''}" data-sport="${k}" style="--c:${s.color}">${sportIcon(k)}<b>${s.label}</b></button>`).join('')}</div>`,
    () => `<h2>About you</h2><p class="muted">For training zones, calories and gym weights.</p>
        <div class="ob-seg" id="sex">${[['male', 'Male'], ['female', 'Female']].map(([x, l]) => `<button class="${v.sex === x ? 'on' : ''}" data-v="${x}">${l}</button>`).join('')}</div>
        <div class="ob-bday"><span class="ob-label">${icon('cake')} Age</span>${birthdayField(v.birthdate, v.age)}</div>
        ${slider('height_cm', 'Height', 'cm', 130, 215, 1, 'ruler')}
        ${slider('weight_kg', 'Weight', 'kg', 35, 180, 0.5, 'scale')}
        <p class="small muted" style="margin-top:4px">${icon('lock')} Only you and your coach see this.</p>`,
    () => `<h2>Your training</h2><p class="muted">Where are you right now?</p>
        <div class="ob-list" id="level">${LEVELS.map(([k, l, ic]) => `<button class="ob-row ${v.level === k ? 'on' : ''}" data-v="${k}">${icon(ic)}<div><b>${k[0].toUpperCase() + k.slice(1)}</b><span>${l}</span></div></button>`).join('')}</div>
        <label class="ob-label">Days per week</label>
        <div class="ob-days" id="days">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<button class="${v.days_per_week === d ? 'on' : ''}" data-v="${d}">${d}</button>`).join('')}</div>
        <label class="ob-label">Time per session</label>
        <div class="ob-days" id="mins">${[20, 30, 45, 60, 90].map((m) => `<button class="${v.session_min === m ? 'on' : ''}" data-v="${m}">${m}<small>min</small></button>`).join('')}</div>`,
    () => `<h2>What's the goal?</h2><p class="muted">Tap a few, or write your own.</p>
        <div class="chips ob-goals">${GOALS.map(([g, ic]) => `<button class="chip ${v.goals.includes(g) ? 'on' : ''}" data-g="${esc(g)}">${icon(ic)} ${g}</button>`).join('')}</div>
        <textarea id="goalText" placeholder="e.g. 10K under 50 min by June, bench 100 kg">${esc(v.goalText)}</textarea>
        <label class="ob-label">${icon('heart-pulse')} Injuries or limits <span class="muted">(optional)</span></label>
        <textarea id="injuries" placeholder="e.g. sensitive left knee">${esc(v.injuries)}</textarea>
        <label class="ob-label">${icon('map-pin')} Your city <span class="muted">(for rain warnings)</span></label>
        <input id="city" autocomplete="address-level2" placeholder="e.g. Berlin" value="${esc(v.city)}">`,
    () => `<div class="ob-hero ob-done"><div class="ob-check"><svg viewBox="10 10 100 100"><circle cx="60" cy="60" r="50"/><path d="M38 61 l15 15 l30 -32"/></svg></div>
        <h1>You're all set!</h1><p>Your coach knows you now. Want a plan for the next weeks?</p></div>`,
  ];

  function slider(key, label, unit, min, max, step, ic) {
    return `<div class="ob-slider ${v.touched[key] ? '' : 'untouched'}" data-k="${key}"><div class="row nowrap"><span class="grow">${icon(ic)} ${label}</span>
      <b><input class="ob-num" type="number" inputmode="decimal" ${minmax(key)} step="any" value="${v[key]}"> <small>${unit}</small></b></div>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${v[key]}"></div>`;
  }

  let i = 0, dir = 1;
  view.innerHTML = `<div class="ob">
    <div class="ob-top"><button class="fab" id="obBack" title="Back">${icon('chevron-left')}</button>
      <div class="ob-dots">${steps.map(() => '<i></i>').join('')}</div>
      <button class="btn ghost sm" id="obSkip">Skip</button></div>
    <div class="ob-stage" id="obStage"></div>
    <div class="ob-foot"><button class="btn primary big block" id="obNext"></button><button class="btn ghost block" id="obAlt" hidden></button></div>
    <canvas class="cele-fx" id="obFx"></canvas></div>`;
  $('#nav').classList.add('hidden');
  const done = () => { $('#nav').classList.remove('hidden'); };

  const valid = () => (i === 1 ? v.sports.length > 0 : i === 3 ? !!v.level : true);
  const paint = () => {
    const stage = $('#obStage');
    stage.innerHTML = `<div class="ob-step ${dir > 0 ? 'from-right' : 'from-left'}">${steps[i]()}</div>`;
    $$('.ob-dots i').forEach((d, k) => d.classList.toggle('on', k <= i));
    $('#obBack').style.visibility = i > 0 && i < steps.length - 1 ? 'visible' : 'hidden';
    $('#obSkip').style.visibility = i < steps.length - 1 ? 'visible' : 'hidden';
    const last = i === steps.length - 1;
    $('#obNext').innerHTML = i === 0 ? `Let's go ${icon('chevron-right')}` : last ? `${icon('sparkles')} Make my plan` : i === steps.length - 2 ? `${icon('check')} Finish` : `Next ${icon('chevron-right')}`;
    $('#obAlt').hidden = !last; $('#obAlt').innerHTML = `${icon('house')} Go to the app`;
    $('#obNext').disabled = !valid();
    bind(stage);
  };
  const refreshNext = () => { $('#obNext').disabled = !valid(); };

  function bind(stage) {
    $('#obFile', stage)?.addEventListener('change', (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (f) cropModal(f, (ver) => { me.avatar_v = ver; $('#obAv').innerHTML = avatar(me, 84); haptic('click'); });
    });
    $$('[data-sport]', stage).forEach((b) => (b.onclick = () => {
      const k = b.dataset.sport;
      v.sports = v.sports.includes(k) ? v.sports.filter((x) => x !== k) : [...v.sports, k];
      b.classList.toggle('on'); haptic('click'); refreshNext();
    }));
    const single = (sel, key, num = false) => $$(`${sel} button`, stage).forEach((b) => (b.onclick = () => {
      v[key] = num ? Number(b.dataset.v) : b.dataset.v;
      $$(`${sel} button`, stage).forEach((x) => x.classList.toggle('on', x === b)); haptic('click'); refreshNext();
    }));
    single('#sex', 'sex'); single('#level', 'level'); single('#days', 'days_per_week', true); single('#mins', 'session_min', true);
    $$('.ob-slider', stage).forEach((box) => {
      const k = box.dataset.k, range = $('input[type=range]', box), num = $('.ob-num', box);
      // The slider covers the usual values; the number box takes anything the server accepts.
      const pct = (val) => `${Math.min(100, Math.max(0, ((val - range.min) / (range.max - range.min)) * 100))}%`;
      const set = (val, from) => {
        val = Number(String(val).replace(',', '.'));
        if (!Number.isFinite(val) || String(num.value).trim() === '' && from === num) { num.value = v[k]; return; }
        const clamped = Math.min(Number(num.max), Math.max(Number(num.min), val));
        if (clamped !== val) toast(`${t(box.querySelector('.grow').textContent.trim())}: ${num.min}–${num.max} ${box.querySelector('small').textContent}`, 'error');
        val = Math.round(clamped * 10) / 10;
        if (val !== v[k]) haptic('tick');
        v[k] = val; v.touched[k] = true; box.classList.remove('untouched');
        if (from !== range) range.value = val;
        num.value = val; // always shows what will be saved
        range.style.setProperty('--p', pct(val));
      };
      range.style.setProperty('--p', pct(v[k]));
      range.oninput = () => set(range.value, range);
      num.onchange = () => set(num.value, num);
    });
    $$('[data-g]', stage).forEach((b) => (b.onclick = () => {
      const g = b.dataset.g;
      v.goals = v.goals.includes(g) ? v.goals.filter((x) => x !== g) : [...v.goals, g];
      b.classList.toggle('on'); haptic('click');
    }));
    bindBirthday(stage, (d, age) => { v.birthdate = d; v.age = age; toast(youAre(age), 'ok'); haptic('click'); });
    $('#goalText', stage)?.addEventListener('input', (e) => (v.goalText = e.target.value));
    $('#injuries', stage)?.addEventListener('input', (e) => (v.injuries = e.target.value));
    $('#city', stage)?.addEventListener('input', (e) => (v.city = e.target.value));
  }

  async function save() {
    const goals = [v.goals.join(', '), v.goalText.trim()].filter(Boolean).join('. ');
    await put('/coach/profile', {
      sports: v.sports, level: v.level, days_per_week: v.days_per_week, session_min: v.session_min,
      sex: v.sex || null, ...(v.birthdate ? { birthdate: v.birthdate } : {}), height_cm: v.touched.height_cm ? v.height_cm : null, weight_kg: v.touched.weight_kg ? v.weight_kg : null,
      goals: goals || null, injuries: v.injuries.trim() || null,
      preferred_days: existing?.preferred_days || [], gym_id: existing?.gym_id || null,
      ...(v.city.trim() || existing?.city ? { city: v.city.trim() } : {}),
    });
    me.has_profile = true;
  }

  $('#obNext').onclick = async () => {
    if (!valid()) return;
    if (i === steps.length - 2) {
      const b = $('#obNext'); b.disabled = true;
      try { await save(); } catch (e) { toast(e.message, 'error'); b.disabled = false; return; }
      dir = 1; i++; paint();
      haptic('success');
      const r = $('.ob-check').getBoundingClientRect();
      setTimeout(() => confetti($('#obFx'), r.left + r.width / 2, r.top + r.height / 2, { count: 150 }), 350);
      return;
    }
    if (i === steps.length - 1) { done(); location.hash = '#/coach/plan'; return; }
    haptic('tick'); dir = 1; i++; paint();
  };
  $('#obAlt').onclick = () => { done(); location.hash = '#/'; };
  $('#obBack').onclick = () => { if (i > 0) { dir = -1; i--; paint(); } };
  $('#obSkip').onclick = () => { localStorage.setItem(skipKey(me.id), '1'); done(); location.hash = '#/'; };
  paint();
  return done;
}
