import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';

let s;
before(async () => { s = await start(); });
after(() => s.stop());

test('gym workout: warm-up, overview, one exercise full screen, cool-down, saved with its gym', async () => {
  const u = await s.user('Jonas');
  const home = await u.api('POST', '/gyms', { name: 'EasyFitness - Ahrensburg' });
  const other = await u.api('POST', '/gyms', { name: 'McFit Bargteheide' });
  await u.api('PUT', '/coach/profile', { sports: ['gym'], gym_id: home.id });
  const r = await s.job(u, (await u.api('POST', '/coach/workout', { focus: 'legs' })).job);

  const p = await s.page(u, `#/record/session/${r.result.session_id}`);
  await p.waitForSelector('.stage.warmup');
  assert.match(await p.textContent('#where'), /EasyFitness.*Standard/);

  // switching gyms rewrites the workout for the other gym
  await p.click('#where');
  await p.click(`[data-g="${other.id}"]`);
  await p.waitForFunction(() => document.querySelector('.gym-top')?.textContent.includes('McFit'), null, { timeout: 15000 });

  await p.click('#stageGo');
  await p.waitForSelector('#stageClock');
  await p.click('#stageDone');
  await p.waitForSelector('#exs .ex-row');
  assert.equal((await p.$$('#exs .ex-row')).length, 4);

  // one exercise, full screen; back goes to the overview
  await p.click('[data-open="1"]');
  await p.waitForSelector('.ex-full');
  assert.match(await p.textContent('.ex-full'), /Übung 2 von 4/);
  await p.keyboard.press('Escape');
  await p.waitForSelector('#exs');
  await p.click('[data-open="1"]');
  for (const j of [0, 1, 2]) await p.click(`tr[data-j="${j}"] .done-btn`);
  await p.waitForSelector('.effort-box.ask');
  assert.equal(await p.$('.rest-timer'), null, 'no rest after the last set');
  await p.click('.effort-box [data-v="easy"]');
  await p.click('#exDone');
  await p.waitForSelector('[data-open="1"].done');

  // the rest done: cool-down, skip, save
  await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('gymlog:')); const st = JSON.parse(localStorage.getItem(k)); st.exercises.forEach((e) => e.sets.forEach((x) => (x.done = true))); st.phase = 'list'; localStorage.setItem(k, JSON.stringify(st)); });
  await p.reload();
  await p.waitForSelector('#toCool');
  await p.click('#toCool');
  await p.waitForSelector('.stage.cooldown');
  await p.click('#stageSkip');
  await p.waitForSelector('#sf #save');
  await p.click('#save');
  await p.waitForSelector('.cele');
  const [a] = await u.api('GET', '/activities?limit=1');
  assert.equal(a.sport, 'gym');
  assert.equal(a.gym.gym_name, 'McFit Bargteheide');
  assert.deepEqual(p.errors, []);
});
