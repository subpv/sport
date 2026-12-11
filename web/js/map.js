// Maps: light-weight static thumbnails for the feed (plain raster tiles + SVG, no WebGL),
// interactive MapLibre maps for activity details / live recording, and the 3D flyover.

import { esc, km, duration, paceLabel, paceParts } from './ui.js';
import { t, isGerman } from './i18n.js';

// Map buttons' tooltips and screen-reader labels in the app's language.
const mapLocale = () => (isGerman() ? {
  'NavigationControl.ZoomIn': 'Vergrößern', 'NavigationControl.ZoomOut': 'Verkleinern',
  'NavigationControl.ResetBearing': 'Ziehen zum Drehen, tippen für Norden oben',
  'FullscreenControl.Enter': 'Vollbild', 'FullscreenControl.Exit': 'Vollbild beenden',
  'GeolocateControl.FindMyLocation': 'Meinen Standort finden', 'AttributionControl.ToggleAttribution': 'Quellen anzeigen',
  'Map.Title': 'Karte',
} : undefined);

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/fiord'; // dark blue-grey, fits the app
const TERRAIN_TILES = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const ATTRIB = '© OpenStreetMap'; // the data licence asks for it on the map; OpenFreeMap is credited in Settings
const ACCENT = '#f76707';

// ---- feed thumbnails: one hidden MapLibre map renders each thumbnail in turn ---------
// (same free OpenFreeMap style as the big maps; no API key, no WebGL context per card)
const shots = new Map(); // key -> Promise<dataURL|null>, small in-memory cache
let shotMap = null, shotQueue = Promise.resolve();

function shotRenderer() {
  if (shotMap) return shotMap;
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:360px;height:180px;pointer-events:none';
  document.body.appendChild(box);
  const map = new maplibregl.Map({ locale: mapLocale(),
    container: box, style: STYLE_URL, interactive: false, attributionControl: false, fadeDuration: 0,
    canvasContextAttributes: { preserveDrawingBuffer: true }, preserveDrawingBuffer: true,
  });
  collapseAttribution(map);
  shotMap = { map, box, ready: new Promise((r) => map.once('load', r)) };
  return shotMap;
}

const idle = (map, ms) => new Promise((r) => { const t = setTimeout(r, ms); map.once('idle', () => { clearTimeout(t); r(); }); });

/** JPEG of the base map at Web-Mercator (256px) zoom z, centred on pixel (cx, cy), W×H CSS px. */
function mapShot(W, H, z, cx, cy, ratio = devicePixelRatio || 1) {
  const key = `${W}x${H}@${ratio}/${z}/${Math.round(cx)}/${Math.round(cy)}`;
  if (shots.has(key)) return shots.get(key);
  const job = shotQueue.then(async () => {
    if (typeof maplibregl === 'undefined') return null;
    const r = shotRenderer();
    await Promise.race([r.ready, new Promise((ok) => setTimeout(ok, 10000))]);
    if (!r.map.isStyleLoaded()) return null;
    r.box.style.width = W + 'px'; r.box.style.height = H + 'px';
    if (r.map.getPixelRatio() !== ratio) r.map.setPixelRatio(ratio);
    r.map.resize();
    const world = 256 * 2 ** z, lng = (cx / world) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * cy) / world))) * 180) / Math.PI;
    r.map.jumpTo({ center: [lng, lat], zoom: z - 1 }); // MapLibre counts zoom in 512px tiles
    await idle(r.map, 8000);
    try { return r.map.getCanvas().toDataURL('image/jpeg', 0.82); } catch { return null; }
  }).catch(() => null);
  shotQueue = job;
  shots.set(key, job);
  if (shots.size > 150) shots.delete(shots.keys().next().value);
  return job;
}

// ---- Web Mercator helpers ---------------------------------------------------
const lon2x0 = (lon) => ((lon + 180) / 360) * 256;
const lat2y0 = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; };

/**
 * Canvas (W×H CSS px at `ratio`) with the base map and the route drawn on top, fitted with padding.
 * Used for share cards. Falls back to a plain dark background when the map can't load.
 */
