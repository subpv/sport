// Invites: the Invite tab in Friends shows your link, and signing up with it makes you friends.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';

let s;
before(async () => { s = await start(); });
after(async () => { await s.stop(); });

test('invite tab → link → sign-up without code → friends', async () => {
  const anna = await s.user('Anna');
  const p = await s.page(anna, '#/friends');
  await p.click('.page-tabs a[href="#/friends/invite"]');
  await p.waitForSelector('#invShare');
  const url = await p.$eval('.inv-row b', (b) => b.textContent);
  assert.match(url, /\/join\/[\w-]+$/);
  assert.match(await p.textContent('#inv'), /Einladungscode/);
  await p.click('[data-copy="all"]'); // copying works (or at least says so)
  await p.waitForSelector('.toast');

  const g = await s.anon(new URL(url).pathname);
  await g.waitForSelector('.invite-banner');
  assert.match(await g.textContent('.invite-banner'), /Anna lädt dich ein/);
  assert.equal(await g.$('input[name="invite"]'), null); // the link is the invitation
  await g.fill('input[name="display_name"]', 'Gast');
  await g.fill('input[name="username"]', `gast${Date.now() % 1e6}`);
  await g.fill('input[name="password"]', 'secret12');
  await g.click('#f button');
  await g.waitForFunction(() => localStorage.getItem('token'));
  const token = await g.evaluate(() => localStorage.getItem('token'));
  const fr = await s.api('GET', '/friends', null, token);
  assert.deepEqual(fr.friends.map((u) => u.display_name), ['Anna']);
  assert.deepEqual([...p.errors, ...g.errors], []);
});
