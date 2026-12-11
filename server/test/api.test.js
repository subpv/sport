import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { startFakeWeather } from './fixtures/fake-weather.js';

const dir = mkdtempSync(join(tmpdir(), 'sport-test-'));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}/api`;
let srv, weather, token = '';

const call = async (method, path, body) => {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const waitJob = async (id) => { for (;;) { const j = (await call('GET', `/coach/jobs/${id}`)).body; if (['done', 'error'].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 100)); } };

before(async () => {
  weather = await startFakeWeather();
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, DATA_DIR: dir, PORT, COACH_MODE: 'mock', INVITE_CODE: 'secret', HOME: dir, WEATHER_URL: `${weather.url}/forecast`, GEOCODE_URL: `${weather.url}/search` }, stdio: 'inherit' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/health`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
});
after(() => { srv.kill(); weather.close(); rmSync(dir, { recursive: true, force: true }); });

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
  assert.equal(r.body.celebration.count, 1);
  assert.equal(r.body.celebration.streak.week.sessions, 1); // 1 of 2 days this week
  assert.equal(r.body.celebration.streak.week.current, 0);
  assert.deepEqual(r.body.celebration.prs, []); // nothing to beat yet
  const hy = r.body.celebration.hydration; // 30 min run at 12 km/h
  assert.ok(hy.drink_ml >= 500 && hy.drink_ml <= 1000, `drink ${hy.drink_ml}`);
  assert.ok(hy.drink_ml > hy.sweat_ml);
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
  // discarding a one-off coach workout removes it; planned sessions stay
  assert.equal((await call('DELETE', `/coach/sessions/${w.result.session_id}`)).body.deleted, true);
  assert.equal((await call('GET', `/coach/sessions/${w.result.session_id}`)).status, 404);
  const planned = (await call('GET', '/coach/plan')).body.sessions[0];
  assert.equal((await call('DELETE', `/coach/sessions/${planned.id}`)).body.deleted, false);
});

test('private activities are hidden from others', async () => {
  const a = (await call('POST', '/activities', { sport: 'other', elapsed_s: 600, visibility: 'private' })).body.activity;
  const mine = token;
  token = (await call('POST', '/login', { username: 'bob', password: 'secret1' })).body.token;
  assert.equal((await call('GET', `/activities/${a.id}`)).status, 404);
  token = mine;
});

test('comments show in the feed and can be liked by others', async () => {
  const a = (await call('POST', '/activities', { sport: 'run', elapsed_s: 900, distance_m: 2500 })).body.activity;
  const mine = token;
  for (const text of ['one', 'two', 'three', 'four']) await call('POST', `/activities/${a.id}/comments`, { text });
  const feed = (await call('GET', '/activities?limit=5')).body;
  const card = feed.find((x) => x.id === a.id);
  assert.equal(card.comment_count, 4);
  assert.deepEqual(card.comments_preview.map((c) => c.text), ['two', 'three', 'four'], 'newest 3, oldest first');
  const cid = card.comments_preview[0].id;
  assert.equal((await call('POST', `/comments/${cid}/like`)).status, 400, 'not your own');
  token = (await call('POST', '/login', { username: 'bob', password: 'secret1' })).body.token;
  // bob and alice aren't friends yet: alice's run is hidden from him
  assert.equal((await call('POST', `/comments/${cid}/like`)).status, 404);
  const alice = (await call('GET', '/friends')).body.others.find((u) => u.username === 'alice');
  assert.equal((await call('POST', `/friends/${alice.id}`)).body.relation, 'sent');
  token = mine;
  assert.equal((await call('GET', '/me')).body.user.friend_requests, 1);
  const bob = (await call('GET', '/friends')).body.incoming.find((u) => u.username === 'bob');
  assert.ok(bob, 'alice sees the request');
  assert.equal((await call('POST', `/friends/${bob.id}`)).body.relation, 'friends', 'asking back = accepting');
  token = (await call('POST', '/login', { username: 'bob', password: 'secret1' })).body.token;
  assert.deepEqual((await call('POST', `/comments/${cid}/like`)).body, { likes: 1, liked: true });
  const seen = (await call('GET', `/activities/${a.id}`)).body.comments.find((c) => c.id === cid);
  assert.equal(seen.likes, 1); assert.equal(seen.liked, true);
  assert.deepEqual((await call('POST', `/comments/${cid}/like`)).body, { likes: 0, liked: false }, 'tap again to unlike');
  token = mine;
});

