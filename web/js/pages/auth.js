import { api, get, post, setToken, token, setServerUrl, serverUrl, isNative } from '../api.js';
import { state } from '../state.js';
import { $, esc, icon, logo } from '../ui.js';
import { lang, setLang, isGerman } from '../i18n.js';

export async function render(view, { mode, params = [] }) {
  if (mode === 'server') return serverSetup(view);
  if (mode === 'join' && token()) { location.hash = '#/'; return; } // already in: nothing to join

  let info = { name: 'Sport', firstUser: false, inviteRequired: false };
  try { info = await get('/info'); } catch (e) {
    if (isNative()) { view.innerHTML = `<div class="auth card"><p>${icon('wifi-off')} ${esc(e.message)}</p><a class="btn block" href="#/server">${icon('server')} Change server</a></div>`; return; }
  }
  // An invite link (#/join/<ref>): sign-up without the invite code, and you're friends right away.
  let inviter = null;
  const ref = mode === 'join' ? params[0] : null;
  if (ref) { try { inviter = (await get(`/invite/${encodeURIComponent(ref)}`)).inviter; } catch { /* old or wrong link: normal sign-up */ } }
  const register = mode === 'register' || mode === 'join' || info.firstUser;

  view.innerHTML = `
  <div class="auth">
    ${logo(96)}
    <div class="wordmark">${esc(info.name)}</div>
    ${inviter ? `<div class="card invite-banner">${icon('user-plus')}<div><b data-noi18n>${esc(isGerman() ? `${inviter} lädt dich ein` : `${inviter} invited you`)}</b><div class="small muted">${isGerman() ? 'Leg ein Konto an, dann seid ihr direkt befreundet.' : 'Create an account and you two are friends right away.'}</div></div></div>` : ''}
    <p class="muted">${info.firstUser ? 'Create the first account (admin)' : register ? 'Create your account' : 'Welcome back'}</p>
    <form class="card" id="f">
      ${register ? `<label>${icon('smile')} Your name</label><input name="display_name" autocomplete="name" required>` : ''}
      <label>${icon('user-round')} Username</label><input name="username" autocomplete="username" autocapitalize="none" required>
      <label>${icon('lock')} Password</label><input name="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" required>
      ${register && info.inviteRequired && !inviter ? `<label>${icon('star')} Invite code</label><input name="invite" required>` : ''}
      <p class="accent small" id="err"></p>
      <button class="btn primary big block" style="margin-top:6px">${icon(register ? 'plus' : 'log-out')} ${register ? 'Create account' : 'Log in'}</button>
    </form>
    <p style="text-align:center">${info.firstUser ? '' : register ? `<a href="#/login" class="muted">I already have an account</a>` : `<a href="#/register" class="muted">Create an account</a>`}</p>
    ${isNative() ? `<p style="text-align:center" class="small"><a href="#/server" class="muted">${icon('server')} ${esc(serverUrl())}</a></p>` : ''}
    <p style="text-align:center" class="small" data-noi18n><button type="button" class="btn ghost sm" id="langSw">${icon('languages')} ${isGerman() ? 'English' : 'Deutsch'}</button></p>
  </div>`;
  $('#langSw').onclick = () => { setLang(isGerman() ? 'en' : 'de'); location.reload(); };

  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const body = { ...Object.fromEntries(new FormData(e.target)), lang: lang(), ...(inviter ? { ref } : {}) };
    $('#err').textContent = '';
    try {
      const { token } = await post(register ? '/register' : '/login', body);
      setToken(token);
      state.me = null;
      location.hash = '#/';
    } catch (err) { $('#err').textContent = err.message; }
  };
}

function serverSetup(view) {
  view.innerHTML = `
  <div class="auth">
    ${logo(96)}
    <div class="wordmark">Sport</div>
    <p class="muted">${icon('server')} Your server address</p>
    <form class="card" id="f">
      <input name="url" placeholder="http://truenas:30080" value="${esc(serverUrl())}" required autocapitalize="none" inputmode="url">
      <p class="accent small" id="err"></p>
      <button class="btn primary big block" style="margin-top:10px">${icon('chevron-right')} Connect</button>
    </form>
  </div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    let url = new FormData(e.target).get('url').trim();
    if (!/^https?:\/\//.test(url)) url = 'http://' + url;
    $('#err').textContent = 'Connecting…';
    try {
      const res = await fetch(url.replace(/\/+$/, '') + '/api/health');
      const j = await res.json();
      if (!j.ok) throw new Error();
      setServerUrl(url);
      location.hash = '#/login';
    } catch { $('#err').textContent = 'Could not reach a server at that address.'; }
  };
}
