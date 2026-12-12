import { get, put, patch, post, del, setToken, serverUrl, token, isNative, outbox, setOutboxUser, clearCache } from '../api.js';
import { state } from '../state.js';
import { checkLive, liveStatus, installedVersion } from '../live.js';
import { testCelebration } from '../celebrate.js';
import { $, $$, esc, icon, avatar, toast, confirmBox, modal, when, sqlDate, time24, parseTime24 } from '../ui.js';
import { LANGS, lang, setLang, isGerman, t } from '../i18n.js';
import { reminderSettings, setReminderSettings, remindersSupported, clearReminders } from '../reminders.js';
import { widgetStatus, pinWidget, clearWidgets } from '../widgets.js';

const COLORS = ['#4caf98', '#4f9dff', '#f76707', '#8065ab', '#f2a541', '#e9879a', '#22b8cf', '#a3e635'];

export async function render(view) {
  const me = state.me;
  view.innerHTML = `
    <h1>Settings</h1>
    <form class="card" id="pf">
      <div class="row nowrap" style="margin-bottom:6px"><label class="av-edit" title="Change profile picture"><span id="av">${avatar(me, 64)}</span><span class="cam">${icon('camera')}</span>
        <input type="file" id="avFile" accept="image/*" hidden></label>
        <div class="grow"><b>@${esc(me.username)}</b>${me.is_admin ? ` <span class="pill">${icon('crown')} admin</span>` : ''}
        <div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn sm ghost" id="avPick">${icon('camera')} Photo</button>
        <button type="button" class="btn sm ghost" id="avDel" ${me.avatar_v ? '' : 'hidden'}>${icon('trash-2')} Remove</button></div></div></div>
      <label>${icon('user-round')} Name</label><input name="display_name" value="${esc(me.display_name)}" required>
      <div id="colorBox" ${me.avatar_v ? 'hidden' : ''}><label>${icon('smile')} Colour</label><div class="chips" id="colors">${COLORS.map((c) => `<span class="chip ${me.avatar_color === c ? 'on' : ''}" data-c="${c}" style="background:${c};width:36px;height:36px;padding:0;border-width:3px"></span>`).join('')}</div></div>
      <label>${icon('lock')} New password</label><input name="password" type="password" autocomplete="new-password" placeholder="Leave empty to keep" minlength="6">
      <button class="btn primary block" style="margin-top:14px">${icon('check')} Save</button></form>
    <div class="card"><label style="margin-top:0">${icon('languages')} Language</label>
      <div class="chips" id="langs" data-noi18n>${LANGS.map(([k, l]) => `<span class="chip ${lang() === k ? 'on' : ''}" data-l="${k}">${l}</span>`).join('')}</div></div>
    ${remindersSupported() ? remindersCard() : ''}
    <div id="widgetCard"></div>
    <div class="card" id="garmin"></div>
    <div class="card" id="strava"></div>
    <div class="card">
      <div class="row nowrap">${icon('server', 'muted')}<span class="grow ellipsis small">${esc(serverUrl())}</span>${isNative() ? `<a class="btn sm ghost" href="#/server">${icon('pencil')}</a>` : ''}</div>
      ${isNative() ? `<div class="row nowrap" style="margin-top:10px">${icon('download', 'muted')}<span class="grow small">App <b id="appVer">…</b><span id="uiVer" class="muted"></span></span><button class="btn sm ghost" id="chkUpd">${icon('refresh-cw')} Check for updates</button></div>
      <p class="small muted" style="margin:6px 0 0">Updates come through the BrochStore (store.maidev.dk)</p>` : ''}
      <div class="row nowrap" style="margin-top:10px">${icon('sparkles', 'muted')}<span class="grow small">Save animation and vibration</span><button class="btn sm ghost" id="testCele">${icon('play')} Test</button></div>
      ${outbox().length ? `<div class="row nowrap" style="margin-top:10px">${icon('wifi-off', 'muted')}<span class="small">${outbox().length} waiting to upload</span></div>` : ''}
      <button class="btn ghost block" id="logout" style="margin-top:14px;color:#ff8a65">${icon('log-out')} Log out</button></div>
    <p class="small muted" style="text-align:center;margin-bottom:4px">Maps © OpenStreetMap · OpenFreeMap · Icons: Lucide</p>
    <p class="small muted" style="text-align:center;margin-top:0;opacity:.7" id="srvVer">${icon('tag')} Sport …</p>`;
  get('/health').then((h) => { if ($('#srvVer')) $('#srvVer').innerHTML = `${icon('tag')} Sport ${esc(h.version || 'dev')} · ${esc(h.commit || '')}`; }).catch(() => {});
  let color = me.avatar_color;
  $('#colors').onclick = (e) => {
    const c = e.target.dataset.c; if (!c) return;
    color = c;
    [...$('#colors').children].forEach((x) => x.classList.toggle('on', x.dataset.c === c));
    $('#av').innerHTML = avatar({ ...me, avatar_color: c }, 64);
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
  const showAvatar = () => {
    $('#av').innerHTML = avatar(me, 64);
    $('#avDel').hidden = !me.avatar_v; $('#colorBox').hidden = !!me.avatar_v;
  };
  $('#avPick').onclick = () => $('#avFile').click();
  $('#avFile').onchange = (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (file) cropModal(file, (v) => { me.avatar_v = v; showAvatar(); });
  };
  $('#avDel').onclick = async () => {
    if (!(await confirmBox('Remove your profile picture?', 'Remove'))) return;
    try { await del('/me/avatar'); me.avatar_v = null; showAvatar(); } catch (err) { toast(err.message, 'error'); }
  };
  $$('#langs .chip').forEach((c) => (c.onclick = async () => {
    if (c.dataset.l === lang()) return;
    setLang(c.dataset.l);
    await patch('/me', { lang: c.dataset.l }).catch(() => {}); // so the coach answers in it
    location.reload();
  }));
  bindReminders();
  widgetCard($('#widgetCard'));
  garminCard($('#garmin'));
  linkCard($('#strava'), 'strava');
  if (isNative()) {
    installedVersion().then((v) => { if ($('#appVer')) $('#appVer').textContent = v || '?'; });
    liveStatus().then((l) => { if (l?.live && $('#uiVer')) $('#uiVer').textContent = ` · ${t('Interface')} ${l.version}`; });
    $('#chkUpd').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      const r = await checkLive(true); // the interface from your server; new APKs come from the BrochStore
      b.disabled = false;
      if (r === 'latest' || r === 'unsupported') toast('You have the newest version', 'ok');
      else if (r === 'needs-app') toast('Install the new app version from the BrochStore', 'error');
      else if (r === 'error') toast('Your server can\'t be reached', 'error');
    };
  }
  $('#testCele').onclick = () => testCelebration(); // made-up numbers, nothing is saved
  $('#logout').onclick = async () => {
    if (!(await confirmBox('Log out on this device?', 'Log out'))) return;
    await post('/logout').catch(() => {}); setToken(''); state.me = null; setOutboxUser(null); clearCache(); clearReminders(); clearWidgets(); location.hash = '#/login';
  };
}