test('profile picture upload, shown to others, removed', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
  const put = (body, type = 'image/jpeg') => fetch(B + '/me/avatar', { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': type }, body });
  assert.equal((await put(Buffer.from('<svg onload=alert(1)>'.repeat(10)), 'image/svg+xml')).status, 400, 'only JPEG');
  const r = await put(jpeg);
  assert.equal(r.status, 200);
  const { avatar_v } = await r.json();
  assert.ok(avatar_v > 0);
  const me = (await call('GET', '/me')).body.user;
  assert.equal(me.avatar_v, avatar_v);
  assert.ok((await call('GET', '/users')).body.find((u) => u.id === me.id).avatar_v);
  const img = await fetch(`${B}/avatars/${me.id}?v=${avatar_v}&token=${token}`);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal(Buffer.from(await img.arrayBuffer()).length, jpeg.length);
  assert.equal((await fetch(`${B}/avatars/${me.id}`)).status, 401, 'needs login');
  assert.equal((await call('DELETE', '/me/avatar')).body.avatar_v, null);
  assert.equal((await fetch(`${B}/avatars/${me.id}?token=${token}`)).status, 404);
});

// keep last: it locks out 127.0.0.1
test('body scans: upload is read by the coach, manual entry, private, delete', async () => {
  if (!(await call('GET', '/coach/profile')).body) await call('PUT', '/coach/profile', { sports: ['run'] });
  assert.equal((await call('GET', '/me')).body.user.has_profile, true); // onboarding done
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'scan.png');
  const up = await fetch(B + '/body/scan', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd });
  assert.equal(up.status, 201);
  const { scan, job } = await up.json();
  assert.equal(scan.status, 'reading');
  assert.equal((await waitJob(job)).status, 'done');
  let list = (await call('GET', '/body')).body;
  const read = list.find((s) => s.id === scan.id);
  assert.equal(read.status, 'ok');
  assert.equal(read.data.muscle_kg, 36.1);
  assert.equal(read.data.segments.trunk, 29.6);
  assert.equal((await call('GET', '/coach/profile')).body.weight_kg, 78.4); // the coach uses the newest weight

  // several files: pages of one scan, or one scan each
  const multi = async (mode) => {
    const f = new FormData();
    f.append('mode', mode);
    for (let i = 0; i < 2; i++) f.append('file', new Blob([png], { type: 'image/png' }), `p${i}.png`);
    const r = await (await fetch(B + '/body/scan', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: f })).json();
    for (const j of r.jobs) assert.equal((await waitJob(j)).status, 'done');
    return r.scans;
  };
  const paged = await multi('pages');
  assert.equal(paged.length, 1);
  assert.equal(paged[0].pages, 2);
  assert.equal((await fetch(`${B}/body/${paged[0].id}/file?page=1&token=${token}`)).status, 200);
  assert.equal((await fetch(`${B}/body/${paged[0].id}/file?page=2&token=${token}`)).status, 404);
  const sep = await multi('separate');
  assert.equal(sep.length, 2);
  assert.ok(sep.every((s) => s.pages === 1));
  for (const s of [...paged, ...sep]) assert.equal((await call('DELETE', `/body/${s.id}`)).status, 200);

  const bad = await call('POST', '/body', { data: { weight_kg: 'x', fat_pct: 400 } });
  assert.equal(bad.status, 400); // nothing plausible to save
  const fat90 = await call('POST', '/body', { data: { weight_kg: 80, fat_pct: 90 } });
  assert.equal(fat90.status, 400, 'an impossible value is refused, not silently dropped');
  assert.match(fat90.body.error, /Body fat must be between 1 and 75 %/);
  const heavy = await call('PUT', '/coach/profile', { sports: ['run'], weight_kg: 500 });
  assert.equal(heavy.status, 400, 'no silent clamping of the weight');
  assert.match(heavy.body.error, /Weight must be between 30 and 300 kg/);
  assert.equal((await call('GET', '/coach/profile')).body.weight_kg, 78.4, 'profile unchanged');
  const man = await call('POST', '/body', { measured_at: '2026-01-05', data: { weight_kg: 80.2, fat_pct: '18,5' } });
  assert.equal(man.status, 201);
  assert.equal(man.body.data.fat_pct, 18.5);
  const ed = await call('PATCH', `/body/${man.body.id}`, { data: { weight_kg: 81 } });
  assert.deepEqual(ed.body.data, { weight_kg: 81 });

  const file = await fetch(`${B}/body/${scan.id}/file?token=${token}`);
  assert.equal(file.status, 200);
  // nobody else can see or read them
  const other = (await call('POST', '/register', { username: 'body' + Date.now(), password: 'secret1', invite: 'secret' })).body.token;
  const asOther = (path) => fetch(B + path, { headers: { authorization: `Bearer ${other}` } });
  assert.deepEqual(await (await asOther('/body')).json(), []);
  assert.equal((await asOther(`/body/${scan.id}/file`)).status, 404);

  assert.equal((await call('DELETE', `/body/${man.body.id}`)).body.ok, true);
  list = (await call('GET', '/body')).body;
  assert.equal(list.length, 1);
});

