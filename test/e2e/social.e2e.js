import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';

let s;
before(async () => { s = await start(); });
after(() => s.stop());

test('friends: request, accept, then the feed opens up; strangers stay locked', async () => {
  const anna = await s.user('Anna'), ben = await s.user('Ben'), carl = await s.user('Carl');
  await anna.api('POST', '/activities', { sport: 'run', elapsed_s: 1800, distance_m: 5000, title: 'Annas Lauf', client_uuid: `e2e-${Date.now()}` });

  const pa = await s.page(anna, '#/friends');
  await pa.waitForSelector('#find');
  await pa.fill('#find', 'Ben');
  await pa.click(`#people [data-add="${ben.id}"]`);
  await pa.waitForFunction(() => document.querySelector('#people')?.textContent.includes('Angefragt'));

  const pb = await s.page(ben);
  await pb.waitForSelector('#friends .req-card');
  assert.ok(!(await pb.textContent('#feed')).includes('Annas Lauf'));
  await pb.click(`#friends [data-accept="${anna.id}"]`);
  await pb.waitForFunction(() => document.querySelector('#feed')?.textContent.includes('Annas Lauf'), null, { timeout: 10000 });

  const pc = await s.page(carl, `#/athlete/${anna.id}`);
  await pc.waitForFunction(() => document.body.textContent.includes('Werdet Freunde'));
  assert.deepEqual([...pa.errors, ...pb.errors, ...pc.errors], []);
});

test('coach chat: header and tabs stay on screen, no suggestion chips, sending works', async () => {
  const u = await s.user('Jonas');
  for (let i = 0; i < 4; i++) await s.job(u, (await u.api('POST', '/coach/chat', { message: `Frage ${i}: wie soll ich diese Woche laufen und was mache ich mit müden Beinen nach dem langen Lauf?` })).job);
  const p = await s.page(u, '#/coach/chat');
  await p.waitForSelector('#cf');
  assert.equal(await p.$('#sugg'), null);
  await p.waitForTimeout(600);
  const pos = await p.evaluate(() => [scrollY, document.querySelector('.coach-head').getBoundingClientRect().top, document.querySelector('#tabs').getBoundingClientRect().top]);
  assert.ok(pos[0] > 0, 'chat scrolled down');
  await p.click('#tabs [data-t=plan]');
  await p.waitForTimeout(300);
  const plan = await p.evaluate(() => [document.querySelector('.coach-head').getBoundingClientRect().top, document.querySelector('#tabs').getBoundingClientRect().top]);
  assert.deepEqual(pos.slice(1), plan, 'coach header and tabs in the same place on Chat and Plan');
  await p.click('#tabs [data-t=chat]');
  await p.waitForSelector('#cf');
  await p.fill('#cf textarea', 'Hallo');
  await p.click('#cf .fab');
  await p.waitForFunction(() => document.querySelectorAll('.msg.user').length === 5 && !document.querySelector('#typing'), null, { timeout: 10000 });
  assert.deepEqual(p.errors, []);
});

test('save celebration runs through, with the streak fire, and closes', async () => {
  const u = await s.user('Jonas');
  const p = await s.page(u);
  p.evaluate(() => import('/js/celebrate.js').then((m) => m.testCelebration()));
  await p.waitForSelector('.cele-tk.on', { timeout: 8000 });
  await p.waitForSelector('.cele-tk.weeks');
  await p.mouse.click(200, 400); // tap: on to the rest
  await p.waitForSelector('.cele.ready', { timeout: 10000 });
  assert.equal(await p.$('.cele-tk'), null);
  await p.click('.cele-go');
  await p.waitForFunction(() => !document.querySelector('.cele'));
  assert.deepEqual(p.errors, []);
});
