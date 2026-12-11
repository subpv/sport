// A stand-in for Open-Meteo (geocoding + forecast) for tests and local development:
//   node server/test/fixtures/fake-weather.js 8105
//   WEATHER_URL=http://127.0.0.1:8105/v1/forecast GEOCODE_URL=http://127.0.0.1:8105/v1/search
// Every place is dry today, rainy tomorrow from 13 to 19 h, stormy the day after, sunny later.
import { createServer } from 'node:http';

const PLACES = [
  { name: 'Berlin', latitude: 52.52437, longitude: 13.41053, country: 'Deutschland', country_code: 'DE', admin1: 'Berlin' },
  { name: 'Freiburg', latitude: 47.9959, longitude: 7.85222, country: 'Deutschland', country_code: 'DE', admin1: 'Baden-Württemberg' },
  { name: 'Freiburg', latitude: 46.80237, longitude: 7.15128, country: 'Schweiz', country_code: 'CH', admin1: 'Freiburg' },
];

export function forecastJson(start = new Date()) {
  const days = Array.from({ length: 16 }, (_, i) => new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i)).toISOString().slice(0, 10));
  const kind = (i) => (i === 1 ? 'rain' : i === 2 ? 'storm' : 'sun');
  const hourly = { time: [], precipitation_probability: [], precipitation: [] };
  days.forEach((d, i) => {
    for (let h = 0; h < 24; h++) {
      const wet = (kind(i) === 'rain' && h >= 13 && h < 19) || (kind(i) === 'storm' && h >= 10);
      hourly.time.push(`${d}T${String(h).padStart(2, '0')}:00`);
      hourly.precipitation_probability.push(wet ? 90 : 5);
      hourly.precipitation.push(wet ? 1.5 : 0);
    }
  });
  return {
    utc_offset_seconds: 0,
    daily: {
      time: days,
      weather_code: days.map((_, i) => ({ rain: 63, storm: 95, sun: 1 })[kind(i)]),
      temperature_2m_max: days.map(() => 14.2), temperature_2m_min: days.map(() => 6.1),
      precipitation_sum: days.map((_, i) => ({ rain: 9, storm: 21, sun: 0 })[kind(i)]),
      precipitation_probability_max: days.map((_, i) => (kind(i) === 'sun' ? 5 : 90)),
      wind_speed_10m_max: days.map((_, i) => (kind(i) === 'storm' ? 62 : 12)),
    },
    hourly,
  };
}

export function startFakeWeather(port = 0) {
  const calls = { search: 0, forecast: 0 };
  const srv = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    if (u.pathname === '/v1/search') {
      calls.search++;
      const q = (u.searchParams.get('name') || '').toLowerCase();
      return res.end(JSON.stringify({ results: PLACES.filter((p) => p.name.toLowerCase().startsWith(q)) }));
    }
    if (u.pathname === '/v1/forecast') { calls.forecast++; return res.end(JSON.stringify(forecastJson())); }
    res.statusCode = 404; res.end('{}');
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}/v1`, calls, close: () => srv.close() })));
}

if (process.argv[1]?.endsWith('fake-weather.js')) startFakeWeather(Number(process.argv[2]) || 8105).then((w) => console.log(`fake weather on ${w.url}`));