test('password guessing is slowed down', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/login', { username: 'alice', password: 'nope' + i })).status, 401);
  const r = await call('POST', '/login', { username: 'alice', password: 'secret1' });
  assert.equal(r.status, 429);
  assert.match(r.body.error, /Too many attempts/);
});

test('city in the coach profile: rain warnings on outdoor sessions', async () => {
  assert.equal((await call('PUT', '/coach/profile', { sports: ['run'], city: 'Nowhereville' })).status, 400);
  const p = (await call('PUT', '/coach/profile', { sports: ['run', 'gym'], city: 'Freiburg, Schweiz' })).body;
  assert.equal(p.city, 'Freiburg, Schweiz');
  assert.ok(Math.abs(p.lat - 46.8) < 0.01);
  // a profile save without a city (onboarding) keeps it
  assert.equal((await call('PUT', '/coach/profile', { sports: ['run'] })).body.city, 'Freiburg, Schweiz');
  const plan = await waitJob((await call('POST', '/coach/plan', { weeks: 1 })).body.job);
  assert.equal(plan.status, 'done', plan.error);
  const got = (await call('GET', '/coach/plan')).body;
  assert.equal(got.city, 'Freiburg, Schweiz');
  assert.ok(Object.keys(got.weather).length >= 7);
  // move a run to tomorrow (rain 13-19 h) and one to the day after (storm)
  const runs = got.sessions.filter((s) => s.sport === 'run');
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  await call('PATCH', `/coach/sessions/${runs[0].id}`, { date: day(1) });
  await call('PATCH', `/coach/sessions/${runs[1].id}`, { date: day(2) });
  const up = (await call('GET', '/coach/upcoming?tz=0')).body.sessions;
  const r1 = up.find((s) => s.id === runs[0].id).weather, r2 = up.find((s) => s.id === runs[1].id).weather;
  assert.equal(r1.warn, 'rain');
  assert.deepEqual(r1.wet, [13, 19]);
  assert.deepEqual(r1.dry, [6, 13]);
  assert.equal(r2.warn, 'storm');
  const gym = got.sessions.find((s) => s.sport === 'gym' && s.weather);
  if (gym) assert.equal(gym.weather.warn, null); // indoors: no warning
  assert.ok(weather.calls.forecast <= 2, `forecast cached (${weather.calls.forecast} calls)`);
});