// ---- profile picture: drag to move, slider or pinch/wheel to zoom, saved as a 512 px JPEG ----
export function cropModal(file, onSaved) {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onerror = () => { URL.revokeObjectURL(url); toast('This picture can\'t be opened. Try a JPEG or PNG.', 'error'); };
  img.onload = () => modal(`<h2>${icon('camera')} Profile picture</h2>
    <div class="crop" id="crop"><canvas width="560" height="560"></canvas></div>
    <div class="zoom-row">${icon('minus', 'muted')}<input type="range" id="zoom" min="1" max="4" step="0.01" value="1">${icon('plus', 'muted')}</div>
    <p class="small muted" style="text-align:center;margin:8px 0 0">Drag to move</p>
    <button class="btn primary big block" style="margin-top:14px" id="cropSave">${icon('check')} Use this picture</button>`, {
    onClose: () => URL.revokeObjectURL(url),
    onMount: (m, close) => {
      const cv = $('canvas', m), ctx = cv.getContext('2d'), S = cv.width;
      const base = Math.max(S / img.naturalWidth, S / img.naturalHeight); // cover the square
      let zoom = 1, cx = img.naturalWidth / 2, cy = img.naturalHeight / 2; // image point at the centre
      const clamp = () => {
        const half = S / 2 / (base * zoom);
        cx = Math.min(Math.max(cx, half), img.naturalWidth - half);
        cy = Math.min(Math.max(cy, half), img.naturalHeight - half);
      };
      const draw = (c = ctx, size = S) => {
        const k = (base * zoom * size) / S;
        c.fillStyle = '#000'; c.fillRect(0, 0, size, size);
        c.drawImage(img, size / 2 - cx * k, size / 2 - cy * k, img.naturalWidth * k, img.naturalHeight * k);
      };
      const setZoom = (z) => { zoom = Math.min(4, Math.max(1, z)); $('#zoom', m).value = zoom; clamp(); draw(); };
      draw();
      $('#zoom', m).oninput = (e) => setZoom(Number(e.target.value));
      const box = $('#crop', m), pts = new Map();
      let pinch = 0;
      box.addEventListener('pointerdown', (e) => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
      box.addEventListener('pointermove', (e) => {
        const prev = pts.get(e.pointerId); if (!prev) return;
        const scale = (base * zoom * box.clientWidth) / S; // screen px per image px
        if (pts.size === 1) { cx -= (e.clientX - prev[0]) / scale; cy -= (e.clientY - prev[1]) / scale; }
        pts.set(e.pointerId, [e.clientX, e.clientY]);
        if (pts.size === 2) {
          const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (pinch) setZoom(zoom * (d / pinch));
          pinch = d;
        }
        clamp(); draw();
      });
      const up = (e) => { pts.delete(e.pointerId); pinch = 0; };
      box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
      box.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
      $('#cropSave', m).onclick = async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try {
          const out = document.createElement('canvas'); out.width = out.height = 512;
          draw(out.getContext('2d'), 512);
          const blob = await new Promise((ok) => out.toBlob(ok, 'image/jpeg', 0.88));
          const r = await fetch(`${serverUrl()}/api/me/avatar`, { method: 'PUT', headers: { authorization: `Bearer ${token()}`, 'content-type': 'image/jpeg' }, body: blob });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error || 'Upload failed');
          onSaved(j.avatar_v); close(); toast('Profile picture saved', 'ok');
        } catch (err) { toast(err.message, 'error'); b.disabled = false; }
      };
    },
  });
  img.src = url;
}

