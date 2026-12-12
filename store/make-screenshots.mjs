// Makes the BrochStore screenshots (store/screenshots/01…): run `npm ci && node store/make-screenshots.mjs` in the repo root.
// Starts the server with the test coach, an empty temporary data folder and invented sample people, workouts and a
// training plan, then photographs the app in a Pixel 7 (portrait), German UI. Nothing real is used or changed.
// Needs Chromium: `npx playwright-core install chromium` once, or CHROMIUM_PATH=/path/to/chrome.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { chromium, devices } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'store', 'screenshots');
const dataDir = mkdtempSync(join(tmpdir(), 'sport-shots-'));
const port = 21000 + Math.floor(Math.random() * 10000);
const B = `http://localhost:${port}`;
const INVITE = 'demo';
const MAX_BYTES = 1_000_000; // the store wants each picture under 1 MB

// ---------- server (test coach, temporary data) ----------
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, INVITE_CODE: INVITE, COACH_MODE: 'mock', FLYOVER: 'off', APP_NAME: 'Sport' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const stopServer = () => { try { server.kill(); } catch {} };
process.on('exit', stopServer); // also when something below fails
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
await new Promise((ok, fail) => {
  const t = setTimeout(() => fail(new Error('server did not start')), 20000);
  server.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(t); ok(); } });
  server.on('exit', (c) => fail(new Error(`server exited (${c})`)));
});

const api = async (method, path, body, token) => {
  const r = await fetch(`${B}/api${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(j)}`);
  return j;
};
const person = async (username, name, color) => {
  const { token } = await api('POST', '/register', { username, password: 'beispiel123', display_name: name, invite: INVITE });
  await api('PATCH', '/me', { lang: 'de', display_name: name, avatar_color: color }, token);
  const { user } = await api('GET', '/me', null, token);
  return { token, id: user.id, name, call: (m, p, b) => api(m, p, b, token) };
};

// ---------- invented routes in Hamburg (a loop is closed automatically) ----------
const ROUTES = {
  alster: [[53.5596, 10.0009], [53.5612, 10.0063], [53.5641, 10.0104], [53.5688, 10.0122], [53.5735, 10.0112], [53.5772, 10.0086],
    [53.5801, 10.0042], [53.5806, 9.9992], [53.5788, 9.9958], [53.5752, 9.9937], [53.5712, 9.9929], [53.5672, 9.9934], [53.5636, 9.9951], [53.5608, 9.9975]],
  stadtpark: [[53.5958, 10.0108], [53.5976, 10.0172], [53.5987, 10.0236], [53.5979, 10.0312], [53.5953, 10.0349], [53.5925, 10.0331],
    [53.5907, 10.0268], [53.5903, 10.0197], [53.5917, 10.0139], [53.5938, 10.0110]],
  elbe: [[53.5452, 9.9512], [53.5446, 9.9372], [53.5440, 9.9205], [53.5452, 9.9050], [53.5469, 9.8880], [53.5481, 9.8710],
    [53.5503, 9.8560], [53.5531, 9.8400], [53.5559, 9.8250], [53.5584, 9.8110], [53.5597, 9.8020]],
};
const dist = (a, b) => { const R = 6371000, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2)); };
/** GPS points every second: laps of a loop (or out and back), at pace s/km with a little wobble. */
function track(name, { laps = 1, pace = 330, seed = 1, outAndBack = false } = {}) {
  let pts = ROUTES[name];
  pts = outAndBack ? [...pts, ...pts.slice(0, -1).reverse()] : [...pts, pts[0]];
  let path = []; for (let l = 0; l < laps; l++) path = path.concat(l ? pts.slice(1) : pts);
  const out = []; let t = 0, rnd = seed;
  const noise = () => { rnd = (rnd * 9301 + 49297) % 233280; return rnd / 233280 - 0.5; };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], d = dist(a, b), v = 1000 / pace;
    for (let s = 0; s < d; s += v * (1 + noise() * 0.12)) {
      const f = s / d;
      out.push([a[0] + (b[0] - a[0]) * f + noise() * 0.00002, a[1] + (b[1] - a[1]) * f + noise() * 0.00002, 8 + 6 * Math.sin(out.length / 300) + noise(), t++, 0]);
    }
  }
  return out;
}
const day = (daysAgo, hour, min = 0) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour, min, 0, 0); return d.toISOString(); };
const tz = -new Date().getTimezoneOffset();

