import { t } from './i18n.js';
import { state } from './state.js';
// GPS tracking. In the Android app we use the background-geolocation plugin, which runs a
// foreground service so tracking continues with the screen off. In a browser we fall back to
// navigator.geolocation + a screen wake lock (keep the screen on while recording).

const MAX_SPEED = { run: 12, walk: 6, hike: 6, ride: 30, other: 40 }; // m/s, rejects GPS jumps
// Saved per account, so someone else logging in on this phone never sees (or saves) your run.
function storeKey() {
  const key = `recording:${state.me?.id ?? 'anon'}`;
  const legacy = state.me && localStorage.getItem('recording'); // old versions: one per device
  if (legacy) { if (!localStorage.getItem(key)) localStorage.setItem(key, legacy); localStorage.removeItem('recording'); }
  return key;
}

const R = 6371008.8, rad = (d) => (d * Math.PI) / 180;
export const dist = (a, b) => { const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]); const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(s))); };

function nativePlugin() {
  const C = window.Capacitor;
  if (!C?.isNativePlatform?.()) return null;
  try { return C.registerPlugin ? C.registerPlugin('BackgroundGeolocation') : C.Plugins?.BackgroundGeolocation; } catch { return C.Plugins?.BackgroundGeolocation || null; }
}

/** The recording currently tracking GPS. It keeps going while you look at other pages. */
let active = null;

export class Recorder {
  /** gps: false for stopwatch sports (swim, workout, ...): same saved state, no location. */
  constructor(sport, onUpdate, { gps = true } = {}) {
    this.sport = sport;
    this.onUpdate = onUpdate;
    this.gps = gps;
    const saved = Recorder.saved();
    if (saved && saved.sport === sport) {
      Object.assign(this, saved); // resume after leaving the screen or an app restart
      // GPS was off in between: start a new segment so no straight line is drawn across the gap
      if (gps && saved.startedAt && !saved.paused && saved.track.length) this.seg++;
    } else Object.assign(this, { startedAt: null, track: [], seg: 0, distance: 0, paused: false, pausedTotal: 0, pausedAt: null, planSessionId: null });
    this.watchId = null; this.native = null; this.wakeLock = null; this.lastFix = null; this.accuracy = null;
  }

  /** The live recorder for this sport, if one is still running in the background. */
  static live(sport, onUpdate) {
    if (active && active.sport === sport && active.owner === storeKey()) { active.onUpdate = onUpdate; return active; }
    return null;
  }

  static saved() { try { return JSON.parse(localStorage.getItem(storeKey())); } catch { return null; } }
  static clear() { localStorage.removeItem(storeKey()); if (active) { active.stop(); active = null; } }
  persist() {
    const { sport, startedAt, track, seg, distance, paused, pausedTotal, pausedAt, planSessionId, gps } = this;
    localStorage.setItem(this.owner || storeKey(), JSON.stringify({ sport, startedAt, track, seg, distance, paused, pausedTotal, pausedAt, planSessionId, gps }));
  }

  get elapsed() { return this.startedAt ? (Date.now() - this.startedAt) / 1000 : 0; }
  get moving() { return Math.max(0, this.elapsed - this.pausedTotal - (this.paused && this.pausedAt ? (Date.now() - this.pausedAt) / 1000 : 0)); }

  async start() {
    if (!this.startedAt) this.startedAt = Date.now();
    this.owner = storeKey();
    this.persist();
    if (!this.gps) return;
    if (this.watchId == null) await this.watch();
    this.keepAwake();
  }

  /** Leaving the record screen: a running GPS recording carries on in the background; anything else stops. */
  detach() {
    this.onUpdate = null;
    if (this.gps && this.startedAt && !this.paused && this.watchId != null) { active = this; return; }
    this.stop();
  }

