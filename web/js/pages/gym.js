// Gyms & equipment. Shared by everyone on the server: type your gym in once and the coach
// only prescribes exercises (and weights) that are possible there.
import { get, post, put, del, patch } from '../api.js';
import { $, $$, esc, icon, modal, confirmBox, toast, empty, sportBadge } from '../ui.js';
import { isGerman } from '../i18n.js';

const CATS = { barbell: ['dumbbell', 'Barbells & racks'], plates: ['weight', 'Plates'], dumbbell: ['dumbbell', 'Dumbbells'], kettlebell: ['weight', 'Kettlebells'], machine: ['cog', 'Machines'], cable: ['cable', 'Cables'], bodyweight: ['biceps-flexed', 'Bodyweight'], cardio: ['heart-pulse', 'Cardio'], egym: ['refresh-cw', 'eGym circuit'], other: ['ellipsis', 'Other'] };

// eGym (and similar smart circuits): the machines set weight and range themselves. In the usual circuit order;
// the first nine are the classic circle and picked by default.
const EGYM = [
  ['Chest press', 'Brustpresse'], ['Seated row', 'Rudern'], ['Leg press', 'Beinpresse'], ['Lat pulldown', 'Latzug'],
  ['Shoulder press', 'Schulterpresse'], ['Abdominal crunch', 'Bauchtrainer'], ['Back extension', 'Rückenstrecker'],
  ['Leg extension', 'Beinstrecker'], ['Leg curl', 'Beinbeuger'], ['Hip abduction', 'Abduktor'], ['Hip adduction', 'Adduktor'],
  ['Butterfly', 'Butterfly'], ['Reverse butterfly', 'Butterfly reverse'], ['Biceps curl', 'Bizepscurl'], ['Triceps extension', 'Trizepsdrücken'],
  ['Rotary torso', 'Rumpfrotation'], ['Glute', 'Gesäß'], ['Squat', 'Kniebeuge'],
];

// One-tap starter list, edit afterwards.
const PRESETS = [
  { name: 'Olympic barbell (20 kg)', category: 'barbell', min_kg: 20, max_kg: 200, step_kg: 2.5 },
  { name: 'Squat rack', category: 'barbell', notes: 'with safety bars' },
  { name: 'Flat bench', category: 'bodyweight' },
  { name: 'Adjustable bench', category: 'bodyweight' },
  { name: 'Dumbbells', category: 'dumbbell', min_kg: 2, max_kg: 40, step_kg: 2 },
  { name: 'Kettlebells', category: 'kettlebell', min_kg: 8, max_kg: 24, step_kg: 4 },
  { name: 'Lat pulldown', category: 'cable', min_kg: 5, max_kg: 100, step_kg: 5 },
  { name: 'Cable crossover', category: 'cable', min_kg: 2.5, max_kg: 50, step_kg: 2.5 },
  { name: 'Seated row', category: 'cable', min_kg: 5, max_kg: 100, step_kg: 5 },
  { name: 'Leg press', category: 'machine', min_kg: 20, max_kg: 300, step_kg: 10 },
  { name: 'Leg extension', category: 'machine', min_kg: 5, max_kg: 100, step_kg: 5 },
  { name: 'Leg curl', category: 'machine', min_kg: 5, max_kg: 100, step_kg: 5 },
  { name: 'Chest press machine', category: 'machine', min_kg: 5, max_kg: 120, step_kg: 5 },
  { name: 'Pull-up bar', category: 'bodyweight' },
  { name: 'Dip station', category: 'bodyweight' },
  { name: 'Treadmill', category: 'cardio' },
  { name: 'Rowing machine', category: 'cardio' },
];

