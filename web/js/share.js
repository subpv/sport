import { loc, t, tTitle } from './i18n.js';
// Share an activity like Strava: a picture with the map, the route and the key numbers
// (or the flyover video) to WhatsApp, Element, Signal, Instagram ...
//  - Android app: native share sheet (Share plugin, file sent in chunks)
//  - phone browsers: Web Share API with a file
//  - desktop: download
import { SPORTS, km, duration, paceLabel } from './ui.js';
import ICONS from './icon-data.js';
import { routeCanvas } from './map.js';

const native = () => window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.Share;

const blobToB64 = (blob) => new Promise((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] || '');
  r.onerror = () => bad(r.error);
  r.readAsDataURL(blob);
});

/** Opens the share sheet for a file. Returns 'shared' | 'downloaded' | 'cancelled'. */
export async function shareFile(blob, name, { text = '', title = 'Share' } = {}) {
  const S = native();
  if (S) {
    const CHUNK = 768 * 1024; // keeps each bridge message small, also for long videos
    for (let i = 0, first = true; i < blob.size || first; i += CHUNK, first = false) {
      await S.write({ name, first, data: await blobToB64(blob.slice(i, i + CHUNK)) });
    }
    await S.share({ name, mime: blob.type || 'application/octet-stream', text, title });
    return 'shared';
  }
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return 'downloaded';
}

// ---- share card ------------------------------------------------------------------------------
const W = 540, H = 675, R = 2; // CSS px, drawn at 2x = 1080 × 1350 (fits WhatsApp, Instagram 4:5)
const FONT = '"Inter", system-ui, sans-serif';

