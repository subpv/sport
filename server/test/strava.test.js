import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { startFakeStrava } from './fixtures/fake-strava.js';

const PORT = 20000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}/api`;
let srv, dir, fake;

const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(B + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* html */ }
  return { status: r.status, body: json, text, location: r.headers.get('location') };
};
const waitIdle = async (token) => { for (let i = 0; i < 100; i++) { const s = (await call('/strava', { token })).body; if (!s.syncing) return s; await new Promise((r) => setTimeout(r, 100)); } throw new Error('sync never finished'); };

before(async () => {
  fake = await startFakeStrava();
  dir = mkdtempSync(join(tmpdir(), 'sport-strava-'));
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, DATA_DIR: dir, PORT, COACH_MODE: 'mock', HOME: dir, GARMIN_SYNC_MIN: '0',
      STRAVA_CLIENT_ID: 'cid', STRAVA_CLIENT_SECRET: 'csecret', STRAVA_OAUTH_URL: fake.url, STRAVA_API_URL: `${fake.url}/api/v3` },
    stdio: 'inherit',
  });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/health'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
});
after(() => { srv?.kill(); fake?.server.close(); rmSync(dir, { recursive: true, force: true }); });

test('strava connect, import once, rate limit resume, auto toggle, unlink', async () => {
  const { body: u } = await call('/register', { method: 'POST', body: { username: 'marlo', password: 'secret123' } });
  const token = u.token;
  let r = await call('/strava', { token });
  assert.equal(r.body.configured, true);
  assert.equal(r.body.linked, false);

  // a phone recording that Strava also has -> must not be imported twice
  await call('/activities', { method: 'POST', token, body: { sport: 'other', elapsed_s: 3000, start_time: new Date(Date.now() - 2 * 86400e3 + 120e3).toISOString() } });

  // import 1 year, only once; Strava's limit hits after 0 stream calls
  fake.state.limitStreamsAfter = 0;
  r = await call('/strava/connect', { method: 'POST', token, body: { days: 365, auto: false, web: false } });
  const auth = new URL(r.body.url);
  assert.equal(auth.searchParams.get('client_id'), 'cid');
  assert.match(auth.searchParams.get('redirect_uri'), /\/api\/strava\/callback$/);
  assert.match(auth.searchParams.get('scope'), /activity:read_all/);
  const st = auth.searchParams.get('state');

  // bad state is refused; good one shows the "go back to the app" page
  r = await call(`/strava/callback?state=nope&code=good-code&scope=read,activity:read_all`);
  assert.equal(r.status, 400);
  r = await call(`/strava/callback?state=${st}&code=good-code&scope=read,activity:read_all`);
  assert.equal(r.status, 200);
  assert.match(r.text, /Strava connected/);

  let s = await waitIdle(token);
  assert.equal(s.linked, true);
  assert.equal(s.athlete, 'Marlo S');
  assert.equal(s.auto, false);
  assert.equal(s.status, 'limited', 'paused by the rate limit');
  assert.equal(s.done, 0);
  assert.equal(fake.state.refreshes, 1, 'expired token was refreshed');

  // limit lifted: the unfinished one-time import carries on
  fake.state.limitStreamsAfter = Infinity;
  r = await call('/strava/sync', { method: 'POST', token });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  s = r.body.status;
  assert.equal(s.status, 'ok');
  assert.equal(s.done, 1);
  assert.equal(s.imported, 2, 'run + old ride (leg day was a twin, the walk is older than a year)');

  const acts = (await call('/activities?limit=50', { token })).body;
  const run = acts.find((a) => a.title === 'Strava Lunch Run');
  assert.ok(run && run.source === 'strava' && run.sport === 'run');
  assert.ok(run.route?.length > 10, 'GPS stream imported');
  assert.match(run.description, /Avg HR 160/);
  assert.equal(acts.find((a) => a.title === 'Old Ride')?.sport, 'ride');
  assert.ok(!acts.some((a) => a.title === 'Leg Day'), 'twin of the phone recording skipped');

  r = await call('/strava/sync', { method: 'POST', token });
  assert.equal(r.body.imported, 0, 'nothing twice');

  r = await call('/strava', { method: 'PUT', token, body: { auto: true } });
  assert.equal(r.body.auto, true);

  const raw = readFileSync(join(dir, 'sport.db')).toString('latin1');
  assert.ok(!raw.includes('rt-1'), 'refresh token not stored in plain text');

  r = await call('/strava', { method: 'DELETE', token });
  assert.equal(r.body.linked, false);
  assert.equal(fake.state.deauth, 1);
});

test('web login goes back to settings; cancelled login', async () => {
  const { body: u } = await call('/register', { method: 'POST', body: { username: 'kim', password: 'secret123' } });
  let r = await call('/strava/connect', { method: 'POST', token: u.token, body: { days: 0, web: true } });
  const st = new URL(r.body.url).searchParams.get('state');
  r = await call(`/strava/callback?state=${st}&error=access_denied`);
  assert.match(r.text, /Not connected/);
  r = await call('/strava/connect', { method: 'POST', token: u.token, body: { days: 0, web: true } });
  r = await call(`/strava/callback?state=${new URL(r.body.url).searchParams.get('state')}&code=good-code&scope=read,activity:read_all`);
  assert.equal(r.status, 302);
  assert.equal(r.location, '/#/settings');
});