export async function routeCanvas(route, W, H, { ratio = 2, pad = 36, line = 5 } = {}) {
  const lats = route.map((p) => p[0]), lons = route.map((p) => p[1]);
  const x0 = lon2x0(Math.min(...lons)), x1 = lon2x0(Math.max(...lons)), y0 = lat2y0(Math.max(...lats)), y1 = lat2y0(Math.min(...lats));
  const z = Math.min(17, Math.log2(Math.min((W - 2 * pad) / Math.max(x1 - x0, 1e-9), (H - 2 * pad) / Math.max(y1 - y0, 1e-9))));
  const k = 2 ** z, cx = ((x0 + x1) / 2) * k, cy = ((y0 + y1) / 2) * k;
  const c = document.createElement('canvas'); c.width = W * ratio; c.height = H * ratio;
  const g = c.getContext('2d');
  g.fillStyle = '#45516e'; g.fillRect(0, 0, c.width, c.height);
  const url = await mapShot(W, H, z, cx, cy, ratio);
  if (url) await new Promise((ok) => { const im = new Image(); im.onload = () => { g.drawImage(im, 0, 0, c.width, c.height); ok(); }; im.onerror = ok; im.src = url; });
  const pts = route.map((p) => [((lon2x0(p[1]) * k - cx) + W / 2) * ratio, ((lat2y0(p[0]) * k - cy) + H / 2) * ratio]);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const path = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
  g.shadowColor = 'rgba(247,103,7,.8)'; g.shadowBlur = 18 * ratio; // glow
  path(); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = (line + 3) * ratio; g.stroke();
  g.shadowBlur = 0;
  path(); g.strokeStyle = ACCENT; g.lineWidth = line * ratio; g.stroke();
  const dot = ([x, y], col) => { g.beginPath(); g.arc(x, y, 7 * ratio, 0, Math.PI * 2); g.fillStyle = col; g.fill(); g.lineWidth = 3 * ratio; g.strokeStyle = '#fff'; g.stroke(); };
  dot(pts[0], '#22c55e'); dot(pts.at(-1), '#ef4444');
  return c;
}

const lon2x = (lon, z) => ((lon + 180) / 360) * 256 * 2 ** z;
const lat2y = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };

/** Static route thumbnail: tiles as <img> + route as SVG. Cheap enough for long feeds. */
export function staticMap(route, { height = 180 } = {}) {
  if (!route || route.length < 2) return '';
  const id = 'sm' + Math.random().toString(36).slice(2);
  queueMicrotask(() => {
    const el = document.getElementById(id);
    if (el) renderStatic(el, route);
  });
  return `<div class="static-map" id="${id}" style="height:${height}px"></div>`;
}

