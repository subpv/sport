#!/usr/bin/env node
// Stands in for the Claude CLI in tests. FAKE_CLAUDE=ok | limit
process.stdin.resume();
process.stdin.on('end', () => {
  const reset = Math.floor(Date.now() / 1000) + 3600;
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  out({ type: 'system', subtype: 'init', model: 'claude-fable-9-1' });
  if (process.env.FAKE_CLAUDE === 'limit') {
    out({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: reset, rateLimitType: 'five_hour' } });
    out({ type: 'result', subtype: 'success', is_error: true, result: `Claude AI usage limit reached|${reset}` });
    process.exit(1);
  }
  // the real CLI often sends the 5-hour window without a percentage
  out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: reset, rateLimitType: 'five_hour' } });
  out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: reset, rateLimitType: 'seven_day', utilization: 0.82 } });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'hi' }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'Hello from fake Claude' });
});
