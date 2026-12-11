import { loc, isGerman } from '../i18n.js';
import { get } from '../api.js';
import { state } from '../state.js';
import { esc, icon, modal, sqlDate, duration } from '../ui.js';

export async function render(view, { params }) {
  const userId = params[0] ? Number(params[0]) : state.me.id;
  const list = await get(`/trophies?user=${userId}`);
  const got = list.filter((t) => t.unlocked_at).sort((a, b) => b.unlocked_at.localeCompare(a.unlocked_at));
  // closest to done first
  const locked = list.filter((t) => !t.unlocked_at).sort((a, b) => (b.progress?.pct ?? -1) - (a.progress?.pct ?? -1));
  const pct = Math.round((got.length / list.length) * 100);
  const card = (t) => {
    const p = !t.unlocked_at && t.progress;
    return `<div class="trophy ${t.unlocked_at ? '' : 'locked'} ${p?.pct ? 'going' : ''}" data-id="${t.id}">
      <div class="medal-wrap">${p ? ring(p.pct) : ''}<div class="medal ${t.tier}">${t.icon}</div></div>
      <b>${esc(t.name)}</b>${p ? `<small class="prog-text" data-noi18n>${progressText(p, true)}</small>` : ''}</div>`;
  };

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
      ${!t.unlocked_at && t.progress ? `<div class="prog-bar"><div style="width:${t.progress.pct}%"></div></div><p class="prog-text" data-noi18n>${progressText(t.progress)} · ${t.progress.pct} %</p>` : ''}
      ${t.unlocked_at ? `<p class="green">${icon('circle-check')} ${sqlDate(t.unlocked_at).toLocaleDateString(loc())}</p>${t.activity_id ? `<a class="btn" href="#/activity/${t.activity_id}" data-close>${icon('eye')} Activity</a>` : ''}` : `<p class="muted">${icon('lock')} Locked</p>`}</div>`);
  };
}

/** Orange ring around a locked trophy, filled as far as you are (25 of 50 km = half). */
const ring = (pct) => `<svg class="prog-ring" viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="35"/><circle class="fg" cx="38" cy="38" r="35" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 38 38)"/></svg>`;

const num = (v) => Number(v).toLocaleString(loc(), { maximumFractionDigits: 1 });
function progressText(p, short = false) {
  const de = isGerman();
  if (p.unit === 'time') return p.value ? `${duration(p.value)} → ${duration(p.goal)}` : (de ? 'Noch keine Zeit' : 'No time yet');
  if (p.unit === 'duration') return `${duration(p.value)} / ${duration(p.goal)}`;
  const unit = p.unit === 'weeks' ? (short ? (de ? 'Wo.' : 'wk') : de ? 'Wochen' : 'weeks') : p.unit;
  return `${num(p.value)} / ${num(p.goal)}${unit ? ` ${unit}` : ''}`;
}
