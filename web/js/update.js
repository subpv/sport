// One-tap Android updates. Your server carries the newest APK (baked into the image by CI);
// the app compares versions and, after one tap, downloads it and opens Android's installer.
// The desktop app needs none of this: it loads the interface from the server, so it's always current.
import { isNative, serverUrl } from './api.js';
import { icon, esc, toast } from './ui.js';

const SKIP = 'sport.skipUpdate';
let lastCheck = 0, banner = null, busy = false;

const parts = (v) => String(v || '').replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
export function isNewer(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

const plugins = () => window.Capacitor?.Plugins || {};
const installer = () => plugins().Installer || window.Capacitor?.registerPlugin?.('Installer');

export async function installedVersion() {
  try { return (await plugins().App?.getInfo?.())?.version || null; } catch { return null; }
}

/** Returns 'newer' | 'latest' | 'error' | 'unsupported'. Manual checks also show "skipped" versions. */
export async function checkForUpdate(manual = false) {
  if (!isNative() || !serverUrl()) return 'unsupported';
  lastCheck = Date.now();
  try {
    const mine = await installedVersion();
    const r = await fetch(`${serverUrl()}/app/latest.json`, { cache: 'no-store' });
    if (!r.ok) return 'error';
    const latest = await r.json();
    if (!mine || !isNewer(latest.version, mine)) return 'latest';
    if (manual || localStorage.getItem(SKIP) !== latest.version) showBanner(latest, mine);
    return 'newer';
  } catch { return 'error'; }
}

function showBanner(latest, mine) {
  banner?.remove();
  banner = document.createElement('div');
  banner.className = 'update-banner';
  banner.innerHTML = `
    <span class="badge" style="--c:var(--accent);width:42px;height:42px">${icon('download')}</span>
    <div class="grow"><b>New version</b><div class="small muted">${esc(mine)} ${icon('chevron-right')} ${esc(latest.version)}${latest.notes ? ` · ${esc(latest.notes)}` : ''}</div>
      <div class="update-bar hidden"><i></i></div></div>
    <button class="btn primary sm" data-go>${icon('download')} Update</button>
    <button class="icon-btn" data-x title="Later">${icon('x')}</button>`;
  document.body.append(banner);
  banner.querySelector('[data-x]').onclick = () => { localStorage.setItem(SKIP, latest.version); banner.remove(); banner = null; };
  banner.querySelector('[data-go]').onclick = () => install(`${serverUrl()}${latest.apk || '/app/sport.apk'}`);
}

async function install(url) {
  const I = installer();
  if (!I || busy) { if (!I) toast('Update needs the newest app: download it once from your server', 'error'); return; }
  busy = true;
  const go = banner.querySelector('[data-go]'), bar = banner.querySelector('.update-bar'), fill = bar.querySelector('i');
  go.disabled = true; go.innerHTML = '<span class="spinner"></span>';
  bar.classList.remove('hidden'); fill.style.width = '0%';
  const h = await I.addListener?.('progress', (e) => { fill.style.width = `${Math.max(3, e.percent)}%`; });
  try {
    const r = await I.install({ url });
    if (r?.needsPermission) toast('Allow Sport to install updates, then tap Update again');
    else { fill.style.width = '100%'; toast('Installing… confirm in Android\'s installer', 'ok'); }
  } catch (e) {
    toast(`Update failed: ${e.message || e}`, 'error');
  } finally {
    busy = false; h?.remove?.();
    go.disabled = false; go.innerHTML = `${icon('download')} Update`;
    setTimeout(() => bar.classList.add('hidden'), 1500);
  }
}

/** Check at start and whenever the app comes back to the foreground (at most every 30 min). */
export function startUpdateChecks() {
  if (!isNative()) return;
  setTimeout(() => checkForUpdate(false), 4000);
  plugins().App?.addListener?.('resume', () => { if (Date.now() - lastCheck > 30 * 60000) checkForUpdate(false); });
}
