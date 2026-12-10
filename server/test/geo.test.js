import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTrack, summarize, bestEfforts, splits } from '../lib/geo.js';

// straight line north, ~3.34 m/s (5:00 /km), one point per second
const run = (seconds, seg = () => 0) => Array.from({ length: seconds + 1 }, (_, i) => [52 + i * 0.00003, 4.9, 10, i, seg(i)]);

test('summarize distance and moving time', () => {
  const s = summarize(cleanTrack(run(1800)));
  assert.ok(Math.abs(s.distance_m - 6005) < 10, `distance ${s.distance_m}`);
  assert.equal(s.elapsed_s, 1800);
  assert.ok(s.moving_s >= 1790);
});

test('best efforts find 1k and 5k at 5:00/km', () => {
  const b = bestEfforts(cleanTrack(run(1800)), 'run');
  assert.ok(Math.abs(b[1000] - 300) <= 2, `1k ${b[1000]}`);
  assert.ok(Math.abs(b[5000] - 1498) <= 5, `5k ${b[5000]}`);
  assert.equal(b[10000], undefined);
});

test('no distance is counted across a pause (segment change)', () => {
  const t = run(600).map((p, i) => (i > 300 ? [p[0] + 0.01, p[1], p[2], p[3], 1] : p)); // 1.1 km jump while paused
  const s = summarize(cleanTrack(t));
  assert.ok(s.distance_m < 2100, `distance ${s.distance_m}`);
});

test('splits per km', () => {
  const sp = splits(cleanTrack(run(1800)));
  assert.equal(sp.filter((s) => !s.partial).length, 6);
  assert.ok(Math.abs(sp[0].time_s - 300) <= 2);
});

test('cleanTrack drops invalid points and backwards time', () => {
  const t = cleanTrack([[52, 4, 1, 0, 0], ['x', 4, 1, 1, 0], [52.0001, 4, 1, 5, 0], [52.0002, 4, 1, 3, 0], [99, 4, 1, 6, 0]]);
  assert.equal(t.length, 2);
});

test('best 1k is never slower than the fastest split, even with sparse points', () => {
  // points every 40-80 m at varying pace, so split boundaries fall between points
  let lat = 52, t = 0, seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const tr = [];
  for (let i = 0; i < 300; i++) { const dm = 40 + rnd() * 40; lat += dm / 111195; t += dm / (2.6 + rnd() * 1.4); tr.push([lat, 4.9, null, Math.round(t * 10) / 10, 0]); }
  const track = cleanTrack(tr);
  const fastest = Math.min(...splits(track).filter((s) => !s.partial).map((s) => s.time_s));
  assert.ok(bestEfforts(track, 'run')[1000] <= fastest, `best ${bestEfforts(track, 'run')[1000]} vs split ${fastest}`);
});
