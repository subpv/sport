// Feedback: send from More → Feedback, the admin (or Claude with a key) ticks it off, the sender gets a message.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';

let s;
before(async () => { s = await start(); });
after(async () => { await s.stop(); });

test('send feedback → admin marks it done → sender sees the message', async () => {
  const admin = await s.user('Admin'); // first account on the server = admin
  const mia = await s.user('Mia');

  const p = await s.page(mia, '#/more');
  await p.click('a[href="#/feedback"].card');
  await p.waitForSelector('#fbf');
  await p.click('.fb-kinds [data-k="idea"]');
  await p.fill('#fbf textarea', 'Ein Dark-Mode-Schalter für die Karte wäre super');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  await p.setInputFiles('#fbf input[type=file]', { name: 'shot.png', mimeType: 'image/png', buffer: png });
  await p.waitForSelector('.fb-thumb img');
  await p.click('#fbSend');
  await p.waitForSelector('.fb-item .fb-st.open');

  // the admin sees it under "All", answers and ticks it off
  const a = await s.page(admin, '#/feedback/all');
  await a.waitForSelector('[data-done]');
  assert.match(await a.textContent('.fb-item'), /Dark-Mode-Schalter/);
  assert.ok(await a.$('.fb-shot img'));
  await a.fill('.fb-item textarea', 'Ist drin, in den Karteneinstellungen.');
  await a.click('[data-done]');
  await a.waitForFunction(() => !document.querySelector('[data-done]'));

  // the sender: a message when the app comes back, and a count on More until it's read
  const p2 = await s.page(mia, '#/');
  await p2.waitForSelector('.fb-done-pop', { timeout: 8000 });
  assert.match(await p2.textContent('.fb-done-pop'), /Dein Feedback ist erledigt[\s\S]*Ist drin/);
  assert.equal(await p2.getAttribute('[data-nav="more"]', 'data-req'), '1');
  await p2.click('.fb-done-pop a[href="#/feedback"]');
  await p2.waitForSelector('.fb-item .fb-st.done');
  await p2.waitForFunction(() => !document.querySelector('[data-nav="more"]').dataset.req);
  assert.equal((await mia.api('GET', '/me')).user.feedback_done, 0);
  assert.deepEqual([...p.errors, ...a.errors, ...p2.errors], []);
});