test('the coach answers in the language set in the app', async () => {
  const chat = async (lang) => {
    const r = await fetch(`${B}/coach/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-lang': lang }, body: JSON.stringify({ message: 'Hallo, wie geht es?' }) });
    return (await waitJob((await r.json()).job)).result.reply;
  };
  assert.match(await chat('de'), /Mock-Coach hier/);
  assert.equal((await call('GET', '/me')).body.user.lang, 'de');
  assert.match(await chat('en'), /Mock coach here/); // German message, English app: English reply
});

test('birthday sets the age; body details are kept when the coach profile is saved', async () => {
  const y = new Date().getFullYear() - 23;
  const today = new Date();
  // the day after today, 23 years ago: still 22
  const next = new Date(today.getTime() + 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  const before23 = `${y}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
  let p = (await call('PATCH', '/coach/profile', { birthdate: `${y}-01-01`, height_cm: 181, sex: 'female' })).body;
  assert.equal(p.age, 23);
  assert.equal(p.birthdate, `${y}-01-01`);
  if (next.getFullYear() === today.getFullYear()) assert.equal((await call('PATCH', '/coach/profile', { birthdate: before23 })).body.age, 22);
  await call('PATCH', '/coach/profile', { birthdate: `${y}-01-01` });
  assert.equal((await call('PATCH', '/coach/profile', { birthdate: 'soon' })).status, 400);
  // the coach form no longer sends body details: they stay
  p = (await call('PUT', '/coach/profile', { sports: ['run'], goals: 'faster' })).body;
  assert.equal(p.age, 23);
  assert.equal(p.height_cm, 181);
  assert.equal(p.sex, 'female');
  assert.equal(p.goals, 'faster');
  // an old app sending only an age still works, and clearing the birthday clears the age
  assert.equal((await call('PUT', '/coach/profile', { sports: ['run'], age: 40 })).body.age, 40);
  p = (await call('PATCH', '/coach/profile', { birthdate: '' })).body;
  assert.equal(p.age, null);
  assert.equal(p.birthdate, null);
});

test('widget data: streak, this week and the next session, in the app language', async () => {
  const w = (await call('GET', '/widget?tz=60')).body;
  assert.equal(typeof w.streak, 'number');
  assert.equal(w.week_days.length, 7);
  assert.ok(w.text.totals.includes('km'));
  assert.ok(w.text.status && w.text.next);
  assert.ok(w.next_url.startsWith('#/'));
  const r = await fetch(`${B}/widget`, { headers: { authorization: `Bearer ${token}`, 'x-lang': 'de' } });
  const de = await r.json();
  assert.equal(de.lang, 'de');
  assert.match(de.text.unit, /Woche/);
  assert.equal((await fetch(`${B}/widget`)).status, 401);
});

test('eGym circuit: machines are saved as eGym, last weights prefill the next circuit', async () => {
  const gym = (await call('POST', '/gyms', { name: 'eGym Studio' })).body;
  const names = ['Brustpresse', 'Rudern', 'Beinpresse'];
  const list = (await call('POST', `/gyms/${gym.id}/equipment`, names.map((name) => ({ name, category: 'egym' })))).body;
  assert.deepEqual(list.filter((e) => e.category === 'egym').map((e) => e.name).sort(), [...names].sort());
  const ex = (n, kg, reps) => ({ name: n, equipment: 'eGym', effort: 'ok', sets: [{ reps, weight_kg: kg, done: true }, { reps, weight_kg: kg + 2.5, done: true }] });
  await call('POST', '/activities', { sport: 'gym', title: 'eGym-Zirkel', start_time: '2026-03-01T09:00:00Z', elapsed_s: 1500, gym: { exercises: [ex('Brustpresse', 30, 12), ex('Rudern', 35, 12)] } });
  await call('POST', '/activities', { sport: 'gym', title: 'eGym-Zirkel', start_time: '2026-03-05T09:00:00Z', elapsed_s: 1500, gym: { exercises: [ex('Brustpresse', 32.5, 10)] } });
  const last = (await call('GET', `/gym/last?names=${encodeURIComponent(names.join('|'))}`)).body;
  assert.deepEqual(last.Brustpresse, { weight_kg: 35, reps: 10, date: '2026-03-05' }); // newest session, top set
  assert.equal(last.Rudern.weight_kg, 37.5);
  assert.equal(last.Beinpresse, undefined);
});

test('live updates: the server lists its web UI with hashes, and the app agrees on the native level', async () => {
  const m = await (await fetch(`http://127.0.0.1:${PORT}/app/web.json`)).json();
  assert.ok(m.version);
  const idx = m.files.find((f) => f.p === 'index.html');
  assert.ok(idx && /^[0-9a-f]{64}$/.test(idx.h));
  assert.ok(m.files.some((f) => f.p === 'js/live.js'));
  assert.ok(m.files.every((f) => !f.p.startsWith('/') && !f.p.split('/').includes('..')));
  // each listed file is served exactly as hashed
  const { createHash } = await import('node:crypto');
  for (const f of m.files.filter((x) => /^(index\.html|js\/app\.js|css\/app\.css)$/.test(x.p))) {
    const buf = Buffer.from(await (await fetch(`http://127.0.0.1:${PORT}/${f.p}`)).arrayBuffer());
    assert.equal(createHash('sha256').update(buf).digest('hex'), f.h, f.p);
  }
  const java = readFileSync('apps/android/android/app/src/main/java/app/sport/training/LiveUpdatePlugin.java', 'utf8');
  assert.equal(Number(java.match(/NATIVE_API = (\d+);/)[1]), m.native, 'bump NATIVE_API in both places');
});

test('coach feedback is only written when the chat is opened, once per workout', async () => {
  if (!(await call('GET', '/coach/profile')).body) await call('PUT', '/coach/profile', { sports: ['run'] });
  const before = (await call('GET', '/coach/messages')).body.length;
  const a = (await call('POST', '/activities', { sport: 'run', elapsed_s: 1500, start_time: new Date().toISOString(), client_uuid: `fb-${Date.now()}` })).body.activity;
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await call('GET', '/coach/messages')).body.length, before, 'nothing written in the background');
  const { job } = (await call('POST', '/coach/feedback', {})).body;
  assert.ok(job, 'opening the chat asks for feedback');
  const j = await waitJob(job);
  assert.equal(j.status, 'done');
  assert.ok(a.id && j.result.reply.startsWith('**'), 'the reply names the workout');
  assert.equal((await call('GET', '/coach/messages')).body.length, before + 1);
  assert.equal((await call('POST', '/coach/feedback', {})).body.job, null, 'not twice for the same workout');
});

