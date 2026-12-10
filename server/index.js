import express from 'express';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import './db.js';
import { authenticate } from './auth.js';
import users from './routes/users.js';
import activities from './routes/activities.js';
import stats from './routes/stats.js';
import gyms from './routes/gyms.js';
import coach from './routes/coach.js';
import garmin from './routes/garmin.js';
import { startGarminSync } from './garmin/sync.js';

const app = express();
const webDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');

app.disable('x-powered-by');
app.set('trust proxy', true);

// The Android and desktop apps load the UI from their own origin and call this API
// with a bearer token (no cookies), so allowing any origin is safe here.
app.use('/api', (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '20mb' })); // long GPS tracks

app.get('/api/health', (req, res) => res.json({ ok: true, name: config.appName }));
app.use('/api', users);
app.use('/api', authenticate, activities, stats, gyms, coach, garmin);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use(express.static(webDir, { index: 'index.html', maxAge: '1h' }));
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(join(webDir, 'index.html')));

app.use((err, req, res, next) => {
  console.error(err);
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || 500;
  res.status(status).json({ error: status === 413 ? `File too large (max ${config.maxUploadMb} MB)` : err.expose ? err.message : 'Server error' });
});

startGarminSync();
app.listen(config.port, () => {
  console.log(`[sport] listening on :${config.port}, data in ${config.dataDir}, coach mode: ${config.coachMode}`);
});
