import { loc } from '../i18n.js';
import { get } from '../api.js';
import { state } from '../state.js';
import { esc, icon, modal, sqlDate } from '../ui.js';

export async function render(view, { params }) {
  const userId = params[0] ? Number(params[0]) : state.me.id;
  const list = await get(`/trophies?user=${userId}`);
  const got = list.filter((t) => t.unlocked_at).sort((a, b) => b.unlocked_at.localeCompare(a.unlocked_at));
  const locked = list.filter((t) => !t.unlocked_at);
  const pct = Math.round((got.length / list.length) * 100);
  const card = (t) => `<div class="trophy ${t.unlocked_at ? '' : 'locked'}" data-id="${t.id}"><div class="medal ${t.tier}">${t.icon}</div><b>${esc(t.name)}</b></div>`;

  view.innerHTML = `
    <div class="card trophy-head"><div class="ring" style="--p:${pct}"><b>${pct}%</b></div>
      <div><h1 style="margin:0">Trophies</h1><div class="muted">${icon('trophy')} ${got.length} / ${list.length}</div></div></div>
    ${got.length ? `<div class="trophies">${got.map(card).join('')}</div>` : ''}
    <div class="sec-title"><span>${icon('lock')} Locked</span></div>
    <div class="trophies">${locked.map(card).join('')}</div>`;

  view.onclick = (e) => {
    const el = e.target.closest('.trophy');
    if (!el) return;
    const t = list.find((x) => x.id === el.dataset.id);
    modal(`<div style="text-align:center"><div class="medal ${t.tier}" style="width:96px;height:96px;font-size:3rem">${t.icon}</div>
      <h2>${esc(t.name)}</h2><p class="muted">${esc(t.desc)}</p>
      <p><span class="pill">${esc(t.tier)}</span></p>
      ${t.unlocked_at ? `<p class="green">${icon('circle-check')} ${sqlDate(t.unlocked_at).toLocaleDateString(loc())}</p>${t.activity_id ? `<a class="btn" href="#/activity/${t.activity_id}" data-close>${icon('eye')} Activity</a>` : ''}` : `<p class="muted">${icon('lock')} Locked</p>`}</div>`);
  };
}