// ---- Garmin Connect / Strava --------------------------------------------------------------------
const PROVIDERS = {
  garmin: { name: 'Garmin', icon: 'watch', bg: '#1d2a3a', fg: '#4f9dff', who: (st) => st.garmin_user, blurb: 'Auto-import from your watch', connect: (el) => linkModal(el) },
  strava: { name: 'Strava', icon: 'route', bg: '#3a2116', fg: '#fc4c02', who: (st) => st.athlete, blurb: 'Import your Strava activities', connect: (el) => stravaModal(el) },
};
const DAY_CHOICES = [[0, 'None'], [7, '7 days'], [30, '30 days'], [365, '1 year'], [-1, 'All']];
const dayChips = (sel) => DAY_CHOICES.map(([d, l]) => `<span class="chip ${d === sel ? 'on' : ''}" data-d="${d}">${l}</span>`).join('');
const autoSwitch = (on, id = 'auto') => `<label class="switch-row"><span>${icon('refresh-cw')} Keep syncing new activities</span>
  <input type="checkbox" class="switch" id="${id}" ${on ? 'checked' : ''}></label>`;

async function linkCard(el, kind, st = null) {
  const P = PROVIDERS[kind];
  try { st = st || await get('/' + kind); } catch { el.remove(); return; }
  const head = (right = '', sub = null) => `<div class="row nowrap"><span class="badge" style="background:${P.bg};color:${P.fg};width:44px;height:44px">${icon(P.icon)}</span>
    <div class="grow"><b>${P.name}</b><div class="small muted">${sub ?? (st.linked ? esc(P.who(st) || 'Connected') : P.blurb)}</div></div>${right}</div>`;
  if (st.configured === false) {
    el.innerHTML = head(`<button class="icon-btn" id="lkInfo" title="How to set up">${icon('info')}</button>`, 'Not set up on this server yet');
    $('#lkInfo', el).onclick = () => modal(`<h2>${icon(P.icon)} ${P.name}</h2>
      <p data-noi18n>${isGerman()
        ? 'Wer den Server betreibt, legt einmal eine kostenlose Strava-API-App an unter <b>strava.com/settings/api</b> und trägt deren Client-ID und Secret in den Server-Einstellungen ein'
        : 'The server owner creates a free Strava API app once at <b>strava.com/settings/api</b>, then puts its Client ID and Secret in the server settings'}
      (<code>STRAVA_CLIENT_ID</code>, <code>STRAVA_CLIENT_SECRET</code>). ${isGerman() ? 'Die Schritte stehen in der TrueNAS-Anleitung.' : 'Steps are in the TrueNAS guide.'}</p>`);
    return;
  }
  if (!st.linked) {
    el.innerHTML = head(`<button class="btn primary sm" id="lkGo">${icon('plus')} Connect</button>`);
    $('#lkGo', el).onclick = () => P.connect(el);
    return;
  }
  const paused = st.status === 'limited';
  const bad = !['ok', 'limited'].includes(st.status) && !st.syncing;
  clearTimeout(el._poll);
  // imports run in the background: show the count growing until done
  if (st.syncing) el._poll = setTimeout(() => { if (el.isConnected) linkCard(el, kind); }, 4000);
  const what = st.syncing ? `<span class="spinner sm"></span> Importing…`
    : paused ? `${icon('clock')} Paused by ${P.name}'s limit, continues soon`
    : bad ? `${icon('triangle-alert')} ${st.status === 'relink' ? 'Login expired' : 'Sync failed'}`
    : st.auto ? `${icon('circle-check')} Syncing${st.autoMinutes ? ` every ${st.autoMinutes} min` : ''}`
    : `${icon('circle-check')} Imported once`;
  el.innerHTML = head(`<button class="icon-btn" id="lkSync" title="Sync now">${icon('refresh-cw')}</button><button class="icon-btn" id="lkOff" title="Disconnect">${icon('trash-2')}</button>`)
    + `<div class="row small muted" style="margin-top:10px;gap:14px">
        <span class="row nowrap" style="gap:4px">${what}</span>
        ${st.last_sync ? `<span class="row nowrap" style="gap:4px">${icon('history')} ${when(sqlDate(st.last_sync))}</span>` : ''}
        <span class="row nowrap" style="gap:4px">${icon('download')} ${st.imported || 0}</span></div>
      ${bad && st.error ? `<p class="small" style="color:#ff6b70;margin:8px 0 0">${esc(st.error)}</p>` : ''}
      ${st.status === 'relink' ? `<button class="btn primary block" id="lkRe" style="margin-top:10px">${icon(P.icon)} Connect again</button>` : ''}
      <div style="margin-top:10px">${autoSwitch(st.auto, 'lkAuto')}</div>`;
  $('#lkRe', el)?.addEventListener('click', () => P.connect(el));
  $('#lkAuto', el).onchange = async (e) => {
    try { linkCard(el, kind, await put('/' + kind, { auto: e.target.checked })); toast(e.target.checked ? 'Auto-sync on' : 'Auto-sync off: only “Sync now” imports', 'ok'); }
    catch (err) { toast(err.message, 'error'); linkCard(el, kind); }
  };
  $('#lkSync', el).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.classList.add('spin');
    try {
      const r = await post(`/${kind}/sync`);
      toast(r.running || r.busy ? 'Importing in the background' : r.imported ? `${r.imported} new from ${P.name}` : 'Up to date', 'ok');
      linkCard(el, kind, r.status);
    } catch (err) { toast(err.message, 'error'); linkCard(el, kind); }
  };
  $('#lkOff', el).onclick = async () => {
    if (!(await confirmBox(`Disconnect ${P.name}? Imported activities stay.`, 'Disconnect'))) return;
    linkCard(el, kind, await del('/' + kind));
  };
}
const garminCard = (el, st) => linkCard(el, 'garmin', st);

