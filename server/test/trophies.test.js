import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'sport-trophy-'));
const { db } = await import('../db.js');
const { evaluateTrophies, redateTrophies, listTrophies } = await import('../lib/trophies.js');

const user = Number(db.prepare(`INSERT INTO users (username, display_name, password_hash) VALUES ('t', 'T', 'x')`).run().lastInsertRowid);
const add = (start, tz = 0) => Number(db.prepare(`INSERT INTO activities (user_id, sport, title, start_time, tz_offset_min, elapsed_s, moving_s, distance_m)
  VALUES (?, 'run', 'r', ?, ?, 1800, 1800, 5000)`).run(user, start, tz).lastInsertRowid);
const trophy = (id) => db.prepare('SELECT * FROM trophies WHERE user_id = ? AND trophy_id = ?').get(user, id);

test('trophies are dated by the activity that earned them', () => {
  // imported newest first, like a Garmin/Strava history import
  const late = add('2026-03-10T08:00:00.000Z');
  evaluateTrophies(user, late);
  const early = add('2025-06-01T08:00:00.000Z');
  evaluateTrophies(user, early);
  redateTrophies(user);
  const first = trophy('first-activity');
  assert.equal(first.activity_id, early);
  assert.equal(first.unlocked_at, '2025-06-01 08:00:00');
});

test('a start after midnight is Night Owl, not Early Bird', () => {
  add('2026-04-01T22:25:00.000Z', 120); // 00:25 local
  evaluateTrophies(user);
  assert.ok(trophy('night-owl'), 'night owl');
  assert.equal(trophy('early-bird'), undefined, 'no early bird');
  add('2026-04-02T04:30:00.000Z', 120); // 06:30 local
  evaluateTrophies(user);
  assert.ok(trophy('early-bird'), 'early bird at 6:30');
});

test('week streak needs 2 workouts of 10+ minutes a week, on any days', async () => {
  const { computeStreaks } = await import('../lib/streaks.js');
  const day = (n, mins = 30) => ({ start_time: new Date(Date.now() - n * 86400e3).toISOString(), tz_offset_min: 0, moving_s: mins * 60, elapsed_s: mins * 60 });
  const monday = (new Date().getUTCDay() + 6) % 7; // days since Monday
  const lastWeek = (k, m) => day(monday + 7 - k, m), twoAgo = (k, m) => day(monday + 14 - k, m);
  // two weeks ago: 2 workouts, last week: 2 workouts, this week: nothing yet -> 0 for now, 2 weeks to extend
  let s = computeStreaks(0, 0, [twoAgo(1), twoAgo(3), lastWeek(1), lastWeek(4)]);
  assert.equal(s.week.current, 0);
  assert.equal(s.week.previous, 2);
  assert.equal(s.week.longest, 2);
  assert.equal(s.week.sessions, 0);
  // one workout this week is not enough; the second makes it 3, even on the same day
  const past = [twoAgo(1), twoAgo(3), lastWeek(1), lastWeek(4)];
  s = computeStreaks(0, 0, [...past, day(0)]);
  assert.equal(s.week.current, 0);
  assert.equal(s.week.sessions, 1);
  s = computeStreaks(0, 0, [...past, day(0), day(0)]);
  assert.equal(s.week.current, 3);
  assert.equal(s.week.done, true);
  // shorter than 10 minutes doesn't count
  s = computeStreaks(0, 0, [...past, day(0), day(0, 9)]);
  assert.equal(s.week.current, 0);
  assert.equal(s.week.sessions, 1);
  assert.equal(s.weekDays.filter(Boolean).length, 1, 'the day still shows as trained');
  // only elapsed time (gym, manual) counts too
  s = computeStreaks(0, 0, [{ ...lastWeek(2), moving_s: 0 }, { ...lastWeek(2), moving_s: 0 }]);
  assert.equal(s.week.previous, 1);
  // last week only once: the streak is over
  s = computeStreaks(0, 0, [twoAgo(1), twoAgo(3), lastWeek(1)]);
  assert.equal(s.week.current, 0);
  assert.equal(s.week.longest, 1);
});

test('locked trophies show how far you are', () => {
  const u = Number(db.prepare(`INSERT INTO users (username, display_name, password_hash) VALUES ('p', 'P', 'x')`).run().lastInsertRowid);
  for (const d of ['2026-05-04', '2026-05-06']) db.prepare(`INSERT INTO activities (user_id, sport, title, start_time, tz_offset_min, elapsed_s, moving_s, distance_m, bests)
    VALUES (?, 'run', 'r', ?, 0, 4500, 4500, 12500, '{"5000":1920}')`).run(u, d + 'T08:00:00.000Z');
  evaluateTrophies(u);
  const by = Object.fromEntries(listTrophies(u, { progress: true }).map((t) => [t.id, t]));
  assert.deepEqual(by['run-total-50'].progress, { value: 25, goal: 50, unit: 'km', pct: 50 }); // half the ring
  assert.equal(by['run-half'].progress.pct, 59); // longest 12.5 of 21.1 km
  assert.equal(by['sub30-5k'].progress.value, 1920);
  assert.equal(by['sub30-5k'].progress.pct, 93); // 30:00 / 32:00
  assert.equal(by['run-10k'].progress, undefined); // earned: no progress
  assert.equal(by['night-owl'].progress, null); // yes/no trophy
  assert.equal(listTrophies(u)['0'].progress, undefined); // friends don't see it
});
