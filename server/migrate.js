// One-off data fixes for databases written by older versions. Each step runs once
// (tracked with SQLite's user_version) at startup.
import { db, json } from './db.js';
import { bestEfforts } from './lib/geo.js';
import { redateTrophies, evaluateTrophies } from './lib/trophies.js';

const steps = [
  // 1: best efforts are now exact (never slower than a split) and trophies are dated by the
  //    activity that earned them, not by the day it was imported. Early Bird no longer
  //    counts a start after midnight: drop it where no activity started 4:00–7:00.
  () => {
    const upd = db.prepare('UPDATE activities SET bests = ? WHERE id = ?');
    for (const a of db.prepare('SELECT id, sport, track FROM activities WHERE track IS NOT NULL').iterate()) {
      const track = json(a.track, []);
      if (track.length > 1) upd.run(JSON.stringify(bestEfforts(track, a.sport)), a.id);
    }
    db.exec(`DELETE FROM trophies WHERE trophy_id = 'early-bird' AND user_id NOT IN (
      SELECT user_id FROM activities
      WHERE ((CAST(strftime('%s', start_time) AS INTEGER) + tz_offset_min * 60) % 86400) BETWEEN 4 * 3600 AND 7 * 3600 - 1)`);
    for (const u of db.prepare('SELECT DISTINCT user_id FROM activities').all()) { evaluateTrophies(u.user_id); redateTrophies(u.user_id); }
  },
  // 2: no more day streaks. The week streak needs training on 2+ days a week, so streak
  //    trophies are worked out again (and dated by the week that earned them).
  () => {
    db.exec(`DELETE FROM trophies WHERE trophy_id LIKE 'streak-%' OR trophy_id LIKE 'wstreak-%'`);
    for (const u of db.prepare('SELECT DISTINCT user_id FROM activities').all()) evaluateTrophies(u.user_id);
  },
];

export function migrate() {
  const at = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = at; v < steps.length; v++) {
    const t0 = Date.now();
    db.exec('BEGIN');
    try { steps[v](); db.exec(`PRAGMA user_version = ${v + 1}`); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); console.error(`[sport] migration ${v + 1} failed:`, e); return; }
    console.log(`[sport] migration ${v + 1} done in ${Date.now() - t0} ms`);
  }
}