function stravaModal(el) {
  let days = 30;
  modal(`<h2>${icon('route')} Strava</h2>
    <label>${icon('history')} Import past</label>
    <div class="chips" id="sDays">${dayChips(days)}</div>
    <p class="small muted" id="sAllNote" style="margin:10px 0 0" hidden>${icon('clock')} Strava allows about 100 activities per 15 minutes, so a long history comes in over a few hours. It carries on by itself.</p>
    <div style="margin-top:14px">${autoSwitch(true, 'sAuto')}</div>
    <p class="small muted" style="margin:12px 0 0">${icon('lock')} You log in on Strava's own page. Sport only gets read access to your activities.</p>
    <button class="btn big block" style="margin-top:14px;background:#fc4c02;color:#fff" id="sGo">${icon('route')} Continue to Strava</button>
    <p class="small" id="sErr" style="color:#ff6b70"></p>`, {
    onMount: (m) => {
      $('#sDays', m).onclick = (e) => { const c = e.target.closest('.chip'); if (!c) return; days = Number(c.dataset.d); [...$('#sDays', m).children].forEach((x) => x.classList.toggle('on', x === c)); $('#sAllNote', m).hidden = days >= 0 && days < 365; };
      $('#sGo', m).onclick = async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try {
          const { url } = await post('/strava/connect', { days, auto: $('#sAuto', m).checked, web: !isNative() });
          if (isNative()) {
            // opens in the phone's browser; when you come back, the card refreshes
            const back = () => { if (document.visibilityState === 'visible' && el.isConnected) { linkCard(el, 'strava'); } };
            document.addEventListener('visibilitychange', back);
            setTimeout(() => document.removeEventListener('visibilitychange', back), 15 * 60000);
          }
          location.href = url;
        } catch (err) { $('#sErr', m).textContent = err.message; b.disabled = false; }
      };
    },
  });
}