// ---------- sample people and workouts ----------
const lena = await person('lena', 'Lena Berger', '#f76707');
const tom = await person('tom', 'Tom Hansen', '#4f9dff');
const mia = await person('mia', 'Mia Schulz', '#e9879a');
const felix = await person('felix', 'Felix Wagner', '#4caf98');
const all = [lena, tom, mia, felix]; // everyone is friends with everyone
for (const a of all) for (const b of all) if (a.id < b.id) { await a.call('POST', `/friends/${b.id}`); await b.call('POST', `/friends/${a.id}`); }

await lena.call('PUT', '/coach/profile', { sports: ['run', 'gym'], goals: 'Im Frühjahr einen Halbmarathon unter 2 Stunden laufen', level: 'intermediate', days_per_week: 3, session_min: 50, preferred_days: [2, 4, 6] });

const exercises = (rows) => rows.map(([name, kg, reps, n = 3]) => ({ name, effort: 'ok', sets: Array.from({ length: n }, () => ({ reps, weight_kg: kg, done: true })) }));
const add = (u, b) => u.call('POST', '/activities', { tz_offset_min: tz, ...b });
// Lena: about 3 workouts a week for 8 weeks, faster over time -> streak, heatmap, records, trophies
for (let w = 8; w >= 1; w--) {
  const faster = (8 - w) * 4;
  await add(lena, { sport: 'run', title: 'Runde um die Alster', start_time: day(w * 7 + 2, 7, 10), track: track('alster', { pace: 352 - faster, seed: w }) });
  await add(lena, { sport: 'gym', title: 'Krafttraining', start_time: day(w * 7 + 4, 18, 30), elapsed_s: 3000,
    gym: { exercises: exercises([['Kniebeuge', 40 + (8 - w) * 2.5, 8], ['Kreuzheben', 50 + (8 - w) * 2.5, 6], ['Rudern am Kabel', 30, 10], ['Schulterdrücken', 12, 10]]) } });
  if (w % 2 === 0) await add(lena, { sport: 'run', title: 'Lange Runde', start_time: day(w * 7, 9, 30), track: track('alster', { laps: 2, pace: 372 - faster, seed: w + 20 }) });
  else await add(lena, { sport: 'ride', title: 'Radtour an der Elbe', start_time: day(w * 7, 10, 0), track: track('elbe', { pace: 140, seed: w + 40, outAndBack: true }) });
}
await add(lena, { sport: 'gym', title: 'Krafttraining', start_time: day(4, 18, 30), elapsed_s: 2900,
  gym: { exercises: exercises([['Kniebeuge', 60, 8], ['Kreuzheben', 70, 6], ['Rudern am Kabel', 32.5, 10], ['Schulterdrücken', 14, 10]]) } });
const best = (await add(lena, { sport: 'run', title: 'Neue Bestzeit über 10 km 🎉', description: 'Kalt, aber perfekt zum Laufen. Die letzten 2 km nochmal Gas gegeben!', start_time: day(1, 8, 0), feeling: 5,
  track: track('alster', { laps: 2, pace: 305, seed: 99 }).slice(0, 3100) })).activity;

const tomRun = (await add(tom, { sport: 'run', title: 'Stadtpark mit Intervallen', start_time: day(0, 7, 45), track: track('stadtpark', { laps: 3, pace: 290, seed: 7 }) })).activity;
const felixRide = (await add(felix, { sport: 'ride', title: 'Nach Blankenese und zurück', start_time: day(2, 14, 0), track: track('elbe', { pace: 125, seed: 8, outAndBack: true }) })).activity;
const miaRun = (await add(mia, { sport: 'run', title: 'Lockerer Feierabendlauf', start_time: day(0, 17, 20), track: track('alster', { pace: 365, seed: 5 }) })).activity;
for (let i = 1; i < 6; i++) { await add(tom, { sport: 'run', start_time: day(i * 3, 7), track: track('stadtpark', { laps: 2, pace: 300, seed: i }) }); await add(mia, { sport: 'walk', title: 'Spaziergang', start_time: day(i * 4, 12), track: track('stadtpark', { pace: 720, seed: i + 3 }) }); }