export async function render(view, { params }) {
  if (params[0]) return gymPage(view, Number(params[0]));
  const gyms = (await get('/gyms')).sort((a, b) => b.mine - a.mine);
  view.innerHTML = `
    <h1>Gyms</h1>
    <p class="muted small">${isGerman()
      ? 'Gyms und ihre Geräte sind für alle auf dem Server sichtbar. Ist dein Gym schon da, öffne es und tippe auf <b>Als Standard-Gym</b>, dann musst du nichts doppelt eintragen. Beim Training kannst du jederzeit ein anderes Gym wählen.'
      : 'Gyms and their equipment are shared with everyone on the server. If yours is already here, open it and tap <b>Make default</b>: no need to write the machines down twice. When you train you can always pick another gym.'}</p>
    ${gyms.length ? '' : `<div class="card">${empty('dumbbell', 'Add your gym and its equipment. The coach only picks exercises you can do there.')}</div>`}
    ${gyms.map((g) => `<a class="card list-row" href="#/gym/${g.id}">${sportBadge('gym', 44)}<div class="grow"><b>${esc(g.name)}</b>${g.mine ? ` <span class="pill done">${icon('check')} ${isGerman() ? 'Standard-Gym' : 'Default gym'}</span>` : ''}
      <div class="small muted">${gymMeta(g)}</div></div><span class="chev">${icon('chevron-right')}</span></a>`).join('')}
    <form class="card" id="nf"><div class="row nowrap"><input name="name" placeholder="New gym name" class="grow" required autocomplete="off"><button class="fab" style="background:var(--accent);color:#fff" title="Add gym">${icon('plus')}</button></div><div id="dupe"></div></form>`;
  const form = $('#nf'), dupe = $('#dupe');
  const similar = (name) => { const n = norm(name); return n.length < 3 ? [] : gyms.filter((g) => { const o = norm(g.name); return o === n || o.includes(n) || n.includes(o); }); };
  form.name.oninput = () => {
    const hits = similar(form.name.value);
    dupe.innerHTML = hits.length ? `<div class="dupe-hint"><p>${icon('info')} <span>${isGerman() ? 'Gibt es schon. Öffne es und nutz die Geräte, die schon eingetragen sind:' : 'Already here. Open it and use the equipment others already added:'}</span></p>
      ${hits.map((g) => `<a class="btn sm" href="#/gym/${g.id}">${esc(g.name)} · ${g.items}</a>`).join('')}</div>` : '';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const same = gyms.find((g) => norm(g.name) === norm(name));
    if (same && !(await confirmBox(isGerman() ? `„${same.name}“ gibt es schon mit ${same.items} Geräten. Trotzdem ein neues Gym anlegen?` : `"${same.name}" already exists with ${same.items} items. Create another one anyway?`, isGerman() ? 'Neu anlegen' : 'Create'))) return;
    const g = await post('/gyms', { name });
    // A fresh gym is almost always your own: pick it right away so the coach plans with it.
    if (!gyms.some((x) => x.mine)) await put(`/gyms/${g.id}/mine`, {});
    location.hash = `#/gym/${g.id}`;
  };
}

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

function gymMeta(g) {
  const de = isGerman();
  return [
    `${icon('list-checks')} ${g.items}`,
    g.members ? `${icon('users')} ${g.members} ${de ? 'trainieren hier' : (g.members === 1 ? 'trains here' : 'train here')}` : '',
    g.created_by_name ? `${de ? 'von' : 'by'} ${esc(g.created_by_name)}` : '',
    g.notes ? esc(g.notes) : '',
  ].filter(Boolean).join(' · ');
}

/**
 * Gyms are shared, so a mistaken tap would remove the machine for everyone: it disappears at once,
 * but is only deleted after a few seconds, with Undo in between.
 */
function removeLater(eqId, row) {
  const name = row.querySelector('b')?.textContent || '';
  row.hidden = true;
  let undone = false;
  const t = setTimeout(() => { if (!undone) del(`/equipment/${eqId}`).then(() => row.remove()).catch((e) => { row.hidden = false; toast(e.message, 'error'); }); }, 5000);
  toast(isGerman() ? `„${esc(name)}“ entfernt` : `"${esc(name)}" removed`, 'ok', 5000, {
    action: isGerman() ? 'Rückgängig' : 'Undo',
    onAction: () => { undone = true; clearTimeout(t); row.hidden = false; },
  });
}