function svgImage(svg) {
  return new Promise((ok) => {
    const im = new Image();
    im.onload = () => ok(im); im.onerror = () => ok(null);
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
const iconImg = (name, color, size) => svgImage(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ICONS.zap}</svg>`);
async function logoImg() {
  try { return await svgImage(await (await fetch('icons/logo.svg')).text()); } catch { return null; }
}

/** The numbers that matter for this sport: [[label, value, unit], ...] (max 3). */
export function cardStats(a) {
  const tm = a.moving_s || a.elapsed_s || 0, d = a.distance_m || 0;
  if (a.sport === 'gym') {
    const ex = a.gym?.exercises || [];
    const sets = ex.reduce((n, e) => n + (e.sets || []).filter((s) => s.done !== false).length, 0);
    return [[t('Time'), duration(tm), ''], [t('Exercises'), String(ex.length || '–'), ''], a.volume_kg ? [t('Volume'), Math.round(a.volume_kg).toLocaleString(loc()), 'kg'] : [t('Sets'), String(sets || '–'), '']];
  }
  if (!d) return [[t('Time'), duration(tm), '']];
  const [pv, pu] = splitUnit(paceLabel(a.sport, d, tm));
  return [[t('Distance'), km(d), 'km'], [t('Time'), duration(tm), ''], [t(a.sport === 'ride' ? 'Speed' : 'Pace'), pv, pu]];
}
const splitUnit = (s) => { const m = String(s).match(/^(\S+)\s*(.*)$/); return m ? [m[1], m[2]] : [String(s), '']; };

function rounded(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function fit(g, text, max) {
  let t = String(text);
  while (t.length > 1 && g.measureText(t).width > max) t = t.slice(0, -2);
  return t === String(text) ? t : t.trimEnd() + '…';
}

/** PNG blob of the share card. */
export async function shareCard(a) {
  await Promise.all(['400', '600', '800'].map((w) => document.fonts?.load(`${w} 20px Inter`).catch(() => {})));
  const sp = SPORTS[a.sport] || SPORTS.other;
  const c = document.createElement('canvas'); c.width = W * R; c.height = H * R;
  const g = c.getContext('2d'); g.scale(R, R);
  g.fillStyle = '#0d1016'; g.fillRect(0, 0, W, H);

  // top: map with the route, or a big sport icon
  const MAP_H = 400;
  const route = a.track?.length > 1 ? a.track : a.route?.length > 1 ? a.route : null;
  if (route) {
    const mc = await routeCanvas(route, W, MAP_H, { ratio: R, pad: 44, line: 5 });
    g.drawImage(mc, 0, 0, W, MAP_H);
  } else {
    const bg = g.createRadialGradient(W / 2, MAP_H / 2, 10, W / 2, MAP_H / 2, W * 0.7);
    bg.addColorStop(0, sp.color + '66'); bg.addColorStop(1, '#0d1016');
    g.fillStyle = bg; g.fillRect(0, 0, W, MAP_H);
    const big = await iconImg(sp.icon, '#ffffff', 160);
    if (big) { g.globalAlpha = 0.9; g.drawImage(big, W / 2 - 80, MAP_H / 2 - 90, 160, 160); g.globalAlpha = 1; }
  }
  const fade = g.createLinearGradient(0, MAP_H - 120, 0, MAP_H);
  fade.addColorStop(0, 'rgba(13,16,22,0)'); fade.addColorStop(1, 'rgba(13,16,22,1)');
  g.fillStyle = fade; g.fillRect(0, MAP_H - 120, W, 120);

  // title row: sport badge + title + date
  let y = MAP_H - 10;
  rounded(g, 28, y, 52, 52, 16); g.fillStyle = sp.color + '33'; g.fill();
  const ic = await iconImg(sp.icon, sp.color, 30);
  if (ic) g.drawImage(ic, 39, y + 11, 30, 30);
  g.fillStyle = '#eef1f5'; g.font = `800 26px ${FONT}`; g.textBaseline = 'alphabetic';
  g.fillText(fit(g, tTitle(a.title) || t(sp.label), W - 120), 94, y + 24);
  const when = new Date(a.start_time || Date.now());
  g.fillStyle = '#8b94a5'; g.font = `500 15px ${FONT}`;
  g.fillText(fit(g, [a.user?.display_name, when.toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · '), W - 120), 94, y + 47);

  // stats
  y += 84;
  const stats = cardStats(a), colW = (W - 56) / stats.length;
  stats.forEach(([label, value, unit], i) => {
    const x = 28 + i * colW;
    g.fillStyle = '#8b94a5'; g.font = `700 12px ${FONT}`;
    g.fillText(label.toUpperCase(), x, y);
    g.fillStyle = '#ffffff'; g.font = `800 40px ${FONT}`;
    const v = fit(g, value, colW - 8);
    g.fillText(v, x, y + 46);
    if (unit) { const vw = g.measureText(v).width; g.fillStyle = '#c9d1dc'; g.font = `600 16px ${FONT}`; g.fillText(unit, x + vw + 5, y + 46); }
  });
  if (a.elev_gain_m >= 5 && a.sport !== 'gym') {
    const up = await iconImg('trending-up', '#8b94a5', 16);
    if (up) g.drawImage(up, 28, y + 70, 16, 16);
    g.fillStyle = '#8b94a5'; g.font = `600 14px ${FONT}`;
    g.fillText(`${Math.round(a.elev_gain_m)} ${t('m climb')}`, 50, y + 83);
  }

  // footer: logo + name
  g.fillStyle = '#1b2130'; g.fillRect(28, H - 66, W - 56, 1);
  const lg = await logoImg();
  if (lg) g.drawImage(lg, 28, H - 52, 34, 34);
  g.fillStyle = '#eef1f5'; g.font = `800 19px ${FONT}`;
  g.fillText('Sport', 70, H - 28);
  g.fillStyle = sp.color; g.beginPath(); g.arc(W - 36, H - 35, 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#8b94a5'; g.font = `600 13px ${FONT}`; g.textAlign = 'right';
  g.fillText(t(sp.label), W - 48, H - 30); g.textAlign = 'left';

  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

/** One line to go with the picture. */
export function shareText(a) {
  const st = cardStats(a).map(([, v, u]) => `${v}${u ? ' ' + u : ''}`).join(' · ');
  return `${a.title || ''}: ${st}`;
}

// ---- invite card -----------------------------------------------------------------------------
/** A picture for invites ("Anna invites you to Sport"), shared together with the link. */
export async function inviteCard({ inviter, name = 'Sport', url, de }) {
  await Promise.all(['500', '700', '800'].map((w) => document.fonts?.load(`${w} 20px Inter`).catch(() => {})));
  const IW = 540, IH = 540;
  const c = document.createElement('canvas'); c.width = IW * R; c.height = IH * R;
  const g = c.getContext('2d'); g.scale(R, R);
  g.fillStyle = '#0d1016'; g.fillRect(0, 0, IW, IH);
  const glow = g.createRadialGradient(IW / 2, 150, 10, IW / 2, 150, 300);
  glow.addColorStop(0, '#3ddc9755'); glow.addColorStop(1, '#0d101600');
  g.fillStyle = glow; g.fillRect(0, 0, IW, IH);
  const lg = await logoImg();
  if (lg) g.drawImage(lg, IW / 2 - 56, 60, 112, 112);
  g.textAlign = 'center';
  g.fillStyle = '#ffffff'; g.font = `800 34px ${FONT}`;
  g.fillText(de ? `${inviter} lädt dich ein` : `${inviter} invites you`, IW / 2, 232, IW - 60);
  g.fillStyle = '#c9d1dc'; g.font = `500 18px ${FONT}`;
  g.fillText(de ? `Trainier mit uns bei ${name}` : `Train with us on ${name}`, IW / 2, 266, IW - 60);
  const steps = de ? ['Link öffnen', 'Konto anlegen', 'Ihr seid befreundet'] : ['Open the link', 'Create an account', "You're friends"];
  const icons = await Promise.all(['link', 'user-plus', 'users'].map((n) => iconImg(n, '#3ddc97', 26)));
  const colW = (IW - 60) / 3;
  steps.forEach((s, i) => {
    const x = 30 + colW * i + colW / 2;
    g.fillStyle = '#161b25'; g.beginPath(); g.arc(x, 336, 30, 0, Math.PI * 2); g.fill();
    if (icons[i]) g.drawImage(icons[i], x - 13, 323, 26, 26);
    g.fillStyle = '#eef1f5'; g.font = `700 15px ${FONT}`; g.fillText(s, x, 392, colW - 8);
  });
  g.fillStyle = '#1b2130'; g.fillRect(30, 430, IW - 60, 1);
  g.fillStyle = '#8b94a5'; g.font = `600 15px ${FONT}`;
  g.fillText(String(url).replace(/^https?:\/\//, ''), IW / 2, 478, IW - 60);
  g.textAlign = 'left';
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

/** Copies text; works in the Android WebView too, where the clipboard API can be missing. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;top:0';
  document.body.append(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* nothing else to try */ }
  ta.remove();
  return ok;
}
