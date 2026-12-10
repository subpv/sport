import { get } from '../api.js';
import { state } from '../state.js';
import { esc } from '../ui.js';

export async function render(view, { params }) {
  const userId = params[0] ? Number(params[0]) : state.me.id;
  const list = await get(`/trophies?user=${userId}`);
  const got = list.filter((t) => t.unlocked_at);
  view.innerHTML = `
    <h1>🏆 Trophies</h1>
    <div class="card"><div class="row between"><b>${got.length} / ${list.length} unlocked</b><span class="muted small">${Math.round((got.length / list.length) * 100)}%</span></div>
      <div class="progress" style="margin-top:8px"><div style="width:${(got.length / list.length) * 100}%"></div></div></div>
    <div class="trophies">${[...got.sort((a, b) => b.unlocked_at.localeCompare(a.unlocked_at)), ...list.filter((t) => !t.unlocked_at)].map((t) => `
      <${t.activity_id ? `a href="#/activity/${t.activity_id}"` : 'div'} class="trophy ${t.tier} ${t.unlocked_at ? '' : 'locked'}">
        <div class="ic">${t.icon}</div><b>${esc(t.name)}</b><small>${esc(t.desc)}</small>
        ${t.unlocked_at ? `<div class="small green" style="margin-top:4px">${new Date(t.unlocked_at.replace(' ', 'T') + 'Z').toLocaleDateString()}</div>` : ''}
      </${t.activity_id ? 'a' : 'div'}>`).join('')}</div>`;
}
