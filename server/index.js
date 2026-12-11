import express from 'express';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { db } from './db.js';
import { migrate } from './migrate.js';
import './lib/cleanup.js'; // one-time tidy-ups of older data
import { authenticate } from './auth.js';
import users from './routes/users.js';
import activities from './routes/activities.js';
import stats from './routes/stats.js';
import gyms from './routes/gyms.js';
import coach from './routes/coach.js';
import garmin from './routes/garmin.js';
import strava, { stravaCallback } from './routes/strava.js';
import body from './routes/body.js';
import widget from './routes/widget.js';
import feedback from './routes/feedback.js';
import { startGarminSync } from './garmin/sync.js';
import { existsSync, readFileSync } from 'node:fs';
import { webManifest } from './lib/webmanifest.js';

const app = express();
const webDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');

app.disable('x-powered-by');
app.set('trust proxy', true);

// The Android and desktop apps load the UI from their own origin and call this API
// with a bearer token (no cookies), so allowing any origin is safe here.
app.use('/api', (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Lang');
  res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '20mb' })); // long GPS tracks

const version = { version: process.env.SPORT_VERSION || 'dev', commit: (process.env.SPORT_COMMIT || 'local').slice(0, 7) };
app.get('/api/health', (req, res) => res.json({ ok: true, name: config.appName, ...version }));
app.get('/api/strava/callback', stravaCallback); // public: Strava sends the browser here
app.use('/api', feedback); // checks logins per route (the admin list also takes a feedback key)
app.use('/api', users);
app.use('/api', authenticate, activities, stats, gyms, coach, garmin, strava, body, widget);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Android app updates (public, no login): the app compares its version with latest.json and downloads
// sport.apk in one tap. Release builds bake both into the image (apk/); without them the app just stays as is.
const apkDir = config.apkDir;
app.get('/app/latest.json', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store');
  const file = join(apkDir, 'latest.json');
  if (!existsSync(file) || !existsSync(join(apkDir, 'sport.apk'))) return res.status(404).json({ error: 'No app update on this server' });
  try {
    const info = JSON.parse(readFileSync(file, 'utf8'));
    res.json({ ...info, apk: `/app/sport.apk?v=${encodeURIComponent(info.version)}` });
  } catch { res.status(500).json({ error: 'Bad latest.json' }); }
});
app.get('/app/sport.apk', (req, res) => {
  const file = join(apkDir, 'sport.apk');
  if (!existsSync(file)) return res.status(404).json({ error: 'No app update on this server' });
  res.set('Access-Control-Allow-Origin', '*');
  res.type('application/vnd.android.package-archive').sendFile(file, { headers: { 'Content-Disposition': 'attachment; filename="Sport.apk"' } });
});

// Live updates of the app's interface (public, like the web UI itself): what web/ holds right now, with hashes,
// so the app fetches only what changed. Built once per image; recomputed in development, where files change.
let manifest = null;
app.get('/app/web.json', (req, res) => {
  if (!manifest || version.version === 'dev') manifest = webManifest(webDir, version.version);
  res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store').json(manifest);
});

// Page + code: browsers check for a newer copy every time (cheap 304s), so an update shows up straight away.
// Fonts, icons and vendored libraries rarely change: cache those for a day.
app.use(express.static(webDir, {
  index: 'index.html',
  setHeaders: (res, file) => res.set('Cache-Control', /[\\/](fonts|icons|vendor)[\\/]/.test(file) ? 'public, max-age=86400' : 'no-cache'),
}));
// Invite links (sport.example.com/join/abc123) open the sign-up page with the invitation filled in.
app.get('/join/:ref', (req, res) => res.redirect(302, `/#/join/${encodeURIComponent(String(req.params.ref).replace(/[^\w-]/g, ''))}`));
app.get(/^\/(?!api\/).*/, (req, res) => res.set('Cache-Control', 'no-cache').sendFile(join(webDir, 'index.html')));

app.use((err, req, res, next) => {
  console.error(err);
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || 500;
  res.status(status).json({ error: status === 413 ? `File too large (max ${config.maxUploadMb} MB)` : err.expose ? err.message : 'Server error' });
});

startGarminSync();
migrate();
const server = app.listen(config.port, () => {
  console.log(`[sport] listening on :${config.port}, data in ${config.dataDir}, coach mode: ${config.coachMode}`);
});

// Docker / Watchtower stop the container with SIGTERM. Node as PID 1 ignores it unless we listen,
// so without this every update waited 30 s and then got killed.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`[sport] ${sig}: shutting down`);
    server.close();
    server.closeIdleConnections?.();
    try { db.close(); } catch { /* already closed */ }
    setTimeout(() => process.exit(0), 300).unref();
  });
}
