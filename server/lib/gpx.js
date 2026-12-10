// Minimal GPX reader (Garmin exports): track points with elevation and time.
const num = (s) => (s == null ? null : Number(s));

export function parseGpx(text) {
  const pts = [];
  const re = /<(?:\w+:)?(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?\1>)/g;
  let m;
  while ((m = re.exec(text))) {
    const attrs = m[2], inner = m[4] || '';
    const lat = num(attrs.match(/\blat="([^"]+)"/)?.[1]), lon = num(attrs.match(/\blon="([^"]+)"/)?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ele = num(inner.match(/<(?:\w+:)?ele>([^<]+)</)?.[1]);
    const time = inner.match(/<(?:\w+:)?time>([^<]+)</)?.[1];
    pts.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null, time: time ? Date.parse(time) : null });
  }
  if (pts.length < 2) return { track: [], start: null };
  const t0 = pts.find((p) => p.time)?.time ?? null;
  const track = pts.map((p, i) => [p.lat, p.lon, p.ele, t0 && p.time ? (p.time - t0) / 1000 : i, 0]);
  return { track, start: t0 ? new Date(t0).toISOString() : null };
}
