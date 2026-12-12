// Live updates of the interface: when your server has a newer web UI than the app, the app downloads just
// the files that changed and uses them from the next start, or right away after a tap on "Reload".
// Native parts (GPS, widgets, sharing) still need a new APK, which the BrochStore installs. See LiveUpdatePlugin.java.
import { isNative, serverUrl } from './api.js';
import { icon, esc, toast } from './ui.js';

const LU = () => window.Capacitor?.Plugins?.LiveUpdate;
let lastCheck = 0, banner = null;

/** The installed APK's version (versionName), or null outside the Android app. */
export async function installedVersion() {
  try { return (await window.Capacitor?.Plugins?.App?.getInfo?.())?.version || null; } catch { return null; }
}

export async function liveStatus() {
  try { return LU() ? await LU().status() : null; } catch { return null; }
}

/** Returns the plugin's state: 'ready' | 'latest' | 'needs-app' | 'failed' | 'unsupported' | 'busy' | 'error'. */
export async function checkLive(manual = false) {
  if (!isNative() || !LU() || !serverUrl()) return 'unsupported';
  lastCheck = Date.now();
  try {
    const r = await LU().check({ server: serverUrl() });
    if (r.state === 'ready' && (manual || !/^#\/record/.test(location.hash))) showBanner(r.version);
    return r.state;
  } catch { return 'error'; }
}

function showBanner(version) {
  banner?.remove();
  banner = document.createElement('div');
  banner.className = 'update-banner';
  banner.innerHTML = `
    <span class="badge" style="--c:var(--accent);width:42px;height:42px">${icon('sparkles')}</span>
    <div class="grow"><b>New version ready</b><div class="small muted">${esc(version)} · loads on the next start</div></div>
    <button class="btn primary sm" data-go>${icon('refresh-cw')} Reload</button>
    <button class="icon-btn" data-x title="Later">${icon('x')}</button>`;
  document.body.append(banner);
  banner.querySelector('[data-x]').onclick = () => { banner.remove(); banner = null; };
  banner.querySelector('[data-go]').onclick = async () => {
    banner.querySelector('[data-go]').innerHTML = '<span class="spinner"></span>';
    try { await LU().apply(); } catch (e) { toast(e.message || String(e), 'error'); }
  };
}

/** After the first page is drawn: tell the app this version works, then look for a newer one. */
export async function startLiveUpdates() {
  if (!isNative() || !LU()) return;
  try {
    const r = await LU().confirm();
    if (r?.updated) toast(`Sport updated to ${r.updated}`, 'ok');
  } catch { /* old app */ }
  setTimeout(() => checkLive(false), 6000);
  window.Capacitor?.Plugins?.App?.addListener?.('resume', () => { if (Date.now() - lastCheck > 30 * 60000) checkLive(false); });
}
