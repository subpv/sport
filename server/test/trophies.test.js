import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'sport-trophy-'));
const { db } = await import('../db.js');
const { evaluateTrophies, redateTrophies } = await import('../lib/trophies.js');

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
