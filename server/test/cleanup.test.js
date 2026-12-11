import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'sport-cleanup-'));
const { db } = await import('../db.js');
const { dedupeFeedback } = await import('../lib/cleanup.js');

const user = (name, lang) => Number(db.prepare(`INSERT INTO users (username, display_name, password_hash, lang) VALUES (?, ?, 'x', ?)`).run(name, name, lang).lastInsertRowid);
const say = (u, content, at) => db.prepare(`INSERT INTO coach_messages (user_id, role, content, created_at) VALUES (?, 'coach', ?, ?)`).run(u, content, at);
const left = (u) => db.prepare('SELECT content FROM coach_messages WHERE user_id = ? ORDER BY id').all(u).map((m) => m.content.split('\n')[0]);

test('old duplicate workout comments are reduced to one, in the athlete language', () => {
  const de = user('marlo', 'de'), en = user('erik', 'en');
  say(de, '**About "Ahrensburg Cycling"**\n\nNice work', '2026-12-10 19:00:00');
  say(de, '**Zu „Ahrensburg Cycling“**\n\nStarke Einheit', '2026-12-10 19:10:00');
  say(de, '**About "Night Run"**\n\nGood run', '2026-12-10 02:55:00');
  say(de, '**Zu „Nachtlauf“**\n\nGuter Lauf', '2026-12-10 19:12:00'); // same workout, title in German
  say(de, '**Zu „Nachtlauf“**\n\nWieder ein Nachtlauf', '2026-12-20 02:55:00'); // a week later: another workout
  say(de, 'Just a chat reply', '2026-12-10 19:20:00');
  say(en, '**About "Evening Run"**\n\nOne', '2026-12-01 18:00:00');
  say(en, '**About "Evening Run"**\n\nTwo', '2026-12-01 18:05:00');

  assert.equal(dedupeFeedback(), 3);
  assert.deepEqual(left(de), ['**Zu „Ahrensburg Cycling“**', '**Zu „Nachtlauf“**', '**Zu „Nachtlauf“**', 'Just a chat reply']);
  assert.deepEqual(db.prepare('SELECT content FROM coach_messages WHERE user_id = ?').all(en).map((m) => m.content), ['**About "Evening Run"**\n\nTwo']);
  assert.equal(dedupeFeedback(), 0); // nothing left to do
});