for (const [u, a] of [[lena, tomRun], [mia, tomRun], [felix, tomRun], [lena, miaRun], [tom, best], [mia, best], [felix, best], [lena, felixRide]]) await u.call('POST', `/activities/${a.id}/kudos`);
await tom.call('POST', `/activities/${best.id}/comments`, { text: 'Wahnsinn, Glückwunsch! 🔥' });
await mia.call('POST', `/activities/${best.id}/comments`, { text: 'Nächstes Mal laufe ich mit!' });
await lena.call('POST', `/activities/${tomRun.id}/comments`, { text: 'Starkes Tempo!' });

// ---------- training plan: made by the test coach, then given German texts ----------
const { job } = await lena.call('POST', '/coach/plan', {});
for (let i = 0; i < 100; i++) { const j = await lena.call('GET', `/coach/jobs/${job?.id || job}`); if (['done', 'error'].includes(j.status)) break; await new Promise((r) => setTimeout(r, 200)); }
const db = new DatabaseSync(join(dataDir, 'sport.db'));
db.exec('PRAGMA busy_timeout = 5000');
for (const p of db.prepare('SELECT id, raw FROM plans WHERE user_id = ?').all(lena.id)) {
  const raw = JSON.parse(p.raw);
  raw.name = 'Halbmarathon-Plan';
  raw.summary = 'Drei Einheiten pro Woche: ein lockerer Lauf, Intervalle für das Tempo und Krafttraining für stabile Beine.';
  raw.weekly_focus = ['Grundlagen', 'Grundlagen', 'Tempo', 'Erholung'];
  db.prepare('UPDATE plans SET name = ?, summary = ?, raw = ? WHERE id = ?').run(raw.name, raw.summary, JSON.stringify(raw), p.id);
}
const DE = {
  'Easy run': ['Lockerer Lauf', 'Ruhig laufen, du solltest dich dabei noch unterhalten können.'],
  Intervals: ['Intervalle', 'Nach 10 Minuten Einlaufen: 5 × 1 km zügig, dazwischen 2 Minuten locker traben.'],
  'Full body strength': ['Krafttraining Ganzkörper', 'Große Übungen, ruhig und sauber ausgeführt.'],
};
const EX = { 'Barbell Back Squat': 'Kniebeuge mit Langhantel', 'Dumbbell Bench Press': 'Bankdrücken mit Kurzhanteln', 'Lat Pulldown': 'Latziehen', Plank: 'Unterarmstütz' };
for (const s of db.prepare('SELECT id, title, details FROM plan_sessions WHERE user_id = ?').all(lena.id)) {
  const [title, description] = DE[s.title] || [s.title, ''];
  const d = JSON.parse(s.details);
  Object.assign(d, { title, description, target: d.target?.replace('on reps', 'pro km') ?? null, intervals: d.intervals ? '5 × 1 km, 2 Min. Trabpause' : null,
    exercises: (d.exercises || []).map((e) => ({ ...e, name: EX[e.name] || e.name, notes: '' })) });
  db.prepare('UPDATE plan_sessions SET title = ?, details = ? WHERE id = ?').run(title, JSON.stringify(d), s.id);
}
const msg = db.prepare("INSERT INTO coach_messages (user_id, role, content, created_at) VALUES (?, ?, ?, datetime('now', ?))");
msg.run(lena.id, 'coach', 'Starker Lauf gestern, deine schnellste Zeit über 10 km bisher! 💪 Heute steht nur ein lockerer Lauf an, ganz entspannt.', '-20 minutes');
msg.run(lena.id, 'user', 'Danke! Soll ich bei Regen lieber aufs Laufband?', '-12 minutes');
msg.run(lena.id, 'coach', 'Bei leichtem Regen ruhig draußen laufen, das härtet ab. Nur bei Sturm aufs Laufband, gleiche Zeit, 1 % Steigung.', '-11 minutes');
msg.run(lena.id, 'user', 'Und was mache ich am Mittwoch im Gym?', '-5 minutes');
msg.run(lena.id, 'coach', 'Ganzkörper, ca. 50 Minuten:\n- Kniebeuge 4 × 8 mit 62,5 kg\n- Bankdrücken 3 × 10 mit 2 × 14 kg\n- Latziehen 3 × 12 mit 40 kg\n- Unterarmstütz 3 × 45 Sekunden', '-4 minutes');
// the coach has already commented on the newest run (otherwise the chat would show it thinking)
db.prepare("INSERT INTO coach_jobs (id, user_id, kind, status, input, result, finished_at) VALUES ('demo-feedback', ?, 'feedback', 'done', ?, '', datetime('now'))")
  .run(lena.id, JSON.stringify({ activity_id: best.id }));