function linkModal(el) {
  let days = 7;
  modal(`<h2>${icon('watch')} Garmin Connect</h2>
    <form id="gf">
      <label>${icon('user-round')} Garmin email</label><input name="email" type="email" autocomplete="username" required>
      <label>${icon('lock')} Password</label><input name="password" type="password" autocomplete="current-password" required>
      <label>${icon('history')} Import past</label>
      <div class="chips" id="gDays">${dayChips(days)}</div>
      <p class="small muted" id="gAllNote" style="margin:10px 0 0" hidden>${icon('clock')} Imports your whole history in the background. Years of activities can take a while.</p>
      <div style="margin-top:14px">${autoSwitch(true, 'gAuto')}</div>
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
          const r = await post('/garmin/link', { email: f.email, password: f.password, days, auto: $('#gAuto', m).checked });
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

// ---- home-screen widgets (Android app) ---------------------------------------
async function widgetCard(el) {
  const s = await widgetStatus();
  if (!s || !el) return; // web, or an app version without widgets
  const how = 'Long-press your home screen, tap Widgets and pick Sport.';
  el.innerHTML = `<div class="card widget-card"><label style="margin-top:0">${icon('layout-grid')} Home-screen widgets</label>
    <p class="small muted" style="margin:0 0 10px">${s.placed ? 'Your widgets update every half hour and whenever you open the app.' : 'See your streak and next session without opening the app.'}</p>
    ${s.canPin ? `<div class="row" style="gap:8px">
      <button class="btn grow" data-pin="streak">${icon('flame')} Streak <small class="muted">2×2</small></button>
      <button class="btn grow" data-pin="week">${icon('calendar-days')} Week <small class="muted">4×2</small></button>
    </div>` : `<p class="small muted" style="margin:0">${how}</p>`}
  </div>`;
  el.querySelectorAll('[data-pin]').forEach((b) => (b.onclick = async () => {
    try { if (!(await pinWidget(b.dataset.pin))) toast(how); } catch { toast(how); }
  }));
}

// ---- reminders (Android app) ----------------------------------------------
function remindersCard() {
  const r = reminderSettings();
  const row = (k, ic, label, hint) => `<label class="switch-row rem-row"><span>${icon(ic)}<div><b>${label}</b><small class="muted">${hint}</small></div></span>
    <input type="checkbox" class="switch" data-rem="${k}" ${r[k] ? 'checked' : ''}></label>`;
  return `<div class="card rem-card"><label style="margin-top:0">${icon('bell')} Reminders</label>
    ${row('coach', 'sparkles', 'Coach sessions', 'On days with a planned session')}
    <div class="rem-time ${r.coach ? '' : 'hidden'}" id="remTimeRow"><span class="small muted">${icon('clock')} Time of day</span>${time24('id="remTime"', r.coachTime)}</div>
    ${row('streak', 'flame', 'Week streak', 'When you still need workouts this week')}
    ${row('weather', 'umbrella', 'Rain warnings', 'The evening before a rainy outdoor session')}
  </div>`;
}
function bindReminders() {
  if (!remindersSupported()) return;
  document.querySelectorAll('[data-rem]').forEach((c) => (c.onchange = () => {
    setReminderSettings({ [c.dataset.rem]: c.checked });
    if (c.dataset.rem === 'coach') document.getElementById('remTimeRow').classList.toggle('hidden', !c.checked);
  }));
  const t = document.getElementById('remTime');
  t.onchange = () => { const v = parseTime24(t.value); if (v) { t.value = v; setReminderSettings({ coachTime: v }); toast('Saved', 'ok'); } else toast('Enter a time like 18:00', 'error'); };
}