function renderStatic(el, route) {
  const W = el.clientWidth || 360, H = el.clientHeight, pad = 24;
  const lats = route.map((p) => p[0]), lons = route.map((p) => p[1]);
  const [minLat, maxLat, minLon, maxLon] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  let z = 17;
  while (z > 2 && (lon2x(maxLon, z) - lon2x(minLon, z) > W - 2 * pad || lat2y(minLat, z) - lat2y(maxLat, z) > H - 2 * pad)) z--;
  const cx = (lon2x(minLon, z) + lon2x(maxLon, z)) / 2, cy = (lat2y(minLat, z) + lat2y(maxLat, z)) / 2;
  const ox = cx - W / 2, oy = cy - H / 2;
  // base map arrives a moment later; the route is drawn straight away
  mapShot(W, H, z, cx, cy).then((url) => {
    if (!url || !el.isConnected) return;
    const img = new Image(); img.alt = ''; img.className = 'base'; img.src = url;
    el.prepend(img);
  });
  const pts = route.map((p) => `${(lon2x(p[1], z) - ox).toFixed(1)},${(lat2y(p[0], z) - oy).toFixed(1)}`);
  const [sx, sy] = pts[0].split(','), [ex, ey] = pts[pts.length - 1].split(',');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <polyline points="${pts.join(' ')}" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" opacity=".85"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="${ACCENT}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${sx}" cy="${sy}" r="5" fill="#22c55e" stroke="#fff" stroke-width="2"/>
    <circle cx="${ex}" cy="${ey}" r="5" fill="#ef4444" stroke="#fff" stroke-width="2"/></svg>
    <span class="attrib">${ATTRIB}</span>`;
}

// ---- interactive -----------------------------------------------------------
const geo = (coords) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} });
const lngLat = (route) => route.map((p) => [p[1], p[0]]);

export function bounds(route) {
  const lats = route.map((p) => p[0]), lons = route.map((p) => p[1]);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}

/** MapLibre opens the "©" box on load and only closes it at the first drag: start it closed, so it never covers buttons. */
/** Small text credit instead of MapLibre's ⓘ button. The map data licence asks for it to be visible. */
function collapseAttribution(map) {
  const c = map.getContainer();
  if (!c.querySelector('.map-credit')) {
    const a = document.createElement('a');
    a.className = 'map-credit';
    a.href = 'https://www.openstreetmap.org/copyright';
    a.target = '_blank'; a.rel = 'noopener';
    a.textContent = '© OpenStreetMap';
    a.setAttribute('data-noi18n', '');
    c.appendChild(a);
  }
  return map;
}

function addTerrain(map, exaggeration = 1.4) {
  if (!map.getSource('dem')) {
    map.addSource('dem', { type: 'raster-dem', tiles: [TERRAIN_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 14 });
  }
  map.setTerrain({ source: 'dem', exaggeration });
  try { map.setSky?.({ 'sky-color': '#16202f', 'horizon-color': '#45516e', 'fog-color': '#45516e', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4 }); } catch { /* older maplibre */ }
}

export function routeMap(container, route, { interactive = true, terrain = false } = {}) {
  const map = new maplibregl.Map({ locale: mapLocale(),
    container, style: STYLE_URL, bounds: bounds(route), fitBoundsOptions: { padding: 40 },
    interactive, attributionControl: false,
    canvasContextAttributes: { preserveDrawingBuffer: true }, preserveDrawingBuffer: true,
  });
  collapseAttribution(map);
  map.on('load', () => {
    if (terrain) addTerrain(map);
    map.addSource('route', { type: 'geojson', data: geo(lngLat(route)) });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': 7 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
    map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': ACCENT, 'line-width': 4 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
    new maplibregl.Marker({ color: '#22c55e', scale: 0.7 }).setLngLat(lngLat(route)[0]).addTo(map);
    new maplibregl.Marker({ color: '#ef4444', scale: 0.7 }).setLngLat(lngLat(route).at(-1)).addTo(map);
  });
  // Zoom buttons only with a mouse: on phones pinch does the same and the buttons just cover the route.
  if (interactive && matchMedia('(pointer: fine)').matches) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  // No map server reachable (offline, blocked): draw the route on its own so the card isn't empty.
  let loaded = false;
  map.on('load', () => { loaded = true; container.querySelector('.map-fallback')?.remove(); });
  const fallback = () => { if (!loaded && !container.querySelector('.map-fallback')) container.insertAdjacentHTML('beforeend', routeSvg(route, container.clientWidth || 600, container.clientHeight || 340)); };
  map.on('error', () => setTimeout(fallback, 1500));
  setTimeout(fallback, 8000);
  return map;
}

/** The route as a standalone SVG (equirectangular, fine at activity scale). */
export function routeSvg(route, w = 600, h = 340) {
  const pts = route.map((p) => [p[1] * Math.cos((route[0][0] * Math.PI) / 180), -p[0]]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((w - 60) / (x1 - x0 || 1e-9), (h - 60) / (y1 - y0 || 1e-9));
  const ox = (w - (x1 - x0) * k) / 2, oy = (h - (y1 - y0) * k) / 2;
  const xy = pts.map(([x, y]) => [(ox + (x - x0) * k).toFixed(1), (oy + (y - y0) * k).toFixed(1)]);
  const d = 'M' + xy.map((p) => p.join(',')).join('L');
  const [s, e] = [xy[0], xy.at(-1)];
  return `<svg class="map-fallback" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">
    <defs><pattern id="mfgrid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="#202737" stroke-width="1"/></pattern></defs>
    <rect width="100%" height="100%" fill="#121722"/><rect width="100%" height="100%" fill="url(#mfgrid)"/>
    <path d="${d}" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" opacity=".9"/>
    <path d="${d}" fill="none" stroke="${ACCENT}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${s[0]}" cy="${s[1]}" r="7" fill="#22c55e" stroke="#fff" stroke-width="2"/><circle cx="${e[0]}" cy="${e[1]}" r="7" fill="#ef4444" stroke="#fff" stroke-width="2"/></svg>`;
}

/** Map used while recording: shows the track so far and follows the athlete. */
export function liveMap(container) {
  const map = new maplibregl.Map({ locale: mapLocale(), container, style: STYLE_URL, center: [0, 20], zoom: 1, attributionControl: false });
  collapseAttribution(map);
  let ready = false, pending = null, first = true;
  map.on('load', () => {
    map.addSource('route', { type: 'geojson', data: geo([]) });
    map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': ACCENT, 'line-width': 5 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
    map.addSource('me', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 14, 'circle-color': '#3b82f6', 'circle-opacity': 0.25 } });
    map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': '#3b82f6', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    ready = true;
    if (pending) update(...pending);
  });
  function update(track, pos) {
    if (!ready) { pending = [track, pos]; return; }
    map.getSource('route').setData(geo(track.map((p) => [p[1], p[0]])));
    if (pos) {
      map.getSource('me').setData({ type: 'Feature', geometry: { type: 'Point', coordinates: [pos[1], pos[0]] }, properties: {} });
      if (first) { map.jumpTo({ center: [pos[1], pos[0]], zoom: 16 }); first = false; }
      else map.easeTo({ center: [pos[1], pos[0]], duration: 600 });
    }
  }
  return { map, update };
}

// ---- 3D flyover --------------------------------------------------------------
const R = 6371008.8, rad = (d) => (d * Math.PI) / 180;
const hav = (a, b) => { const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]); const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(s))); };
const bearing = (a, b) => { const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0])); const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1])); return (Math.atan2(y, x) * 180) / Math.PI; };

function prepare(track) {
  const pts = track.filter((p, i) => i === 0 || hav(track[i - 1], p) > 1);
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + (pts[i][4] === pts[i - 1][4] ? hav(pts[i - 1], pts[i]) : 0));
  return { pts, d, total: d.at(-1) };
}

function at({ pts, d }, dist) {
  let lo = 0, hi = d.length - 1;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (d[mid] <= dist) lo = mid; else hi = mid; }
  const f = d[hi] > d[lo] ? (dist - d[lo]) / (d[hi] - d[lo]) : 0;
  const a = pts[lo], b = pts[hi];
  return { lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, t: a[3] + (b[3] - a[3]) * f, i: lo };
}

/** Title, stats and name at the bottom of the flyover video, sized for a phone screen. */
function drawFlyOverlay(ctx, w, h, s, activity) {
  const u = Math.min(w, h) / 100; // 1% of the short side
  const pad = 5 * u, font = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const fit = (txt, weight, size, max) => { // shrink long titles to one line
    let px = size;
    do { ctx.font = `${weight} ${px}px ${font}`; px -= u * 0.4; } while (ctx.measureText(txt).width > max && px > size * 0.5);
  };
  ctx.save();
  const panel = 46 * u;
  const g = ctx.createLinearGradient(0, h - panel, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,.85)');
  ctx.fillStyle = g; ctx.fillRect(0, h - panel, w, panel);
  ctx.textBaseline = 'alphabetic'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = u;

  // stats: big values with small labels, three equal columns
  const [pv, pu] = paceParts(activity.sport, s.dist, s.t);
  const stats = [[km(s.dist), 'km'], [duration(s.t), t('Time')], [pv, pu]];
  const colW = (w - 2 * pad) / 3, valY = h - pad - 5 * u, labY = h - pad;
  stats.forEach(([v, l], i) => {
    const x = pad + i * colW;
    ctx.fillStyle = '#fff'; fit(v, 800, 9 * u, colW - 2 * u); ctx.fillText(v, x, valY);
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = `600 ${3.6 * u}px ${font}`; ctx.fillText(l, x, labY);
  });
  // title and athlete above
  ctx.fillStyle = '#fff'; fit(activity.title || '', 800, 7 * u, w - 2 * pad);
  ctx.fillText(activity.title || '', pad, valY - 13 * u);
  ctx.fillStyle = ACCENT; ctx.font = `700 ${4 * u}px ${font}`;
  ctx.fillText(activity.user?.display_name || '', pad, valY - 22 * u);
  // map data credit
  ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = `500 ${2.2 * u}px ${font}`; ctx.textAlign = 'right';
  ctx.fillText('© OpenStreetMap', w - 2 * u, 3.5 * u);
  ctx.restore();
}

/**
 * Animated 3D replay of a route. Returns { play(record) -> Promise<Blob|null>, destroy() }.
 * When record is true the map canvas plus a stats overlay is captured to a video file.
 */
export function flyover(container, activity) {
  const prep = prepare(activity.track);
  const map = new maplibregl.Map({ locale: mapLocale(),
    container, style: STYLE_URL, bounds: bounds(activity.track), fitBoundsOptions: { padding: 60 },
    attributionControl: false, pitch: 0, maxPitch: 80,
    canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true }, preserveDrawingBuffer: true,
  });
  collapseAttribution(map);
  const overlay = document.createElement('div');
  overlay.className = 'fly-overlay';
  container.append(overlay);

  const loaded = new Promise((res) => map.on('load', () => {
    flyLayers(map, prep);
    map.once('idle', res); setTimeout(res, 2500); // don't wait forever for every terrain tile
  }));

  let stopped = false;

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitIdle = (max = 4000) => Promise.race([new Promise((r) => map.once('idle', r)), wait(max)]);

  async function play(record = false) {
    await loaded;
    stopped = false;
    const canvas = map.getCanvas();
    let rec = null, chunks = [], comp = null, cctx = null;
    if (record) {
      comp = document.createElement('canvas');
      comp.width = canvas.width; comp.height = canvas.height;
      cctx = comp.getContext('2d');
      const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => window.MediaRecorder?.isTypeSupported(m));
      if (!mime) throw new Error('Video recording is not supported on this device');
      rec = new MediaRecorder(comp.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8_000_000 });
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.start(500);
    }
    let state = { dist: 0, t: 0 };
    const frame = () => {
      overlay.innerHTML = `<strong>${esc(activity.title)}</strong><span>${km(state.dist)} km · ${duration(state.t)} · ${paceLabel(activity.sport, state.dist, state.t)}</span>`;
      if (cctx) { cctx.drawImage(canvas, 0, 0); drawFlyOverlay(cctx, comp.width, comp.height, state, activity); }
    };
    map.on('render', frame);

    // intro: one quick swoop from the overview down to the start
    const start = at(prep, 0), ahead = at(prep, Math.min(prep.total, 250));
    let camBearing = bearing([start.lat, start.lon], [ahead.lat, ahead.lon]);
    map.flyTo({ center: [start.lon, start.lat], zoom: 15.5, pitch: 62, bearing: camBearing, duration: 1800, essential: true });
    await wait(1850);
    await waitIdle(1200);

    const seconds = Math.min(45, Math.max(16, 10 + (prep.total / 1000) * 2.2));
    const t0 = performance.now();
    await new Promise((resolve) => {
      const step = (now) => {
        if (stopped) return resolve();
        const p = Math.min(1, (now - t0) / (seconds * 1000));
        const eased = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
        const dist = eased * prep.total;
        const cur = at(prep, dist);
        const look = at(prep, Math.min(prep.total, dist + Math.max(150, prep.total * 0.03)));
        let target = bearing([cur.lat, cur.lon], [look.lat, look.lon]);
        let diff = ((target - camBearing + 540) % 360) - 180;
        camBearing += diff * 0.04;
        map.jumpTo({ center: [cur.lon, cur.lat], bearing: camBearing, pitch: 62, zoom: 15.5 });
        map.getSource('done').setData(geo([...lngLat(prep.pts.slice(0, cur.i + 1)), [cur.lon, cur.lat]]));
        map.getSource('head').setData({ type: 'Feature', geometry: { type: 'Point', coordinates: [cur.lon, cur.lat] }, properties: {} });
        state = { dist, t: cur.t - prep.pts[0][3] };
        if (p < 1) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });

    // outro: pull back to show the whole route
    if (!stopped) {
      state = { dist: prep.total, t: activity.moving_s || activity.elapsed_s };
      map.fitBounds(bounds(prep.pts), { padding: 60, pitch: 45, bearing: camBearing, duration: 2500 });
      await wait(3200);
    }
    map.off('render', frame);
    if (!rec) return null;
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    return new Blob(chunks, { type: rec.mimeType.split(';')[0] });
  }

  return { map, play, stop: () => (stopped = true), destroy: () => { stopped = true; map.remove(); } };
}

/** The route layers of the flyover: the whole route faint, the part done in orange, a dot at the head. */
function flyLayers(map, prep) {
  addTerrain(map, 1.5);
  map.addSource('full', { type: 'geojson', data: geo(lngLat(prep.pts)) });
  map.addLayer({ id: 'full', type: 'line', source: 'full', paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': 0.6 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
  map.addSource('done', { type: 'geojson', data: geo([]) });
  map.addLayer({ id: 'done', type: 'line', source: 'done', paint: { 'line-color': ACCENT, 'line-width': 6 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
  map.addSource('head', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'head', type: 'circle', source: 'head', paint: { 'circle-radius': 9, 'circle-color': ACCENT, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
}

/**
 * The same flyover frame by frame, for the server to turn into a video (web/flyover.html in headless
 * Chromium). Every frame waits until its tiles are drawn, so a slow machine makes a slower render,
 * never a stuttering video. Returns { ready -> Promise<frame count>, frame(k) -> Promise<JPEG base64> }.
 */
export function flyoverRender(container, activity, fps = 30) {
  const prep = prepare(activity.track);
  const map = new maplibregl.Map({
    container, style: STYLE_URL, bounds: bounds(activity.track), fitBoundsOptions: { padding: 60 },
    attributionControl: false, interactive: false, fadeDuration: 0, maxPitch: 80,
    canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true }, preserveDrawingBuffer: true,
  });
  const comp = document.createElement('canvas');
  const cctx = comp.getContext('2d', { willReadFrequently: true }); // a CPU canvas: copying the map in is ~0 ms instead of ~700
  let frames = [];
  // where each point is along the drawn line (gaps included), for the orange "done" part as a gradient
  const along = [0];
  for (let i = 1; i < prep.pts.length; i++) along.push(along[i - 1] + hav(prep.pts[i - 1], prep.pts[i]));
  const lineLen = along.at(-1) || 1;
  const progressOf = (cur) => Math.min(1, (along[cur.i] + hav(prep.pts[cur.i], [cur.lat, cur.lon])) / lineLen);

  const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
  const lerp = (a, b, f) => a + (b - a) * f;
  const turn = (a, b, f) => a + ((((b - a) % 360) + 540) % 360 - 180) * f;
  const mix = (a, b, f) => ({ center: [lerp(a.center[0], b.center[0], f), lerp(a.center[1], b.center[1], f)], zoom: lerp(a.zoom, b.zoom, f), pitch: lerp(a.pitch, b.pitch, f), bearing: turn(a.bearing, b.bearing, f) });

  /** Camera, route progress and overlay numbers for every frame, like the live flyover's timing. */
  function plan() {
    const c = map.cameraForBounds(bounds(prep.pts), { padding: 60 }) || { center: map.getCenter(), zoom: map.getZoom() };
    const over = { center: [c.center.lng ?? c.center[0], c.center.lat ?? c.center[1]], zoom: c.zoom, pitch: 0, bearing: 0 };
    const start = at(prep, 0), ahead = at(prep, Math.min(prep.total, 250));
    let camBearing = bearing([start.lat, start.lon], [ahead.lat, ahead.lon]);
    const first = { center: [start.lon, start.lat], zoom: 15.5, pitch: 62, bearing: camBearing };
    const main = Math.min(45, Math.max(16, 10 + (prep.total / 1000) * 2.2));
    const total = { dist: prep.total, t: activity.moving_s || activity.elapsed_s || 0 };
    const out = [];
    const n = (sec) => Math.round(sec * fps);
    const startHead = [start.lon, start.lat], endHead = lngLat(prep.pts).at(-1);
    for (let k = 0; k < n(2); k++) out.push({ cam: mix(over, first, ease(k / n(2))), prog: 0, head: null, s: { dist: 0, t: 0 } });
    for (let k = 0; k < n(0.3); k++) out.push({ cam: first, prog: 0, head: startHead, s: { dist: 0, t: 0 } });
    const smooth = 1 - 0.96 ** (60 / fps); // the live flyover turns 4% per frame at 60 fps
    let last = first;
    for (let k = 0; k <= n(main); k++) {
      const dist = ease(k / n(main)) * prep.total;
      const cur = at(prep, dist);
      const look = at(prep, Math.min(prep.total, dist + Math.max(150, prep.total * 0.03)));
      camBearing = turn(camBearing, bearing([cur.lat, cur.lon], [look.lat, look.lon]), smooth);
      last = { center: [cur.lon, cur.lat], zoom: 15.5, pitch: 62, bearing: camBearing };
      out.push({ cam: last, prog: progressOf(cur), head: [cur.lon, cur.lat], s: { dist, t: cur.t - prep.pts[0][3] } });
    }
    const e = map.cameraForBounds(bounds(prep.pts), { padding: 60, bearing: camBearing }) || c;
    const end = { center: [e.center.lng ?? e.center[0], e.center.lat ?? e.center[1]], zoom: e.zoom - 0.3, pitch: 45, bearing: camBearing };
    for (let k = 1; k <= n(2.5); k++) out.push({ cam: mix(last, end, ease(k / n(2.5))), prog: 1, head: endHead, s: total });
    for (let k = 0; k < n(0.8); k++) out.push({ cam: end, prog: 1, head: endHead, s: total });
    return out;
  }

  const ready = new Promise((res) => map.on('load', () => {
    // like flyLayers, but the done part is a gradient on the same line (changing it needs no new data,
    // so one render per frame) and the dot is drawn on top in 2D
    addTerrain(map, 1.5);
    map.addSource('full', { type: 'geojson', data: geo(lngLat(prep.pts)), lineMetrics: true });
    map.addLayer({ id: 'full', type: 'line', source: 'full', paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': 0.6 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
    map.addLayer({ id: 'done', type: 'line', source: 'full', paint: { 'line-width': 6, 'line-gradient': doneGradient(0) }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
    const go = () => { if (frames.length) return; frames = plan(); comp.width = map.getCanvas().width; comp.height = map.getCanvas().height; res(frames.length); };
    map.once('idle', go); setTimeout(go, 20000);
  }));

  function doneGradient(p) {
    const clear = 'rgba(247,103,7,0)';
    if (p <= 0) return ['interpolate', ['linear'], ['line-progress'], 0, clear, 1, clear];
    if (p >= 1) return ['interpolate', ['linear'], ['line-progress'], 0, ACCENT, 1, ACCENT];
    return ['step', ['line-progress'], ACCENT, p, clear];
  }

  let shown = -1;
  async function frame(k) {
    const f = frames[Math.min(k, frames.length - 1)];
    map.jumpTo(f.cam);
    if (f.prog !== shown) { map.setPaintProperty('done', 'line-gradient', doneGradient(f.prog)); shown = f.prog; }
    map.triggerRepaint();
    await idle(map, 6000); // every tile of this view, or give up after 6 s
    cctx.drawImage(map.getCanvas(), 0, 0);
    if (f.head) { // the dot at the head, where the map puts that point (terrain included)
      const pt = map.project(f.head), r = comp.width / map.getCanvas().clientWidth;
      cctx.beginPath(); cctx.arc(pt.x * r, pt.y * r, 9 * r, 0, Math.PI * 2);
      cctx.fillStyle = ACCENT; cctx.fill(); cctx.lineWidth = 3 * r; cctx.strokeStyle = '#fff'; cctx.stroke();
    }
    drawFlyOverlay(cctx, comp.width, comp.height, f.s, activity);
    return comp.toDataURL('image/jpeg', 0.9).split(',')[1];
  }

  return { ready, frame, map };
}

