// Gyms & equipment. Shared by everyone on the server: type your gym in once and the coach
// only prescribes exercises (and weights) that are possible there.
import { get, post, put, del, patch } from '../api.js';
import { $, esc, modal, confirmBox, toast } from '../ui.js';

const CATS = { barbell: '🏋️ Barbells & racks', plates: '⚫ Plates', dumbbell: '💪 Dumbbells', kettlebell: '🔔 Kettlebells', machine: '⚙️ Machines', cable: '🪢 Cable stations', bodyweight: '🤸 Bodyweight / bars', cardio: '🏃 Cardio machines', other: '📦 Other' };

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
  const gyms = await get('/gyms');
  view.innerHTML = `
    <h1>🏋️ Gyms</h1>
    <p class="muted">Write down the equipment at your gym. The coach only gives you exercises and weights that are possible there. Gyms are shared with your friends on this server.</p>
    ${gyms.map((g) => `<a class="card row between" href="#/gym/${g.id}" style="display:flex"><div><b>${esc(g.name)}</b><div class="small muted">${g.items} items${g.notes ? ' · ' + esc(g.notes) : ''}</div></div><span>›</span></a>`).join('')}
    <form class="card row" id="nf"><input name="name" placeholder="New gym name, e.g. Basic-Fit Centrum or Home gym" style="flex:1" required><button class="btn primary">Add gym</button></form>`;
  $('#nf').onsubmit = async (e) => {
    e.preventDefault();
    const g = await post('/gyms', { name: e.target.name.value });
    location.hash = `#/gym/${g.id}`;
  };
}

async function gymPage(view, id) {
  const g = await get(`/gyms/${id}`);
  const groups = {};
  g.equipment.forEach((e) => (groups[e.category] ||= []).push(e));
  view.innerHTML = `
    <div class="row" style="margin-bottom:10px"><a class="icon-btn" href="#/gym">← Gyms</a></div>
    <div class="row between"><h1 style="margin:0">${esc(g.name)}</h1><div><button class="icon-btn" id="rename">✏️</button><button class="icon-btn" id="delGym">🗑️</button></div></div>
    ${g.notes ? `<p class="muted">${esc(g.notes)}</p>` : ''}
    <div class="row" style="margin:12px 0"><button class="btn primary" id="add">+ Add equipment</button>${g.equipment.length ? '' : `<button class="btn" id="preset">⚡ Add a typical gym</button>`}</div>
    <div class="card">${g.equipment.length ? Object.keys(CATS).filter((c) => groups[c]).map((c) => `<div class="eq-cat">${CATS[c]}</div>${groups[c].map((e) => `
      <div class="eq" data-id="${e.id}"><div><b>${esc(e.name)}</b>${e.count > 1 ? ` <span class="muted">×${e.count}</span>` : ''}
        <div class="small muted">${e.min_kg != null || e.max_kg != null ? `${e.min_kg ?? '?'}–${e.max_kg ?? '?'} kg` : ''}${e.step_kg ? ` · steps of ${e.step_kg} kg` : ''}${e.notes ? ` · ${esc(e.notes)}` : ''}</div></div>
        <div><button class="icon-btn" data-edit="${e.id}">✏️</button><button class="icon-btn" data-del="${e.id}">✕</button></div></div>`).join('')}`).join('')
      : `<div class="empty"><div class="big">🏗️</div>No equipment yet. Add items one by one, or start from a typical gym and remove what yours doesn't have.</div>`}</div>`;

  $('#add').onclick = () => itemModal(null, async (item) => { await post(`/gyms/${id}/equipment`, item); gymPage(view, id); });
  $('#preset')?.addEventListener('click', async () => { await post(`/gyms/${id}/equipment`, PRESETS); toast('Added a typical gym: remove what yours doesn\'t have'); gymPage(view, id); });
  $('#rename').onclick = () => modal(`<h2>Edit gym</h2><form id="gf"><label>Name</label><input name="name" value="${esc(g.name)}"><label>Notes</label><input name="notes" value="${esc(g.notes || '')}" placeholder="e.g. busy after 17:00, no deadlift platform">
      <div class="row end" style="margin-top:12px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, {
    onMount: (m, close) => { m.querySelector('#gf').onsubmit = async (e) => { e.preventDefault(); await patch(`/gyms/${id}`, Object.fromEntries(new FormData(e.target))); close(); gymPage(view, id); }; },
  });
  $('#delGym').onclick = async () => { if (await confirmBox(`Delete ${g.name} and all its equipment? This affects everyone using it.`, 'Delete')) { await del(`/gyms/${id}`); location.hash = '#/gym'; } };
  view.querySelector('.card').onclick = async (e) => {
    const d = e.target.closest('[data-del]'), ed = e.target.closest('[data-edit]');
    if (d) { await del(`/equipment/${d.dataset.del}`); d.closest('.eq').remove(); }
    if (ed) {
      const item = g.equipment.find((x) => x.id === Number(ed.dataset.edit));
      itemModal(item, async (v) => { await put(`/equipment/${item.id}`, v); gymPage(view, id); });
    }
  };
}

function itemModal(item, onSave) {
  const v = item || { category: 'dumbbell', count: 1 };
  modal(`<h2>${item ? 'Edit' : 'Add'} equipment</h2><form id="ef">
    <label>Name</label><input name="name" value="${esc(v.name || '')}" placeholder="e.g. Dumbbells, Smith machine, Hack squat" required>
    <label>Type</label><select name="category">${Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${v.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <div class="grid3"><div><label>Min kg</label><input name="min_kg" type="number" step="any" value="${v.min_kg ?? ''}"></div>
      <div><label>Max kg</label><input name="max_kg" type="number" step="any" value="${v.max_kg ?? ''}"></div>
      <div><label>Step kg</label><input name="step_kg" type="number" step="any" value="${v.step_kg ?? ''}"></div></div>
    <label>How many</label><input name="count" type="number" min="1" value="${v.count || 1}">
    <label>Notes</label><input name="notes" value="${esc(v.notes || '')}" placeholder="e.g. pin-loaded, 1.25 kg plates available">
    <div class="row end" style="margin-top:12px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, {
    onMount: (m, close) => { m.querySelector('#ef').onsubmit = async (e) => { e.preventDefault(); await onSave(Object.fromEntries(new FormData(e.target))); close(); }; },
  });
}
