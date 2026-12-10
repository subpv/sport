import { patch, post, setToken, serverUrl, isNative, outbox } from '../api.js';
import { state } from '../state.js';
import { $, esc, icon, avatar, toast, confirmBox } from '../ui.js';

const COLORS = ['#4caf98', '#4f9dff', '#f76707', '#8065ab', '#f2a541', '#e9879a', '#22b8cf', '#a3e635'];

export async function render(view) {
  const me = state.me;
  view.innerHTML = `
    <h1>Settings</h1>
    <form class="card" id="pf">
      <div class="row nowrap" style="margin-bottom:6px"><span id="av">${avatar(me, 56)}</span><div class="grow"><b>@${esc(me.username)}</b>${me.is_admin ? ` <span class="pill">${icon('crown')} admin</span>` : ''}</div></div>
      <label>${icon('user-round')} Name</label><input name="display_name" value="${esc(me.display_name)}" required>
      <label>${icon('smile')} Colour</label><div class="chips" id="colors">${COLORS.map((c) => `<span class="chip ${me.avatar_color === c ? 'on' : ''}" data-c="${c}" style="background:${c};width:36px;height:36px;padding:0;border-width:3px"></span>`).join('')}</div>
      <label>${icon('lock')} New password</label><input name="password" type="password" autocomplete="new-password" placeholder="Leave empty to keep" minlength="6">
      <button class="btn primary block" style="margin-top:14px">${icon('check')} Save</button></form>
    <div class="card">
      <div class="row nowrap">${icon('server', 'muted')}<span class="grow ellipsis small">${esc(serverUrl())}</span>${isNative() ? `<a class="btn sm ghost" href="#/server">${icon('pencil')}</a>` : ''}</div>
      ${outbox().length ? `<div class="row nowrap" style="margin-top:10px">${icon('wifi-off', 'muted')}<span class="small">${outbox().length} waiting to upload</span></div>` : ''}
      <button class="btn ghost block" id="logout" style="margin-top:14px;color:#ff8a65">${icon('log-out')} Log out</button></div>
    <p class="small muted" style="text-align:center">Maps © OpenStreetMap · OpenFreeMap · CARTO · Icons: Lucide</p>`;
  let color = me.avatar_color;
  $('#colors').onclick = (e) => {
    const c = e.target.dataset.c; if (!c) return;
    color = c;
    [...$('#colors').children].forEach((x) => x.classList.toggle('on', x.dataset.c === c));
    $('#av').innerHTML = avatar({ ...me, avatar_color: c }, 56);
  };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await patch('/me', { display_name: f.display_name, password: f.password || undefined, avatar_color: color });
      Object.assign(me, { display_name: f.display_name, avatar_color: color });
      toast('Saved', 'ok');
      e.target.password.value = '';
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#logout').onclick = async () => {
    if (!(await confirmBox('Log out on this device?', 'Log out'))) return;
    await post('/logout').catch(() => {}); setToken(''); state.me = null; location.hash = '#/login';
  };
}
