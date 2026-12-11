// One-time tidy-ups of data written by older versions. Each runs once per database.
import { db } from '../db.js';
import { localTitle } from './titles.js';

db.exec('CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)');
const once = (key, fn) => {
  if (db.prepare('SELECT 1 FROM app_meta WHERE key = ?').get(key)) return;
  fn();
  db.prepare("INSERT INTO app_meta (key, value) VALUES (?, datetime('now'))").run(key);
};

const HEAD = /^\*\*(?:About "(.+)"|Zu „(.+)“)\*\*/;

/**
 * Older versions could comment on the same workout twice (once in the background in English, once more
 * when the chat was opened, in German). Keep one comment per workout: the newest in the athlete's language.
 */
export function dedupeFeedback() {
  const users = db.prepare(`SELECT DISTINCT m.user_id, u.lang FROM coach_messages m JOIN users u ON u.id = m.user_id WHERE m.role = 'coach' AND m.content LIKE '**%'`).all();
  const drop = db.prepare('DELETE FROM coach_messages WHERE id = ?');
  let removed = 0;
  for (const { user_id, lang } of users) {
    const msgs = db.prepare(`SELECT id, content, created_at FROM coach_messages WHERE user_id = ? AND role = 'coach' ORDER BY created_at, id`).all(user_id)
      .map((m) => { const h = HEAD.exec(m.content); return h && { ...m, de: !!h[2], key: localTitle(h[1] || h[2], 'de').toLowerCase(), t: Date.parse(m.created_at.replace(' ', 'T') + 'Z') }; })
      .filter(Boolean);
    const groups = [];
    for (const m of msgs) {
      // the same title within three days is the same workout (a weekly "Evening Run" is not)
      const g = groups.find((x) => x.key === m.key && m.t - x.last < 3 * 86400e3);
      if (g) { g.items.push(m); g.last = m.t; } else groups.push({ key: m.key, last: m.t, items: [m] });
    }
    for (const g of groups.filter((x) => x.items.length > 1)) {
      const mine = g.items.filter((m) => m.de === (lang === 'de'));
      const keep = (mine.length ? mine : g.items).at(-1);
      for (const m of g.items) if (m !== keep) { drop.run(m.id); removed++; }
    }
  }
  return removed;
}

once('dedupe-feedback-1', () => {
  const n = dedupeFeedback();
  if (n) console.log(`[sport] removed ${n} duplicate coach comment(s) from older versions`);
});
