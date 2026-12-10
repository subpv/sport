import { api, get, post, setToken, setServerUrl, serverUrl, isNative } from '../api.js';
import { state } from '../state.js';
import { $, esc } from '../ui.js';

export async function render(view, { mode }) {
  if (mode === 'server') return serverSetup(view);

  let info = { name: 'Sport', firstUser: false, inviteRequired: false };
  try { info = await get('/info'); } catch (e) {
    if (isNative()) { view.innerHTML = `<div class="auth card"><p>⚠️ ${esc(e.message)}</p><a class="btn block" href="#/server">Change server</a></div>`; return; }
  }
  const register = mode === 'register' || info.firstUser;

  view.innerHTML = `
  <div class="auth">
    <img class="logo" src="icons/icon.svg" alt="">
    <h1>${esc(info.name)}</h1>
    <p class="muted" style="text-align:center">${info.firstUser ? 'Create the first account. You will be the admin.' : register ? 'Create your account' : 'Welcome back'}</p>
    <form class="card" id="f">
      ${register ? `<label>Your name</label><input name="display_name" autocomplete="name" required>` : ''}
      <label>Username</label><input name="username" autocomplete="username" autocapitalize="none" required>
      <label>Password</label><input name="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" required>
      ${register && info.inviteRequired ? `<label>Invite code</label><input name="invite" required>` : ''}
      <p class="error-text accent small" id="err"></p>
      <button class="btn primary block" style="margin-top:10px">${register ? 'Create account' : 'Log in'}</button>
    </form>
    <p style="text-align:center">${info.firstUser ? '' : register ? `<a href="#/login" class="muted">I already have an account</a>` : `<a href="#/register" class="muted">Create an account</a>`}</p>
    ${isNative() ? `<p style="text-align:center" class="small"><a href="#/server" class="muted">Server: ${esc(serverUrl())}</a></p>` : ''}
  </div>`;

  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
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
    <img class="logo" src="icons/icon.svg" alt="">
    <h1>Connect to your server</h1>
    <p class="muted" style="text-align:center">Enter the address of your server, e.g. <code>http://truenas.local:30080</code> or your Tailscale address.</p>
    <form class="card" id="f">
      <label>Server address</label>
      <input name="url" type="url" placeholder="http://192.168.1.10:30080" value="${esc(serverUrl())}" required autocapitalize="none">
      <p class="accent small" id="err"></p>
      <button class="btn primary block" style="margin-top:10px">Connect</button>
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