  async watch() {
    this.owner ||= storeKey();
    active = this;
    const plugin = nativePlugin();
    if (plugin) {
      this.native = plugin;
      // Android 13+: the "recording" notification of the GPS service needs notification permission
      try { await window.Capacitor.registerPlugin('LocalNotifications').requestPermissions(); } catch { /* optional */ }
      this.watchId = await plugin.addWatcher({
        backgroundTitle: t('Recording activity'), backgroundMessage: t('Tracking your route'), requestPermissions: true, stale: false, distanceFilter: 2,
      }, (loc, err) => {
        if (err) { this.onUpdate?.({ error: err.code === 'NOT_AUTHORIZED' ? 'Location permission denied. Allow "all the time" in Android settings.' : err.message }); return; }
        this.onFix(loc.latitude, loc.longitude, loc.altitude, loc.accuracy, loc.time || Date.now());
      });
      return;
    }
    if (!navigator.geolocation) { this.onUpdate?.({ error: 'GPS is not available on this device' }); return; }
    this.watchId = navigator.geolocation.watchPosition(
      (p) => this.onFix(p.coords.latitude, p.coords.longitude, p.coords.altitude, p.coords.accuracy, p.timestamp),
      (e) => this.onUpdate?.({ error: e.code === 1 ? 'Location permission denied' : 'Waiting for GPS…' }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
  }

  async keepAwake() {
    if (this.native || this._vis) return;
    try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
    document.addEventListener('visibilitychange', this._vis = async () => {
      if (document.visibilityState === 'visible' && (!this.wakeLock || this.wakeLock.released)) {
        try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* ignore */ }
      }
    });
  }

  onFix(lat, lon, alt, acc, time) {
    this.accuracy = acc;
    this.lastFix = [lat, lon];
    if (this.paused || !this.startedAt) { this.onUpdate?.({}); return; }
    if (acc != null && acc > 35) { this.onUpdate?.({ weak: true }); return; }
    const t = Math.max(0, (time - this.startedAt) / 1000);
    const pt = [lat, lon, alt == null ? null : Math.round(alt * 10) / 10, Math.round(t * 10) / 10, this.seg];
    const prev = this.track[this.track.length - 1];
    if (prev && prev[4] === this.seg) {
      const d = dist(prev, pt), dt = t - prev[3];
      if (dt <= 0) return;
      if (d / dt > (MAX_SPEED[this.sport] || 40)) return; // GPS jump
      if (d < 2 && dt < 10) return; // standing still: don't spam points
      this.distance += d;
    }
    this.track.push(pt);
    this.persist();
    this.onUpdate?.({ point: pt });
  }

  pause() { if (this.paused) return; this.paused = true; this.pausedAt = Date.now(); this.persist(); }
  get state() { return !this.startedAt ? 'ready' : this.paused ? 'paused' : 'running'; }
  resume() {
    if (!this.paused) return;
    this.pausedTotal += (Date.now() - this.pausedAt) / 1000;
    this.paused = false; this.pausedAt = null; this.seg++; this.persist();
  }

  /** Stops GPS and the wake lock. The saved state (including a pause) stays as it is. */
  async stop() {
    if (active === this) active = null;
    if (this.native && this.watchId) await this.native.removeWatcher({ id: this.watchId }).catch(() => {});
    else if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    try { await this.wakeLock?.release(); } catch { /* ignore */ }
    if (this._vis) document.removeEventListener('visibilitychange', this._vis);
    this._vis = null;
  }

  /** Current pace over the last ~30 s, seconds per km. */
  currentPace() {
    const n = this.track.length;
    if (n < 2) return null;
    const last = this.track[n - 1];
    let d = 0, i = n - 1;
    while (i > 0 && last[3] - this.track[i - 1][3] < 30 && this.track[i - 1][4] === last[4]) { d += dist(this.track[i - 1], this.track[i]); i--; }
    const dt = last[3] - this.track[i][3];
    return d > 10 && dt > 0 ? (dt / d) * 1000 : null;
  }
}