db.close();

// ---------- photos ----------
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy; // only where the internet goes through a proxy (maps)
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), ...(proxy ? { proxy: { server: proxy, bypass: 'localhost' } } : {}) });
const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'de-DE', timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone, ignoreHTTPSErrors: !!proxy });
// like the Android app, which draws edge to edge: room for the status bar on top and the gesture bar below
await ctx.addInitScript(({ token, id }) => {
  localStorage.setItem('token', token); localStorage.setItem('lang', 'de'); localStorage.setItem('sfx-off', '1');
  localStorage.setItem(`welcome-skip-${id}`, '1'); localStorage.setItem('fb-told', '1');
  document.addEventListener('DOMContentLoaded', () => document.documentElement.style.cssText += ';--safe-t:24px;--safe-b:12px');
}, { token: lena.token, id: lena.id });
// the test coach calls itself "test mode" in the header; the real one shows just "Powered by Claude"
await ctx.route(/\/api\/coach\/limits/, async (route) => {
  const r = await route.fetch();
  await route.fulfill({ response: r, body: (await r.text()).replaceAll('"mock"', 'null') });
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.warn('page error:', e.message));

/** Opens a screen, waits until it is drawn (maps included) and nothing is loading, then saves it. */
async function shot(n, hash, { ready = '#view > *', before } = {}) {
  await page.goto(`${B}/${hash}`);
  await page.waitForSelector(ready, { timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector('#view .spinner, #view .skeleton, #view .loading'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => [...document.querySelectorAll('.maplibregl-map')].every((m) => m.dataset.loaded || m._idle !== false), null, { timeout: 5000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => window.scrollTo(0, 0)); // the app keeps the scroll position between pages
  if (before) await before(page);
  await page.waitForTimeout(1500); // maps fade in, the streak flame settles
  const file = join(outDir, `${String(n).padStart(2, '0')}`);
  const png = await page.screenshot({ animations: 'disabled' });
  if (png.length <= MAX_BYTES) { writeFileSync(`${file}.png`, png); console.log(`${file}.png  ${(png.length / 1e6).toFixed(2)} MB`); return; }
  // too big as PNG: let the browser turn it into WebP
  const webp = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
    for (const q of [0.9, 0.82, 0.75]) { const u = c.toDataURL('image/webp', q); if (u.length * 0.75 < 1_000_000) return u.split(',')[1]; }
    return c.toDataURL('image/webp', 0.65).split(',')[1];
  }, png.toString('base64'));
  writeFileSync(`${file}.webp`, Buffer.from(webp, 'base64'));
  console.log(`${file}.webp  ${(Buffer.from(webp, 'base64').length / 1e6).toFixed(2)} MB`);
}

mkdirSync(outDir, { recursive: true });
const SHOTS = [
  ['#/', {}],                                   // 01 start: streak, this week, today's session, friends
  [`#/activity/${best.id}`, {}],                 // 02 a run: map, distance, pace
  ['#/coach', { before: (p) => p.click('#next') }], // 03 coach: next week of the training plan
  ['#/stats', { before: (p) => p.getByText('Monat', { exact: true }).click() }], // 04 statistics: streak, heatmap, this month
  ['#/coach/chat', {}],                         // 05 chatting with the coach
  ['#/trophies', {}],                           // 06 trophies
];
// `node store/make-screenshots.mjs 2,5` makes only those pictures again
const only = process.argv[2] ? process.argv[2].split(',').map(Number) : null;
for (const f of readdirSync(outDir)) { const m = f.match(/^(\d+)\.(png|webp)$/); if (m && (!only || only.includes(Number(m[1])))) rmSync(join(outDir, f)); }
for (const [i, [hash, o]] of SHOTS.entries()) if (!only || only.includes(i + 1)) await shot(i + 1, hash, o);

await browser.close();
server.kill();
rmSync(dataDir, { recursive: true, force: true });
