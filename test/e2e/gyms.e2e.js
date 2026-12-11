import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';

let s;
before(async () => { s = await start(); });
after(() => s.stop());

test('a gym documented by one person is there for everyone; removing a machine can be undone', async () => {
  const jonas = await s.user('Jonas'), mama = await s.user('Mama', { profile: false });
  const g = await jonas.api('POST', '/gyms', { name: 'EasyFitness - Ahrensburg' });
  await jonas.api('POST', `/gyms/${g.id}/equipment`, [{ name: 'Beinpresse', category: 'machine' }, { name: 'Brustpresse', category: 'egym' }]);
  await jonas.api('PUT', `/gyms/${g.id}/mine`, {});

  const p = await s.page(mama, '#/gym');
  await p.waitForSelector('.list-row');
  const row = await p.textContent('#view');
  assert.match(row, /EasyFitness - Ahrensburg/);
  assert.match(row, /von Jonas/);
  assert.match(row, /1 trainieren hier/);

  // typing an existing name offers the existing gym
  await p.fill('#nf input[name=name]', 'easyfitness ahrensburg');
  await p.waitForSelector('#dupe .dupe-hint');
  await p.click('#dupe a');
  await p.waitForSelector('#mine');
  assert.equal(await p.$('#delGym'), null, 'only the creator may delete the gym');
  assert.match(await p.textContent('#eqList'), /Beinpresse/);

  await p.click('#mine');
  await p.waitForSelector('.my-gym.on');
  assert.equal((await mama.api('GET', '/coach/profile')).gym_id, g.id);

  // remove a machine, undo, remove again and let it go
  const eq = await p.$$eval('#eqList [data-del]', (b) => b.map((x) => x.dataset.del));
  await p.click(`#eqList [data-del="${eq[0]}"]`);
  await p.waitForSelector('.toast-act');
  await p.click('.toast-act');
  assert.equal(await p.$eval(`.eq[data-id="${eq[0]}"]`, (e) => e.hidden), false);
  await p.waitForTimeout(5500);
  assert.equal((await jonas.api('GET', `/gyms/${g.id}`)).equipment.length, 2, 'undo kept the machine');
  await p.click(`#eqList [data-del="${eq[0]}"]`);
  await p.waitForTimeout(5800);
  assert.equal((await jonas.api('GET', `/gyms/${g.id}`)).equipment.length, 1, 'deleted after the undo window');
  assert.deepEqual(p.errors, []);
});