test("one athlete's data never reaches another (Jonas stays Jonas, Erik stays Erik)", async () => {
  const as = (tk) => async (method, path, body) => {
    const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tk}` }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* files */ }
    return { status: r.status, body: json };
  };
  const reg = async (name) => (await call('POST', '/register', { username: name + Date.now(), password: 'secret1', invite: 'secret' })).body.token;
  const jonas = as(await reg('jonas')), erik = as(await reg('erik'));
  await jonas('PUT', '/coach/profile', { sports: ['run'] });
  await erik('PUT', '/coach/profile', { sports: ['run'] });
  const track = Array.from({ length: 300 }, (_, i) => [52 + i * 0.00003, 4.9, 10, i * 2, 0]);
  const now = new Date().toISOString();
  const priv = (await jonas('POST', '/activities', { sport: 'run', track, start_time: now, visibility: 'private', client_uuid: `j1-${Date.now()}` })).body.activity;
  const pub = (await jonas('POST', '/activities', { sport: 'run', track, start_time: now, client_uuid: `j2-${Date.now()}` })).body.activity;
  await jonas('PATCH', `/activities/${pub.id}`, { feeling: 2 });
  await jonas('POST', '/coach/chat', { message: 'My knee hurts, secret' });
  const scan = (await jonas('POST', '/body', { measured_at: now.slice(0, 10), data: { weight_kg: 80 } })).body;
  assert.ok(scan.id, 'scan saved');
  const pj = (await jonas('POST', '/coach/plan', { weeks: 1 })).body.job;
  for (let k = 0; k < 100 && !['done', 'error'].includes((await jonas('GET', `/coach/jobs/${pj}`)).body.status); k++) await new Promise((r) => setTimeout(r, 100));

  // private things: not found for Erik
  assert.equal((await erik('GET', `/activities/${priv.id}`)).status, 404);
  assert.ok(!(await erik('GET', '/activities?limit=50')).body.some((a) => a.id === priv.id), 'not in the feed');
  assert.equal((await erik('PATCH', `/activities/${pub.id}`, { title: 'hacked' })).status, 404);
  assert.equal((await erik('DELETE', `/activities/${pub.id}`)).status, 404);
  assert.equal((await erik('GET', `/activities/${pub.id}/flyover`)).status, 404);
  assert.equal((await erik('POST', `/activities/${pub.id}/flyover`)).status, 404);
  assert.ok(!(await erik('GET', '/coach/messages')).body.some((m) => /knee/.test(m.content)), 'coach chat is private');
  assert.equal((await erik('GET', `/body/${scan.id}/file`)).status, 404);
  assert.equal((await erik('DELETE', `/body/${scan.id}`)).status, 404);
  assert.equal((await erik('PATCH', `/body/${scan.id}`, { data: { weight_kg: 1 } })).status, 404);
  assert.ok(!JSON.stringify((await erik('GET', '/body')).body).includes('"weight_kg":80'), 'body scans are private');
  assert.equal((await erik('GET', '/coach/profile')).body.sports.length, 1);

  // strangers see nothing at all, not even the shared post
  assert.equal((await erik('GET', `/activities/${pub.id}`)).status, 404);
  const jonasId = (await jonas('GET', '/me')).body.user.id, erikId = (await erik('GET', '/me')).body.user.id;
  assert.equal((await erik('GET', `/stats?user=${jonasId}`)).status, 404);
  assert.equal((await erik('GET', `/users/${jonasId}`)).body.streaks, undefined);
  assert.ok(!(await erik('GET', '/users')).body.some((u) => u.id === jonasId), 'not in the friends strip');
  assert.ok((await erik('GET', '/friends')).body.others.some((u) => u.id === jonasId), 'but listed to send a request');
  // Erik asks, Jonas first declines, then they become friends
  await erik('POST', `/friends/${jonasId}`);
  assert.equal((await jonas('DELETE', `/friends/${erikId}`)).body.relation, 'none', 'declined');
  assert.equal((await erik('GET', `/activities/${pub.id}`)).status, 404);
  await erik('POST', `/friends/${jonasId}`);
  assert.equal((await jonas('POST', `/friends/${erikId}`)).body.relation, 'friends', 'accepted');

  // shared things: the public post and the streak, but not how it felt
  const seen = (await erik('GET', `/activities/${pub.id}`)).body;
  assert.equal(seen.id, pub.id);
  assert.equal(seen.feeling, undefined, 'feeling is only for the athlete');
  assert.equal((await jonas('GET', `/activities/${pub.id}`)).body.feeling, 2);
  const friends = (await erik('GET', '/users')).body;
  assert.equal(friends.find((u) => u.id === jonasId).week.n, 1, "the private run doesn't show in Jonas' week for Erik");
  assert.ok(friends.find((u) => u.id === jonasId).streaks.week, 'streaks are shared');
  const st = (await erik('GET', `/stats?user=${jonasId}`)).body;
  assert.ok(!JSON.stringify(st).includes(`"id":${priv.id},`), 'stats of others leave private activities out');

  // Erik can't hang his activity on Jonas' plan
  const plan = (await jonas('GET', '/coach/upcoming')).body.sessions?.[0];
  assert.ok(plan, 'Jonas has a plan');
  {
    const a = (await erik('POST', '/activities', { sport: 'run', elapsed_s: 900, plan_session_id: plan.id, client_uuid: `e1-${Date.now()}` })).body.activity;
    assert.equal(a.plan_session_id, null);
    assert.equal((await erik('GET', `/coach/sessions/${plan.id}`)).status, 404);
  }
});

test('gyms are shared: one person documents the machines, the others just pick the gym', async () => {
  const as = (tk) => async (method, path, body) => {
    const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tk}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const reg = async (name) => (await call('POST', '/register', { username: name + Date.now(), password: 'secret1', invite: 'secret' })).body.token;
  const me = as(await reg('son')), mum = as(await reg('mum'));
  const gym = (await me('POST', '/gyms', { name: 'EasyFitness - Ahrensburg' })).body;
  await me('POST', `/gyms/${gym.id}/equipment`, [{ name: 'Leg press', category: 'machine' }, { name: 'Chest press', category: 'egym' }]);
  assert.equal((await me('PUT', `/gyms/${gym.id}/mine`, {})).status, 200);

  // Mum has no coach profile yet and is not friends with anyone: she still sees the gym and all machines.
  const list = (await mum('GET', '/gyms')).body;
  const seen = list.find((g) => g.id === gym.id);
  assert.equal(seen.items, 2);
  assert.equal(seen.members, 1);
  assert.equal(seen.mine, false);
  assert.ok(seen.created_by_name);
  assert.equal(seen.can_delete, false);
  assert.equal((await mum('GET', `/gyms/${gym.id}`)).body.equipment.length, 2);

  // She picks it as hers (creates her coach profile row) and the coach uses it.
  assert.equal((await mum('PUT', `/gyms/${gym.id}/mine`, {})).status, 200);
  const page = (await mum('GET', `/gyms/${gym.id}`)).body;
  assert.equal(page.mine, true);
  assert.equal(page.members, 2);
  assert.equal((await mum('GET', '/coach/profile')).body.gym_id, gym.id);
  assert.equal((await mum('GET', '/me')).body.user.has_profile, false); // picking a gym doesn't skip onboarding
  await mum('PUT', '/coach/profile', { sports: ['gym'], level: 'beginner' }); // the welcome flow sends no gym
  assert.equal((await mum('GET', '/me')).body.user.has_profile, true);
  assert.equal((await mum('GET', '/coach/profile')).body.gym_id, gym.id);
  assert.equal((await mum('PUT', '/gyms/999999/mine', {})).status, 404);

  // Only the person who added it can delete it.
  assert.equal((await mum('DELETE', `/gyms/${gym.id}`)).status, 403);
  assert.equal((await me('GET', `/gyms/${gym.id}`)).body.can_delete, true);

  await mum('PUT', `/gyms/${gym.id}/mine`, { mine: false });
  assert.equal((await mum('GET', `/gyms/${gym.id}`)).body.mine, false);
});

test('training at another gym: the workout is built (or rewritten) for that gym', async () => {
  const as = (tk) => async (method, path, body) => {
    const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tk}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const reg = async (name) => (await call('POST', '/register', { username: name + Date.now(), password: 'secret1', invite: 'secret' })).body.token;
  const mum = as(await reg('mum2')), other = as(await reg('other'));
  const usual = (await mum('POST', '/gyms', { name: 'Usual Gym' })).body, second = (await mum('POST', '/gyms', { name: 'Second Gym' })).body;
  await mum('PUT', '/coach/profile', { sports: ['gym'], gym_id: usual.id });
  const done = async (job) => { for (let k = 0; k < 100; k++) { const j = (await mum('GET', `/coach/jobs/${job}`)).body; if (['done', 'error'].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 100)); } };

  // Default gym: nothing special in the prompt
  const a = await done((await mum('POST', '/coach/workout', { focus: 'legs' })).body.job);
  const s1 = (await mum('GET', `/coach/sessions/${a.result.session_id}`)).body;
  assert.ok(!s1.title.includes('@'));

  // Switch to the second gym: the same session is rewritten for it
  const b = await done((await mum('POST', '/coach/workout', { gym_id: second.id, session_id: s1.id })).body.job);
  assert.equal(b.result.session_id, s1.id);
  const s2 = (await mum('GET', `/coach/sessions/${s1.id}`)).body;
  assert.match(s2.title, /@ Second Gym/);
  assert.equal(s2.details.gym_id, second.id);

  // Someone else's session can't be rewritten, unknown gyms are refused
  assert.equal((await other('POST', '/coach/workout', { gym_id: second.id, session_id: s1.id })).status, 404);
  assert.equal((await mum('POST', '/coach/workout', { gym_id: 999999 })).status, 404);
});

test('a gym workout remembers where it was; a weight from Body does not skip onboarding', async () => {
  const as = (tk) => async (method, path, body) => {
    const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tk}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const reg = async (name) => (await call('POST', '/register', { username: name + Date.now(), password: 'secret1', invite: 'secret' })).body.token;
  const me = as(await reg('lifter'));
  const g = (await me('POST', '/gyms', { name: 'McFit Bargteheide' })).body;
  const ex = [{ name: 'Leg press', sets: [{ reps: 10, weight_kg: 100, done: true }] }];
  const a = (await me('POST', '/activities', { sport: 'gym', elapsed_s: 1800, gym: { exercises: ex, gym_id: g.id }, client_uuid: `gp-${Date.now()}` })).body.activity;
  assert.equal(a.gym.gym_name, 'McFit Bargteheide');
  await me('PATCH', `/gyms/${g.id}`, { name: 'McFit Bargteheide Nord' });
  assert.equal((await me('GET', `/activities/${a.id}`)).body.gym.gym_name, 'McFit Bargteheide Nord'); // follows a rename
  const b = (await me('POST', '/activities', { sport: 'gym', elapsed_s: 1800, gym: { exercises: ex, gym_id: 999999 }, client_uuid: `gq-${Date.now()}` })).body.activity;
  assert.equal(b.gym.gym_name, undefined); // unknown gym: no place

  const fresh = as(await reg('newbie'));
  await fresh('PATCH', '/coach/profile', { weight_kg: 70 });
  assert.equal((await fresh('GET', '/me')).body.user.has_profile, false);
  assert.equal((await fresh('GET', '/coach/profile')).body.weight_kg, 70);
});

test('invite link: sign up without the code and you are friends right away', async () => {
  const as = (tk) => async (method, path, body) => {
    const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(tk ? { authorization: `Bearer ${tk}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const host = (await as(null)('POST', '/register', { username: 'inviter', password: 'secret1', display_name: 'Ina', invite: 'secret' })).body.token;
  const inv = (await as(host)('GET', '/invite')).body;
  assert.match(inv.url, /\/join\/[\w-]{10,}$/);
  assert.equal(inv.code, 'secret');
  assert.equal((await as(host)('GET', '/invite')).body.url, inv.url); // the same link every time
  const ref = inv.url.split('/').pop();
  assert.equal((await as(null)('GET', `/invite/${ref}`)).body.inviter, 'Ina');
  assert.equal((await as(null)('GET', '/invite/nope-not-a-link')).status, 404);
  assert.equal((await as(null)('POST', '/register', { username: 'guest0', password: 'secret1', ref: 'nope-not-a-link' })).status, 403); // a wrong link is no invite
  const guest = (await as(null)('POST', '/register', { username: 'guest', password: 'secret1', ref })).body.token;
  assert.ok(guest);
  const fr = (await as(guest)('GET', '/friends')).body;
  assert.deepEqual(fr.friends.map((u) => u.username), ['inviter']);
  assert.ok((await as(host)('GET', '/friends')).body.friends.some((u) => u.username === 'guest'));
  // the link page redirects into the app
  const red = await fetch(B.replace('/api', '') + `/join/${ref}`, { redirect: 'manual' });
  assert.equal(red.status, 302);
  assert.equal(red.headers.get('location'), `/#/join/${ref}`);
});

