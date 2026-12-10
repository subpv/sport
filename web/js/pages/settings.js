import { patch, post, setToken, serverUrl, isNative, outbox } from '../api.js';
import { state } from '../state.js';
import { $, esc, toast } from '../ui.js';

const COLORS = ['#3ddc97', '#4f9dff', '#ff7a59', '#c084fc', '#facc15', '#f472b6', '#22d3ee', '#a3e635'];

export async function render(view) {
  const me = state.me;
  view.innerHTML = `
    <h1>⚙️ Settings</h1>
    <form class="card" id="pf"><h3>Profile</h3>
      <label>Display name</label><input name="display_name" value="${esc(me.display_name)}">
      <label>Colour</label><div class="chips" id="colors">${COLORS.map((c) => `<span class="chip ${me.avatar_color === c ? 'on' : ''}" data-c="${c}" style="background:${c};width:34px;height:34px;padding:0"></span>`).join('')}</div>
      <label>New password</label><input name="password" type="password" autocomplete="new-password" placeholder="Leave empty to keep">
      <button class="btn primary" style="margin-top:12px">Save</button></form>
    <div class="card"><h3>App</h3>
      <p class="small muted">Logged in as <b>@${esc(me.username)}</b>${me.is_admin ? ' (admin)' : ''} on <b>${esc(serverUrl())}</b></p>
      ${outbox().length ? `<p class="small">📦 ${outbox().length} activities waiting to upload</p>` : ''}
      <div class="row">${isNative() ? `<a class="btn ghost" href="#/server">Change server</a>` : ''}<button class="btn danger" id="logout">Log out</button></div></div>
    <div class="card small muted">Maps © OpenStreetMap contributors, OpenFreeMap, CARTO. Terrain: Mapzen/AWS terrain tiles.</div>`;
  let color = me.avatar_color;
  $('#colors').onclick = (e) => { const c = e.target.dataset.c; if (!c) return; color = c; [...$('#colors').children].forEach((x) => x.classList.toggle('on', x.dataset.c === c)); };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await patch('/me', { display_name: f.display_name, password: f.password || undefined, avatar_color: color });
      Object.assign(me, { display_name: f.display_name, avatar_color: color });
      toast('Saved ✅');
      e.target.password.value = '';
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#logout').onclick = async () => { await post('/logout').catch(() => {}); setToken(''); state.me = null; location.hash = '#/login'; };
}
