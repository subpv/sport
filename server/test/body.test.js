import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'sport-body-'));
const { cleanValues, bodyText } = await import('../lib/body.js');
const { userMessage } = await import('../coach/claude.js');

test('scan values are cleaned: units, commas, implausible numbers dropped', () => {
  assert.deepEqual(cleanValues({ weight_kg: '78,44', fat_pct: 160, muscle_kg: null, foo: 3, segments: { trunk: 29.6, nose: 1 } }), { weight_kg: 78.44, segments: { trunk: 29.6 } });
});

test('images and PDFs go to Claude as content blocks', () => {
  const m = JSON.parse(userMessage('read it', [{ mime: 'image/jpeg', data: Buffer.from('hi') }, { mime: 'application/pdf', data: Buffer.from('pdf') }]));
  assert.equal(m.type, 'user');
  assert.deepEqual(m.message.content.map((c) => c.type), ['image', 'document', 'text']);
  assert.equal(m.message.content[0].source.data, Buffer.from('hi').toString('base64'));
});

test('coach sees latest values and the trend', () => {
  const t = bodyText([
    { measured_at: '2026-01-01', data: { weight_kg: 80, muscle_kg: 35, fat_pct: 19 } },
    { measured_at: '2026-03-01', data: { weight_kg: 79, muscle_kg: 36.2, fat_pct: 17.5 } },
  ]);
  assert.match(t, /Latest \(2026-03-01\)/);
  assert.match(t, /Skeletal muscle mass \+1\.2/);
  assert.match(t, /Body fat -1\.5/);
});

test('the coach answers in the language of the app', async () => {
  const { db } = await import('../db.js');
  const { buildCoachContext } = await import('../coach/context.js');
  const id = Number(db.prepare(`INSERT INTO users (username, display_name, password_hash, lang) VALUES ('de1', 'Lena', 'x', 'de')`).run().lastInsertRowid);
  assert.match(buildCoachContext(id), /LANGUAGE: .*German/);
  db.prepare(`UPDATE users SET lang = 'en' WHERE id = ?`).run(id);
  assert.match(buildCoachContext(id), /LANGUAGE: .*English, even if/); // a German chat history doesn't switch it
});

test('the age goes up on the birthday', async () => {
  const { ageFrom } = await import('../coach/context.js');
  const on = (ymd) => new Date(ymd + 'T12:00:00');
  assert.equal(ageFrom('2003-03-14', on('2026-03-13')), 22, 'the day before');
  assert.equal(ageFrom('2003-03-14', on('2026-03-14')), 23, 'on the birthday');
  assert.equal(ageFrom('2003-03-14', on('2026-12-31')), 23);
  assert.equal(ageFrom('2003-03-14', on('2027-03-14')), 24, 'a year later, with nothing saved again');
  assert.equal(ageFrom('2004-02-29', on('2026-02-28')), 21, 'born on 29 February');
  assert.equal(ageFrom('2004-02-29', on('2026-03-01')), 22);
});
