// Track maths shared by the server (the web client has its own small copy for live display).
// A track is an array of points: [lat, lon, ele|null, t_seconds_since_start, segment]
// Segments change when the user pauses, so no distance is counted across a pause.

const R = 6371008.8;
const toRad = (d) => (d * Math.PI) / 180;

export function haversine(a, b) {
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Validates and normalizes a client supplied track. Drops junk points. */
export function cleanTrack(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const p of raw) {
    if (!Array.isArray(p)) continue;
    const lat = Number(p[0]), lon = Number(p[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const ele = p[2] == null || !Number.isFinite(Number(p[2])) ? null : Math.round(Number(p[2]) * 10) / 10;
    const t = Number.isFinite(Number(p[3])) ? Math.round(Number(p[3]) * 10) / 10 : 0;
    const seg = Number.isInteger(Number(p[4])) ? Number(p[4]) : 0;
    const prev = out[out.length - 1];
    if (prev && t < prev[3]) continue; // time must not go backwards
    out.push([Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, ele, t, seg]);
  }
  return out;
}

/** Cumulative distance (m) per point, ignoring jumps between segments. */
export function cumulative(track) {
  const d = new Array(track.length).fill(0);
  for (let i = 1; i < track.length; i++) {
    const sameSeg = track[i][4] === track[i - 1][4];
    d[i] = d[i - 1] + (sameSeg ? haversine(track[i - 1], track[i]) : 0);
  }
  return d;
}

export function summarize(track) {
  if (track.length < 2) return { distance_m: 0, moving_s: 0, elapsed_s: 0, elev_gain_m: 0 };
  const d = cumulative(track);
  let moving = 0;
  for (let i = 1; i < track.length; i++) {
    if (track[i][4] !== track[i - 1][4]) continue;
    const dt = track[i][3] - track[i - 1][3];
    const dd = d[i] - d[i - 1];
    if (dt > 0 && dt < 60 && dd / dt > 0.4) moving += dt;
  }
  return {
    distance_m: Math.round(d[d.length - 1]),
    moving_s: Math.round(moving),
    elapsed_s: Math.round(track[track.length - 1][3] - track[0][3]),
    elev_gain_m: Math.round(elevationGain(track)),
  };
}

/** Elevation gain with a hysteresis threshold so GPS noise is not counted as climbing. */
export function elevationGain(track, threshold = 4) {
  let gain = 0;
  let ref = null;
  for (const p of track) {
    if (p[2] == null) continue;
    if (ref == null) { ref = p[2]; continue; }
    if (p[2] - ref >= threshold) { gain += p[2] - ref; ref = p[2]; }
    else if (ref - p[2] >= threshold) ref = p[2];
  }
  return gain;
}

/** Interpolated time at which cumulative distance `target` is reached between i-1 and i. */
function timeAt(track, d, i, target) {
  if (i === 0) return track[0][3];
  const span = d[i] - d[i - 1];
  const f = span > 0 ? (target - d[i - 1]) / span : 0;
  return track[i - 1][3] + f * (track[i][3] - track[i - 1][3]);
}

export const BEST_EFFORT_DISTANCES = {
  run: [400, 1000, 5000, 10000, 21097, 42195], // metric only
  ride: [5000, 10000, 20000, 40000, 100000],
  walk: [1000, 5000, 10000],
  hike: [1000, 5000, 10000],
  swim: [100, 400, 1000, 1500],
};

/** Earliest time at which cumulative distance s is reached (interpolated). */
function firstTimeAt(track, d, s) {
  let lo = 0, hi = d.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (d[m] >= s) hi = m; else lo = m + 1; }
  return timeAt(track, d, lo, s);
}
/** Latest time at which cumulative distance is still s (after a pause, the moment you set off again). */
function lastTimeAt(track, d, s) {
  let lo = 0, hi = d.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (d[m] <= s) lo = m; else hi = m - 1; }
  if (lo >= d.length - 1) return track[lo][3];
  return timeAt(track, d, lo + 1, s);
}

/**
 * Fastest time (s) to cover each distance anywhere inside the track. Time is linear between
 * points, so the fastest window starts or ends exactly on a point: trying both is exact, and
 * never slower than any single split.
 */
export function bestEfforts(track, sport) {
  const targets = BEST_EFFORT_DISTANCES[sport] || [];
  if (track.length < 2 || !targets.length) return {};
  const d = cumulative(track);
  const total = d[d.length - 1];
  const result = {};
  for (const D of targets) {
    if (total < D) continue;
    let best = Infinity;
    for (let i = 0; i < track.length; i++) {
      if (d[i] + D <= total) { const t = firstTimeAt(track, d, d[i] + D) - lastTimeAt(track, d, d[i]); if (t > 0 && t < best) best = t; }
      if (d[i] - D >= 0) { const t = firstTimeAt(track, d, d[i]) - lastTimeAt(track, d, d[i] - D); if (t > 0 && t < best) best = t; }
    }
    if (Number.isFinite(best)) result[D] = Math.round(best);
  }
  return result;
}

/** Per-km splits: [{km, time_s, elev_m}] */
export function splits(track, unit = 1000) {
  if (track.length < 2) return [];
  const d = cumulative(track);
  const out = [];
  let next = unit, lastT = track[0][3], lastEle = track[0][2];
  for (let i = 1; i < track.length; i++) {
    while (d[i] >= next) {
      const t = timeAt(track, d, i, next);
      out.push({ n: out.length + 1, dist_m: unit, time_s: Math.round(t - lastT), elev_m: track[i][2] != null && lastEle != null ? Math.round(track[i][2] - lastEle) : null });
      lastT = t; lastEle = track[i][2]; next += unit;
    }
  }
  const rest = d[d.length - 1] - (next - unit);
  if (rest > unit * 0.1) out.push({ n: out.length + 1, dist_m: Math.round(rest), time_s: Math.round(track[track.length - 1][3] - lastT), elev_m: null, partial: true });
  return out;
}

/** Douglas-Peucker-ish downsample to at most n points, for feed thumbnails. */
export function downsample(track, n = 150) {
  if (track.length <= n) return track.map((p) => [p[0], p[1]]);
  const step = (track.length - 1) / (n - 1);
  const out = [];
  for (let k = 0; k < n; k++) { const p = track[Math.round(k * step)]; out.push([p[0], p[1]]); }
  return out;
}
