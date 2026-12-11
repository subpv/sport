// Weather for the coach and the plan, from Open-Meteo (free, no API key).
// The athlete gives a city in the coach profile; we look it up once (lat/lon) and fetch
// a 16-day forecast, cached per place. Outdoor sessions on rainy or stormy days get a warning.
import { db } from '../db.js';
import { config } from '../config.js';

export const OUTDOOR = ['run', 'ride', 'walk', 'hike'];
const TTL = 60 * 60 * 1000;          // refresh hourly
const STALE = 12 * 60 * 60 * 1000;   // still usable while the service is down

const cache = new Map();             // "lat,lon" -> { at, data, pending }

/** City name -> { city, lat, lon } (null = not found). Throws if the service can't be reached. */
export async function geocode(name, lang = 'en') {
  const [place, hint] = String(name).split(',').map((s) => s.trim());
  if (!place) return null;
  const url = `${config.geocodeUrl}?name=${encodeURIComponent(place)}&count=10&language=${lang === 'de' ? 'de' : 'en'}&format=json`;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Geocoding failed (${r.status})`);
  const list = (await r.json()).results || [];
  const h = hint?.toLowerCase();
  const hit = (h && list.find((x) => [x.country, x.country_code, x.admin1].some((v) => v && String(v).toLowerCase().startsWith(h)))) || list[0];
  if (!hit) return null;
  return { city: [hit.name, hit.country].filter(Boolean).join(', '), lat: Math.round(hit.latitude * 1e4) / 1e4, lon: Math.round(hit.longitude * 1e4) / 1e4 };
}

async function download(lat, lon) {
  const q = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: 'auto', forecast_days: 16,
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
    hourly: 'precipitation_probability,precipitation',
  });
  const r = await fetch(`${config.weatherUrl}?${q}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Weather failed (${r.status})`);
  return parse(await r.json());
}

const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** Open-Meteo JSON -> { offset_s, days: { 'YYYY-MM-DD': {...} } } */
export function parse(j) {
  const d = j.daily || {}, h = j.hourly || {};
  const days = {};
  (d.time || []).forEach((date, i) => {
    days[date] = {
      date, code: num(d.weather_code?.[i]) ?? 0,
      tmax: num(d.temperature_2m_max?.[i]), tmin: num(d.temperature_2m_min?.[i]),
      rain_mm: num(d.precipitation_sum?.[i]) ?? 0, rain_prob: num(d.precipitation_probability_max?.[i]) ?? 0,
      wind: num(d.wind_speed_10m_max?.[i]) ?? 0, hours: [],
    };
  });
  (h.time || []).forEach((t, i) => {
    const day = days[t.slice(0, 10)];
    if (day) day.hours.push({ h: Number(t.slice(11, 13)), prob: num(h.precipitation_probability?.[i]) ?? 0, mm: num(h.precipitation?.[i]) ?? 0 });
  });
  return { offset_s: Number(j.utc_offset_seconds) || 0, days };
}

/** Forecast for a place: cached, refreshed in the background, never slower than `wait` ms once cached. */
export async function forecast(lat, lon, wait = 4000) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const c = cache.get(key) || {};
  const fresh = c.data && Date.now() - c.at < TTL;
  if (!fresh && !c.pending) {
    c.pending = download(lat, lon)
      .then((data) => { cache.set(key, { at: Date.now(), data }); return data; })
      .catch((e) => { console.warn('[weather]', e.message); cache.set(key, { ...c, pending: null }); return null; });
    cache.set(key, c);
  }
  if (c.data && Date.now() - c.at < STALE) return c.data;
  return Promise.race([c.pending, new Promise((r) => setTimeout(() => r(null), wait))]);
}

const RAINY = (code) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82);
const SNOWY = (code) => (code >= 71 && code <= 77) || code === 85 || code === 86;

/** Longest stretch of daytime hours (6-21) that matches `ok`, as [from, to) or null. */
function window(hours, ok, minLen = 2, fromHour = 6) {
  let best = null, start = null;
  const day = hours.filter((x) => x.h >= Math.max(6, fromHour) && x.h <= 21);
  day.forEach((x, i) => {
    if (ok(x)) start ??= x.h;
    if (start != null && (!ok(x) || i === day.length - 1)) {
      const end = ok(x) ? x.h + 1 : x.h;
      if (end - start >= minLen && (!best || end - start > best[1] - best[0])) best = [start, end];
      start = null;
    }
  });
  return best;
}

/** What to warn about for this sport on this day: storm | rain | snow | heat | wind | null. */
export function warnFor(day, sport, nowHour = 0) {
  if (!day || !OUTDOOR.includes(sport)) return null;
  const hours = day.hours.filter((x) => x.h >= nowHour);
  const wet = (x) => x.prob >= 50 || x.mm >= 0.3;
  const rainHours = hours.filter((x) => x.h >= 6 && x.h <= 21 && wet(x)).length;
  if (day.code >= 95) return 'storm';
  if (SNOWY(day.code) && day.rain_mm >= 1) return 'snow';
  if ((day.rain_prob >= 60 && day.rain_mm >= 1) || day.rain_mm >= 5 || (RAINY(day.code) && day.rain_mm >= 1 && rainHours >= 3)) return 'rain';
  if (day.tmax != null && day.tmax >= 30) return 'heat';
  if (day.wind >= (sport === 'ride' ? 40 : 55)) return 'wind';
  return null;
}

/** The day as the app gets it: no hourly list, plus the best dry window and when the rain falls. */
export function present(day, sport = null, nowHour = 0) {
  if (!day) return null;
  const dry = (x) => x.prob < 30 && x.mm < 0.1;
  const wet = (x) => x.prob >= 50 || x.mm >= 0.3;
  return {
    date: day.date, code: day.code, tmax: day.tmax, tmin: day.tmin,
    rain_prob: day.rain_prob, rain_mm: Math.round(day.rain_mm * 10) / 10, wind: Math.round(day.wind),
    warn: sport ? warnFor(day, sport, nowHour) : null,
    dry: window(day.hours, dry, 2, nowHour),
    wet: window(day.hours, wet, 1, nowHour),
  };
}

const nowHourAt = (data, ymd) => {
  const local = new Date(Date.now() + data.offset_s * 1000).toISOString();
  return local.slice(0, 10) === ymd ? Number(local.slice(11, 13)) : 0;
};

/** The athlete's place, looking it up again if the city was saved while the service was down. */
export async function placeOf(userId) {
  const p = db.prepare('SELECT city, lat, lon FROM coach_profiles WHERE user_id = ?').get(userId);
  if (!p?.city) return null;
  if (p.lat != null && p.lon != null) return p;
  const lang = db.prepare('SELECT lang FROM users WHERE id = ?').get(userId)?.lang;
  const g = await geocode(p.city, lang).catch(() => null);
  if (!g) return null;
  db.prepare('UPDATE coach_profiles SET lat = ?, lon = ? WHERE user_id = ?').run(g.lat, g.lon, userId);
  return { ...p, lat: g.lat, lon: g.lon };
}

/** { city, days: { ymd: presented day } } for the athlete, or null (no city / no forecast). */
export async function weatherFor(userId) {
  const place = await placeOf(userId);
  if (!place) return null;
  const data = await forecast(place.lat, place.lon);
  if (!data) return null;
  return { city: place.city, data };
}

/** Adds `weather` to each planned session within the forecast. */
export function attach(w, sessions) {
  if (!w) return sessions;
  return sessions.map((s) => {
    const day = w.data.days[s.date];
    return day ? { ...s, weather: present(day, s.activity_id ? null : s.sport, nowHourAt(w.data, s.date)) } : s;
  });
}

/** Daily overview for the calendar strip. */
export function overview(w) {
  if (!w) return null;
  return Object.fromEntries(Object.values(w.data.days).map((d) => [d.date, { code: d.code, tmax: d.tmax, tmin: d.tmin, rain_prob: d.rain_prob }]));
}

const hrs = (r) => (r ? `${r[0]}-${r[1]}h` : '');
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Forecast as text for the coach, for the dates given (or the next 7 days). */
export async function weatherText(userId, dates = null) {
  const w = await weatherFor(userId).catch(() => null);
  if (!w) return null;
  const want = dates ? new Set(dates) : null;
  const days = Object.values(w.data.days).filter((d) => (want ? want.has(d.date) : true)).slice(0, want ? 16 : 7);
  if (!days.length) return null;
  const lines = days.map((d) => {
    const p = present(d, 'run', nowHourAt(w.data, d.date));
    const sky = d.code >= 95 ? 'thunderstorms' : SNOWY(d.code) ? 'snow' : RAINY(d.code) ? 'rain' : d.code >= 45 && d.code <= 48 ? 'fog' : d.code >= 2 ? 'cloudy' : 'sunny';
    return `- ${d.date} ${WEEKDAY[new Date(d.date + 'T00:00:00Z').getUTCDay()]}: ${sky}, ${Math.round(d.tmin)}-${Math.round(d.tmax)} °C, rain ${d.rain_prob}% (${p.rain_mm} mm), wind ${p.wind} km/h`
      + `${p.wet ? `, wettest ${hrs(p.wet)}` : ''}${p.dry ? `, dry ${hrs(p.dry)}` : ''}${p.warn ? ` -> ${p.warn.toUpperCase()} for outdoor training` : ''}`;
  });
  return `WEATHER FORECAST for ${w.city} (only these days are known)\n${lines.join('\n')}`;
}
