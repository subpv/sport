import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { startFakeGarmin } from './fixtures/fake-garmin.js';

const PORT = 19000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}/api`;
let srv, dir, fake;
const twinStart = Date.now() - 3 * 86400000;

const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

before(async () => {
  fake = await startFakeGarmin({ twinStart });
  dir = mkdtempSync(join(tmpdir(), 'sport-garmin-'));
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, DATA_DIR: dir, PORT, COACH_MODE: 'mock', HOME: dir, GARMIN_SYNC_MIN: '0',
      GARMIN_SSO_URL: fake.url, GARMIN_API_URL: fake.url, GARMIN_CONSUMER_URL: `${fake.url}/consumer.json` },
    stdio: 'inherit',
  });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/info'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
});
after(() => { srv?.kill(); fake?.server.close(); rmSync(dir, { recursive: true, force: true }); });

test('garmin link, import, dedupe, mfa, relink, unlink', async () => {
  const { body: u } = await call('/register', { method: 'POST', body: { username: 'gary', password: 'secret123', display_name: 'Gary' } });
  const token = u.token;
  // recorded on the phone at the same time as Garmin activity 1004
  await call('/activities', { method: 'POST', token, body: { sport: 'run', start_time: new Date(twinStart).toISOString(), elapsed_s: 1800, distance_m: 5000 } });

  let r = await call('/garmin', { token });
  assert.equal(r.body.linked, false);

  r = await call('/garmin/link', { method: 'POST', token, body: { email: 'run@test', password: 'nope' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'credentials');

  r = await call('/garmin/link', { method: 'POST', token, body: { email: 'run@test', password: 'pw', days: 7 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(fake.state.sigFailures, 0, 'OAuth1 signatures must verify');
  assert.equal(r.body.imported, 2);          // 1001 run + 1002 strength; 1003 too old
  assert.equal(r.body.skipped, 1);           // 1004 = phone twin
  assert.equal(r.body.status.garmin_user, 'Test Runner');
  assert.equal(r.body.status.status, 'ok');

  const feed = (await call('/activities?limit=50', { token })).body;
  const list = Array.isArray(feed) ? feed : feed.activities || feed.items;
  const run = list.find((a) => a.title === 'Watch Morning Run');
  const gym = list.find((a) => a.title === 'Strength');
  assert.ok(run && gym, 'imported activities in feed');
  assert.equal(run.sport, 'run');
  assert.equal(run.source, 'garmin');
  assert.ok(run.route && run.route.length > 10, 'GPS track imported');
  assert.match(run.description, /Avg HR 151/);
  assert.equal(gym.sport, 'gym');
  assert.equal(gym.elapsed_s, 2700);
  assert.equal(fake.state.gpxCalls, 1);

  r = await call('/garmin/sync', { method: 'POST', token });
  assert.equal(r.body.imported, 0, 'second sync imports nothing new');
  // deleted in Sport on purpose: the next sync must not bring it back
  assert.equal((await call(`/activities/${gym.id}`, { method: 'DELETE', token })).status, 200);
  r = await call('/garmin/sync', { method: 'POST', token });
  assert.equal(r.body.imported, 0, 'a deleted Garmin activity stays deleted');
  assert.equal((await call(`/activities/${gym.id}`, { token })).status, 404);

  // secrets at rest: no plain tokens or password in the database
  const raw = readFileSync(join(dir, 'sport.db')).toString('latin1');
  assert.ok(!raw.includes('os-1') && !raw.includes('ot-1'), 'oauth1 token not stored in plain text');

  // MFA flow for a second user
  const { body: u2 } = await call('/register', { method: 'POST', body: { username: 'mia', password: 'secret123', display_name: 'Mia' } });
  r = await call('/garmin/link', { method: 'POST', token: u2.token, body: { email: 'mfa@test', password: 'pw', days: 0 } });
  assert.equal(r.body.mfa, true);
  r = await call('/garmin/mfa', { method: 'POST', token: u2.token, body: { code: '000000' } });
  assert.equal(r.status, 400);
  r = await call('/garmin/mfa', { method: 'POST', token: u2.token, body: { code: '123456' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status.linked, true);
  assert.equal(r.body.imported, 0, 'days=0 imports nothing from the past');

  // Garmin revokes access -> status relink
  fake.state.revoked = true;
  r = await call('/garmin/sync', { method: 'POST', token });
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'relink');
  assert.equal((await call('/garmin', { token })).body.status, 'relink');
  fake.state.revoked = false;

  r = await call('/garmin', { method: 'DELETE', token });
  assert.equal(r.body.linked, false);

  // "All": the whole history, including the 30-day-old ride
  r = await call('/garmin/link', { method: 'POST', token, body: { email: 'run@test', password: 'pw', days: -1 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.imported, 1, 'old ride imported, nothing twice');
  assert.ok((await call('/activities?limit=50', { token })).body.some((a) => a.title === 'Old Ride'));
  // later syncs only look back 30 days, not the whole history again
  const from = Date.parse((await call('/garmin', { token })).body.import_from);
  assert.ok(Date.now() - from < 31 * 86400e3);
});