async function gymPage(view, id) {
  const g = await get(`/gyms/${id}`);
  const groups = {};
  g.equipment.forEach((e) => (groups[e.category] ||= []).push(e));
  groups.egym?.sort((a, b) => a.id - b.id); // the circuit keeps its order
  view.innerHTML = `
    <div class="row nowrap" style="margin-bottom:12px"><a class="icon-btn" href="#/gym">${icon('arrow-left')}</a><h1 style="margin:0" class="grow ellipsis">${esc(g.name)}</h1>
      <button class="icon-btn" id="rename" title="Edit">${icon('pencil')}</button>${g.can_delete ? `<button class="icon-btn" id="delGym" title="Delete">${icon('trash-2')}</button>` : ''}</div>
    <p class="small muted" style="margin-top:-4px">${gymMeta(g)}</p>
    <div class="card row nowrap my-gym${g.mine ? ' on' : ''}"><div class="grow">${g.mine
      ? `<b>${icon('check')} ${isGerman() ? 'Dein Standard-Gym' : 'Your default gym'}</b><div class="small muted">${isGerman() ? 'Der Coach plant mit diesen Geräten. Beim Training kannst du oben ein anderes Gym wählen.' : 'The coach plans with this equipment. When you train, you can pick another gym at the top.'}</div>`
      : `<b>${isGerman() ? 'Trainierst du meistens hier?' : 'Do you usually train here?'}</b><div class="small muted">${isGerman() ? 'Dann plant der Coach mit diesen Geräten. Du musst nichts selbst eintragen.' : 'The coach then plans with this equipment. Nothing to type in yourself.'}</div>`}</div>
      <button class="btn${g.mine ? '' : ' primary'}" id="mine">${g.mine ? (isGerman() ? 'Nicht mehr' : 'Unset') : `${icon('map-pin')} ${isGerman() ? 'Als Standard-Gym' : 'Make default'}`}</button></div>
    <div class="row" style="margin:0 0 12px"><button class="btn primary" id="add">${icon('plus')} Equipment</button>${g.equipment.length ? '' : `<button class="btn" id="preset">${icon('zap')} Typical gym</button>`}<button class="btn" id="egym">${icon('refresh-cw')} eGym circuit</button></div>
    <div class="card" id="eqList">${g.equipment.length ? Object.keys(CATS).filter((c) => groups[c]).map((c) => `<div class="eq-cat">${icon(CATS[c][0])} ${CATS[c][1]}</div>${groups[c].map((e) => `
      <div class="eq" data-id="${e.id}"><div><b>${esc(e.name)}</b>${e.count > 1 ? ` <span class="muted">×${e.count}</span>` : ''}
        <div class="small muted">${e.min_kg != null || e.max_kg != null ? `${e.min_kg ?? '?'}–${e.max_kg ?? '?'} kg` : ''}${e.step_kg ? (isGerman() ? ` · in ${e.step_kg}-kg-Schritten` : ` · steps of ${e.step_kg} kg`) : ''}${e.notes ? ` · ${esc(e.notes)}` : ''}</div></div>
        <div class="row nowrap" style="gap:0"><button class="icon-btn" data-edit="${e.id}" title="Edit">${icon('pencil')}</button><button class="icon-btn" data-del="${e.id}" title="Remove">${icon('x')}</button></div></div>`).join('')}`).join('')
      : empty('dumbbell', 'No equipment yet. Tap <b>Typical gym</b> and remove what yours doesn\'t have.')}</div>`;

  $('#add').onclick = () => itemModal(null, async (item) => { await post(`/gyms/${id}/equipment`, item); gymPage(view, id); });
  $('#preset')?.addEventListener('click', async () => { await post(`/gyms/${id}/equipment`, PRESETS); toast('Typical gym added: remove what yours doesn\'t have', 'ok'); gymPage(view, id); });
  $('#egym').onclick = () => egymModal(g, async (machines) => { await post(`/gyms/${id}/equipment`, machines); toast('eGym circuit added', 'ok'); gymPage(view, id); });
  $('#rename').onclick = () => modal(`<h2>${icon('pencil')} Gym</h2><form id="gf"><label>Name</label><input name="name" value="${esc(g.name)}" required><label>Notes</label><input name="notes" value="${esc(g.notes || '')}" placeholder="Busy after 17:00, no deadlift platform">
      <div class="row end" style="margin-top:12px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${icon('check')} Save</button></div></form>`, {
    onMount: (m, close) => { m.querySelector('#gf').onsubmit = async (e) => { e.preventDefault(); await patch(`/gyms/${id}`, Object.fromEntries(new FormData(e.target))); close(); gymPage(view, id); }; },
  });
  $('#mine').onclick = async () => {
    await put(`/gyms/${id}/mine`, { mine: !g.mine });
    if (!g.mine) toast(isGerman() ? `${g.name} ist jetzt dein Standard-Gym` : `${g.name} is now your default gym`, 'ok');
    gymPage(view, id);
  };
  $('#delGym')?.addEventListener('click', async () => { if (await confirmBox(`Delete ${g.name} and all its equipment? This affects everyone using it.`, 'Delete')) { await del(`/gyms/${id}`); location.hash = '#/gym'; } });
  $('#eqList').onclick = async (e) => {
    const d = e.target.closest('[data-del]'), ed = e.target.closest('[data-edit]');
    if (d) removeLater(d.dataset.del, d.closest('.eq'));
    if (ed) {
      const item = g.equipment.find((x) => x.id === Number(ed.dataset.edit));
      itemModal(item, async (v) => { await put(`/equipment/${item.id}`, v); gymPage(view, id); });
    }
  };
}

