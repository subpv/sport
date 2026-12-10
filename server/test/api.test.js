import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(), 'sport-test-'));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}/api`;
let srv, token = '';

const call = async (method, path, body) => {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const waitJob = async (id) => { for (;;) { const j = (await call('GET', `/coach/jobs/${id}`)).body; if (['done', 'error'].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 100)); } };

before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, DATA_DIR: dir, PORT, COACH_MODE: 'mock', INVITE_CODE: 'secret', HOME: dir }, stdio: 'inherit' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/health`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
});
after(() => { srv.kill(); rmSync(dir, { recursive: true, force: true }); });

test('first user needs no invite, second does', async () => {
  token = (await call('POST', '/register', { username: 'alice', password: 'secret1' })).body.token;
  assert.ok(token);
  assert.equal((await call('POST', '/register', { username: 'bob', password: 'secret1' })).status, 403);
  assert.equal((await call('POST', '/register', { username: 'bob', password: 'secret1', invite: 'secret' })).status, 200);
});

test('activity save computes stats, trophies and is idempotent', async () => {
  const track = Array.from({ length: 1801 }, (_, i) => [52 + i * 0.00003, 4.9, 10, i, 0]);
  const r = await call('POST', '/activities', { sport: 'run', track, elapsed_s: 1800, tz_offset_min: 60, client_uuid: 'abc' });
  assert.equal(r.status, 201);
  assert.ok(r.body.activity.distance_m > 6000);
  assert.ok(r.body.newTrophies.some((t) => t.id === 'run-5k'));
  const again = await call('POST', '/activities', { sport: 'run', track, client_uuid: 'abc' });
  assert.equal(again.body.duplicate, true);
  assert.equal((await call('GET', '/activities')).body.length, 1);
});

test('coach plan and gym workout (mock)', async () => {
  const gym = (await call('POST', '/gyms', { name: 'Test Gym' })).body;
  await call('POST', `/gyms/${gym.id}/equipment`, [{ name: 'Dumbbells', category: 'dumbbell', min_kg: 2, max_kg: 30, step_kg: 2 }]);
  assert.equal((await call('POST', '/coach/plan', { weeks: 2 })).status, 400); // profile needed first
  await call('PUT', '/coach/profile', { sports: ['run', 'gym'], goals: 'test', gym_id: gym.id });
  const plan = await waitJob((await call('POST', '/coach/plan', { weeks: 2 })).body.job);
  assert.equal(plan.status, 'done', plan.error);
  assert.ok((await call('GET', '/coach/plan')).body.sessions.length > 0);
  const w = await waitJob((await call('POST', '/coach/workout', {})).body.job);
  const s = (await call('GET', `/coach/sessions/${w.result.session_id}`)).body;
  assert.ok(s.details.exercises.length > 0);
});

test('private activities are hidden from others', async () => {
  const a = (await call('POST', '/activities', { sport: 'other', elapsed_s: 600, visibility: 'private' })).body.activity;
  const mine = token;
  token = (await call('POST', '/login', { username: 'bob', password: 'secret1' })).body.token;
  assert.equal((await call('GET', `/activities/${a.id}`)).status, 404);
  token = mine;
});

// keep last: it locks out 127.0.0.1
test('password guessing is slowed down', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/login', { username: 'alice', password: 'nope' + i })).status, 401);
  const r = await call('POST', '/login', { username: 'alice', password: 'secret1' });
  assert.equal(r.status, 429);
  assert.match(r.body.error, /Too many attempts/);
});
