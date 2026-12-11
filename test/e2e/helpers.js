// Browser tests: a real server (mock coach, temp data) and headless Chromium clicking through the app.
// Run: npm run test:e2e  (CHROMIUM_PATH=/path/to/chrome to use a browser of your own)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const INVITE = 'e2e';

/** Starts a server and a browser for one test file. Call stop() at the end. */
export async function start() {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: mkdtempSync(join(tmpdir(), 'sport-e2e-')), INVITE_CODE: INVITE, COACH_MODE: 'mock', FLYOVER: 'off' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 20000);
    server.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(t); resolve(); } });
    server.on('exit', (c) => reject(new Error(`server exited (${c})`)));
  });
  const B = `http://localhost:${port}`;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

  const api = async (method, path, body, token) => {
    const r = await fetch(B + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    return r.json().catch(() => null);
  };
  let n = 0;
  /** A new account (German UI unless lang is given), with a coach profile unless profile: false. */
  const user = async (name, { lang = 'de', profile = { sports: ['run', 'gym'] } } = {}) => {
    const r = await api('POST', '/register', { username: `${name.toLowerCase()}${Date.now() % 1e6}${n++}`, password: 'secret12', display_name: name, invite: INVITE });
    await api('PATCH', '/me', { lang, display_name: name }, r.token);
    if (profile) await api('PUT', '/coach/profile', profile, r.token);
    const me = (await api('GET', '/me', null, r.token)).user;
    return { token: r.token, id: me.id, name, api: (m, p, b) => api(m, p, b, r.token) };
  };
  /** A phone-sized page logged in as u, opened at hash. Page errors are collected in page.errors. */
  const page = async (u, hash = '#/') => {
    const p = await browser.newPage({ viewport: { width: 400, height: 860 } });
    p.errors = [];
    p.on('pageerror', (e) => p.errors.push(e.message));
    await p.goto(B);
    await p.evaluate(({ token, id }) => { localStorage.setItem('token', token); localStorage.setItem('sfx-off', '1'); localStorage.setItem(`welcome-skip-${id}`, '1'); }, { token: u.token, id: u.id });
    await p.goto(B + '/' + hash);
    await p.reload();
    await p.waitForSelector('#view > *');
    return p;
  };
  /** Waits for a coach job (mock answers in about a second). */
  const job = async (u, id) => {
    for (let i = 0; i < 100; i++) { const j = await u.api('GET', `/coach/jobs/${id}`); if (['done', 'error'].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 100)); }
    throw new Error('coach job timed out');
  };
  /** A page nobody is logged in on (sign-up, invite links). */
  const anon = async (path = '/', lang = 'de') => {
    const p = await browser.newPage({ viewport: { width: 400, height: 860 } });
    p.errors = [];
    p.on('pageerror', (e) => p.errors.push(e.message));
    await p.goto(B);
    await p.evaluate((l) => { localStorage.setItem('lang', l); localStorage.setItem('sfx-off', '1'); }, lang);
    await p.goto(B + path);
    await p.waitForSelector('#view > *');
    return p;
  };
  const stop = async () => { await browser.close(); server.kill(); };
  return { B, api, user, page, anon, job, stop };
}
