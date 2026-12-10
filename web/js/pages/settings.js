import { get, patch, post, del, setToken, serverUrl, isNative, outbox } from '../api.js';
import { state } from '../state.js';
import { checkForUpdate, installedVersion } from '../update.js';
import { $, esc, icon, avatar, toast, confirmBox, modal, when, sqlDate } from '../ui.js';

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
    <div class="card" id="garmin"></div>
    <div class="card">
      <div class="row nowrap">${icon('server', 'muted')}<span class="grow ellipsis small">${esc(serverUrl())}</span>${isNative() ? `<a class="btn sm ghost" href="#/server">${icon('pencil')}</a>` : ''}</div>
      ${isNative() ? `<div class="row nowrap" style="margin-top:10px">${icon('download', 'muted')}<span class="grow small">App <b id="appVer">…</b></span><button class="btn sm ghost" id="chkUpd">${icon('refresh-cw')} Check for updates</button></div>` : ''}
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
  garminCard($('#garmin'));
  if (isNative()) {
    installedVersion().then((v) => { if ($('#appVer')) $('#appVer').textContent = v || '?'; });
    $('#chkUpd').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      const r = await checkForUpdate(true);
      b.disabled = false;
      if (r === 'latest') toast('You have the newest version', 'ok');
      else if (r === 'error') toast('Your server has no app update yet', 'error');
    };
  }
  $('#logout').onclick = async () => {
    if (!(await confirmBox('Log out on this device?', 'Log out'))) return;
    await post('/logout').catch(() => {}); setToken(''); state.me = null; location.hash = '#/login';
  };
}

// ---- Garmin Connect ---------------------------------------------------------------------------
async function garminCard(el, st = null) {
  try { st = st || await get('/garmin'); } catch { el.remove(); return; }
  const head = (right = '') => `<div class="row nowrap"><span class="badge" style="background:#1d2a3a;color:#4f9dff;width:44px;height:44px">${icon('watch')}</span>
    <div class="grow"><b>Garmin</b><div class="small muted">${st.linked ? esc(st.garmin_user || 'Connected') : 'Auto-import from your watch'}</div></div>${right}</div>`;
  if (!st.linked) {
    el.innerHTML = head(`<button class="btn primary sm" id="gLink">${icon('plus')} Connect</button>`);
    $('#gLink', el).onclick = () => linkModal(el);
    return;
  }
  const bad = st.status !== 'ok' && !st.syncing;
  // a history import runs in the background: show the count growing until it's done
  clearTimeout(el._poll);
  if (st.syncing) el._poll = setTimeout(() => { if (el.isConnected) garminCard(el); }, 4000);
  el.innerHTML = head(`<button class="icon-btn" id="gSync" title="Sync now">${icon('refresh-cw')}</button><button class="icon-btn" id="gOff" title="Disconnect">${icon('trash-2')}</button>`)
    + `<div class="row small muted" style="margin-top:10px;gap:14px">
        <span class="row nowrap" style="gap:4px">${st.syncing ? `<span class="spinner sm"></span> Importing…` : `${icon(bad ? 'triangle-alert' : 'circle-check')} ${st.status === 'relink' ? 'Login expired' : bad ? 'Sync failed' : 'Syncing'}${st.autoMinutes && !bad ? ` every ${st.autoMinutes} min` : ''}`}</span>
        ${st.last_sync ? `<span class="row nowrap" style="gap:4px">${icon('history')} ${when(sqlDate(st.last_sync))}</span>` : ''}
        <span class="row nowrap" style="gap:4px">${icon('download')} ${st.imported || 0}</span></div>
      ${bad && st.error ? `<p class="small" style="color:#ff6b70;margin:8px 0 0">${esc(st.error)}</p>` : ''}
      ${st.status === 'relink' ? `<button class="btn primary block" id="gRe" style="margin-top:10px">${icon('watch')} Connect again</button>` : ''}`;
  $('#gRe', el)?.addEventListener('click', () => linkModal(el));
  $('#gSync', el).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.classList.add('spin');
    try {
      const r = await post('/garmin/sync');
      toast(r.running || r.busy ? 'Importing in the background' : r.imported ? `${r.imported} new from Garmin` : 'Up to date', 'ok');
      garminCard(el, r.status);
    } catch (err) { toast(err.message, 'error'); garminCard(el); }
  };
  $('#gOff', el).onclick = async () => {
    if (!(await confirmBox('Disconnect Garmin? Imported activities stay.', 'Disconnect'))) return;
    garminCard(el, await del('/garmin'));
  };
}

function linkModal(el) {
  let days = 7;
  modal(`<h2>${icon('watch')} Garmin Connect</h2>
    <form id="gf">
      <label>${icon('user-round')} Garmin email</label><input name="email" type="email" autocomplete="username" required>
      <label>${icon('lock')} Password</label><input name="password" type="password" autocomplete="current-password" required>
      <label>${icon('history')} Import past</label>
      <div class="chips" id="gDays">${[[0, 'None'], [7, '7 days'], [30, '30 days'], [365, '1 year'], [-1, 'All']].map(([d, l]) => `<span class="chip ${d === days ? 'on' : ''}" data-d="${d}">${l}</span>`).join('')}</div>
      <p class="small muted" id="gAllNote" style="margin:10px 0 0" hidden>${icon('clock')} Imports your whole history in the background. Years of activities can take a while.</p>
      <p class="small muted" style="margin:12px 0 0">${icon('lock')} Your password is only used once to log in. The server keeps Garmin's login token, encrypted.</p>
      <button class="btn primary big block" style="margin-top:14px" id="gGo">${icon('watch')} Connect</button>
    </form>
    <form id="gm" hidden>
      <p>${icon('lock')} Garmin sent you a verification code.</p>
      <input name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="123456" required style="font-size:1.4rem;text-align:center;letter-spacing:4px">
      <button class="btn primary big block" style="margin-top:14px">${icon('check')} Verify</button>
    </form>
    <p class="small" id="gErr" style="color:#ff6b70"></p>`, {
    onMount: (m, close) => {
      const busy = (b, on) => { b.disabled = on; if (on) b.dataset.html = b.innerHTML, b.innerHTML = '<span class="spinner"></span>'; else if (b.dataset.html) b.innerHTML = b.dataset.html; };
      const done = (r) => { close(); toast(r.running ? 'Garmin connected, importing your history' : r.imported ? `Garmin connected: ${r.imported} imported` : 'Garmin connected', 'ok'); garminCard(el, r.status); };
      $('#gDays', m).onclick = (e) => { const c = e.target.closest('.chip'); if (!c) return; days = Number(c.dataset.d); [...$('#gDays', m).children].forEach((x) => x.classList.toggle('on', x === c)); $('#gAllNote', m).hidden = days >= 0 && days < 365; };
      $('#gf', m).onsubmit = async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        const b = $('#gGo', m); busy(b, true); $('#gErr', m).textContent = '';
        try {
          const r = await post('/garmin/link', { email: f.email, password: f.password, days });
          e.target.password.value = '';
          if (r.mfa) { $('#gf', m).hidden = true; $('#gm', m).hidden = false; $('#gm input', m).focus(); return; }
          done(r);
        } catch (err) { $('#gErr', m).textContent = err.message; } finally { busy(b, false); }
      };
      $('#gm', m).onsubmit = async (e) => {
        e.preventDefault();
        const b = $('#gm button', m); busy(b, true); $('#gErr', m).textContent = '';
        try { done(await post('/garmin/mfa', { code: e.target.code.value })); }
        catch (err) { $('#gErr', m).textContent = err.message; } finally { busy(b, false); }
      };
    },
  });
}