/** Pick the eGym machines your gym has. Machines already in the gym are left out. */
function egymModal(g, onSave) {
  const de = isGerman();
  const have = new Set(g.equipment.filter((e) => e.category === 'egym').map((e) => e.name.toLowerCase()));
  const list = EGYM.map(([en, deName], i) => ({ name: de ? deName : en, on: i < 9 })).filter((m) => !have.has(m.name.toLowerCase()));
  if (!list.length) { toast('All eGym machines are already in this gym'); return; }
  modal(`<h2>${icon('refresh-cw')} eGym circuit</h2>
    <p class="small muted" style="margin-top:0">Smart machines that set the weight themselves. Pick the ones in your gym, in the order of your circuit.</p>
    <div class="chips" id="egPick" data-noi18n>${list.map((m) => `<span class="chip ${m.on ? 'on' : ''}" data-v="${esc(m.name)}">${esc(m.name)}</span>`).join('')}</div>
    <div class="row end" style="margin-top:14px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" id="egSave">${icon('check')} Add</button></div>`, {
    onMount: (m, close) => {
      $('#egPick', m).onclick = (e) => { const c = e.target.closest('.chip'); if (c) c.classList.toggle('on'); };
      $('#egSave', m).onclick = async () => {
        const names = $$('#egPick .chip.on', m).map((c) => c.dataset.v);
        if (!names.length) { toast('Pick at least one machine', 'error'); return; }
        try { await onSave(names.map((name) => ({ name, category: 'egym' }))); close(); } catch (err) { toast(err.message, 'error'); }
      };
    },
  });
}

function itemModal(item, onSave) {
  const v = item || { category: 'dumbbell', count: 1 };
  modal(`<h2>${icon(item ? 'pencil' : 'plus')} Equipment</h2><form id="ef">
    <input name="name" value="${esc(v.name || '')}" placeholder="Name, e.g. Smith machine" required style="font-weight:700">
    <label>Type</label><div class="chips" id="cat">${Object.entries(CATS).map(([k, [ic, l]]) => `<span class="chip ${v.category === k ? 'on' : ''}" data-v="${k}">${icon(ic)} ${l}</span>`).join('')}</div>
    <div class="grid3 kg-fields" ${v.category === 'egym' ? 'hidden' : ''}><div><label>Min kg</label><input name="min_kg" type="number" step="any" inputmode="decimal" value="${v.min_kg ?? ''}"></div>
      <div><label>Max kg</label><input name="max_kg" type="number" step="any" inputmode="decimal" value="${v.max_kg ?? ''}"></div>
      <div><label>Step kg</label><input name="step_kg" type="number" step="any" inputmode="decimal" value="${v.step_kg ?? ''}"></div></div>
    <div class="grid2"><div><label>Count</label><input name="count" type="number" min="1" value="${v.count || 1}"></div>
    <div><label>Notes</label><input name="notes" value="${esc(v.notes || '')}" placeholder="Pin-loaded…"></div></div>
    <div class="row end" style="margin-top:14px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${icon('check')} Save</button></div></form>`, {
    onMount: (m, close) => {
      $('#cat', m).onclick = (e) => { const c = e.target.closest('.chip'); if (c) { [...$('#cat', m).children].forEach((x) => x.classList.toggle('on', x === c)); $('.kg-fields', m).hidden = c.dataset.v === 'egym'; } };
      m.querySelector('#ef').onsubmit = async (e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target));
        body.category = $('#cat .chip.on', m)?.dataset.v || 'other';
        try { await onSave(body); close(); } catch (err) { toast(err.message, 'error'); }
      };
    },
  });
}
