import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'sport-limits-'));
process.env.CLAUDE_BIN = new URL('./fixtures/fake-claude.js', import.meta.url).pathname;
process.env.COACH_MODE = 'claude';
delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
const L = await import('../coach/limits.js');
const { askClaude, readEvents } = await import('../coach/claude.js');

test('usage endpoint body fills both windows', () => {
  L.resetLimits();
  L.applyUsage({ five_hour: { utilization: 42, resets_at: new Date(Date.now() + 3600e3).toISOString() }, seven_day: { utilization: 77.5, resets_at: new Date(Date.now() + 86400e3).toISOString() } });
  const l = L.limits();
  assert.equal(l.five_hour.pct, 42);
  assert.equal(l.seven_day.pct, 77.5);
  assert.equal(l.limited, false);
});

test('stream-json events: result found, fraction utilization becomes percent', () => {
  L.resetLimits();
  const r = readEvents([
    JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: Math.floor(Date.now() / 1000) + 99, rateLimitType: 'five_hour', utilization: 0.25 } }),
    'garbage line',
    JSON.stringify({ type: 'result', is_error: false, result: 'ok' }),
  ].join('\n'));
  assert.equal(r.result, 'ok');
  assert.equal(L.limits().five_hour.pct, 25);
});

test('limit error text sets limited_until', () => {
  L.resetLimits();
  const t = Math.floor(Date.now() / 1000) + 7200;
  assert.equal(L.applyError(`Claude AI usage limit reached|${t}`), true);
  assert.equal(L.limits().limited, true);
  assert.equal(Date.parse(L.limits().limited_until), t * 1000);
  assert.equal(L.applyError('Some other failure'), false);
});

test('fake CLI: answer + weekly warning, then limit refusal and fast fail', async () => {
  L.resetLimits();
  process.env.FAKE_CLAUDE = 'ok';
  assert.equal(await askClaude('sys', 'hi'), 'Hello from fake Claude');
  assert.equal(L.limits().seven_day.pct, 82);
  assert.equal(L.limits().seven_day.status, 'allowed_warning');
  assert.equal(L.limits().five_hour.status, 'allowed', '5h known as OK even without a percentage');
  assert.ok(L.limits().five_hour.resets_at);
  assert.equal(L.limits().model, 'claude-fable-9-1', 'model reported by the CLI');

  process.env.FAKE_CLAUDE = 'limit';
  await assert.rejects(askClaude('sys', 'hi'), (e) => e.code === 'LIMIT');
  const l = L.limits();
  assert.equal(l.limited, true);
  assert.equal(l.five_hour.pct, 100);

  process.env.FAKE_CLAUDE = 'ok'; // would succeed, but we know we're out: fails without running
  await assert.rejects(askClaude('sys', 'hi'), (e) => e.code === 'LIMIT');
});