test('feedback: members send it, Claude reads it with a key, done means a message for the sender', async () => {
  const as = (tk) => async (method, path, body) => {
    const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(tk ? { authorization: `Bearer ${tk}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    try { return { status: r.status, body: JSON.parse(text) }; } catch { return { status: r.status, body: text }; }
  };
  const adminT = token; // alice: the first user is the admin
  assert.equal((await as(adminT)('GET', '/me')).body.user.is_admin, 1);
  const mia = (await as(null)('POST', '/register', { username: 'mia', password: 'secret1', display_name: 'Mia', invite: 'secret' })).body.token;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  assert.equal((await as(mia)('POST', '/feedback', { kind: 'bug', text: 'x' })).status, 400);
  const { id } = (await as(mia)('POST', '/feedback', { kind: 'bug', text: 'Gym timer covers the button\non my phone', context: { page: '#/gym', platform: 'android', app: '1.4.0' }, image: png })).body;
  assert.ok(id);
  assert.equal((await as(mia)('GET', '/admin/feedback')).status, 403); // members can't read everyone's
  assert.equal((await as(null)('GET', '/admin/feedback')).status, 401);
  assert.equal((await as('sfk_wrong')('GET', '/admin/feedback')).status, 401);

  // the admin makes a key for Claude; with it the list comes as Markdown
  const { key } = (await as(adminT)('POST', '/admin/feedback-key')).body;
  assert.match(key, /^sfk_/);
  const md = await as(key)('GET', '/admin/feedback?format=md');
  assert.equal(md.status, 200);
  assert.match(md.body, new RegExp(`## #${id} · Bug · open .* Mia \\(@mia\\)`));
  assert.match(md.body, /> Gym timer covers the button\n> on my phone/);
  assert.match(md.body, /page #\/gym/);
  assert.match(md.body, /Screenshot: http.*\/image/);
  const img = await fetch(`${B}/admin/feedback/${id}/image`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal(img.status, 200);

  assert.equal((await as(mia)('GET', '/me')).body.user.feedback_done, 0);
  const done = await as(key)('PATCH', `/admin/feedback/${id}`, { status: 'done', reply: 'Fixed: the timer moves out of the way.' });
  assert.equal(done.body.status, 'done');
  assert.equal((await as(mia)('GET', '/me')).body.user.feedback_done, 1);
  assert.deepEqual((await as(mia)('GET', '/feedback/unseen')).body.map((f) => f.reply), ['Fixed: the timer moves out of the way.']);
  const mine = (await as(mia)('GET', '/feedback')).body;
  assert.equal(mine[0].status, 'done');
  await as(mia)('POST', '/feedback/seen');
  assert.equal((await as(mia)('GET', '/me')).body.user.feedback_done, 0);
  assert.equal((await as(key)('GET', '/admin/feedback?status=open')).body.length, 0);

  // a new key replaces the old one
  await as(adminT)('POST', '/admin/feedback-key');
  assert.equal((await as(key)('GET', '/admin/feedback')).status, 401);
});
