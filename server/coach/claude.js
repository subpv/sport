// Runs the Claude Code CLI in headless ("print") mode. It authenticates with your normal
// Claude subscription through CLAUDE_CODE_OAUTH_TOKEN (create one with `claude setup-token`),
// so no API key is needed. Calls are serialized so several users can't hammer your limits at once.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.js';
import { applyEvent, applyError, refreshLimits, limits, setModel } from './limits.js';

const workDir = join(config.dataDir, 'claude-work'); // empty dir: no CLAUDE.md or project files leak in
mkdirSync(workDir, { recursive: true });

let chain = Promise.resolve();

/**
 * Queue a Claude call. Resolves with the reply text.
 * attachments: [{ mime, data: Buffer }] images or PDFs sent along with the prompt (no file access needed).
 */
export function askClaude(systemPrompt, userPrompt, attachments = []) {
  const run = chain.then(() => callOnce(systemPrompt, userPrompt, attachments));
  chain = run.catch(() => {});
  return run;
}

function callOnce(systemPrompt, userPrompt, attachments = []) {
  // Already known to be out of tokens: fail fast instead of waiting on the CLI.
  const l = limits();
  if (l.limited) return Promise.reject(limitError(l.limited_until));
  return new Promise((resolve, reject) => {
    const args = [
      '-p',
      '--output-format', 'stream-json', // one JSON event per line, incl. rate_limit_event
      '--verbose',                       // required by the CLI for stream-json in print mode
      '--tools', '',                  // pure text answers: no shell, no file access
      '--strict-mcp-config',
      '--no-session-persistence',
      '--system-prompt', systemPrompt,
    ];
    if (config.claudeModel) args.push('--model', config.claudeModel);
    if (attachments.length) args.push('--input-format', 'stream-json'); // the message goes in as content blocks

    const child = spawn(config.claudeBin, args, {
      cwd: workDir,
      env: { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Coach timed out')); }, config.claudeTimeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(e.code === 'ENOENT' ? `Claude CLI not found ("${config.claudeBin}"). Is it installed in the container?` : e.message));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const parsed = readEvents(out);
      refreshLimits(true).catch(() => {}); // exact percentages for both windows, after every call
      if (parsed && !parsed.is_error && typeof parsed.result === 'string') return resolve(parsed.result);
      const msg = String(parsed?.result || parsed?.error || err.trim() || out.trim().split('\n').pop() || `claude exited with code ${code}`);
      if (applyError(msg)) return reject(limitError(limits().limited_until));
      if (/log ?in|auth|token|credential|401/i.test(msg)) return reject(new Error(`Claude is not logged in: set CLAUDE_CODE_OAUTH_TOKEN (run "claude setup-token" on your PC). Details: ${msg.slice(0, 300)}`));
      reject(new Error(msg.slice(0, 500)));
    });
    child.stdin.end(attachments.length ? userMessage(userPrompt, attachments) : userPrompt);
  });
}

/** One stream-json user message: the attachments as image/document blocks, then the text. */
export function userMessage(text, attachments) {
  const content = attachments.map(({ mime, data }) => ({
    type: mime === 'application/pdf' ? 'document' : 'image',
    source: { type: 'base64', media_type: mime, data: Buffer.from(data).toString('base64') },
  }));
  content.push({ type: 'text', text });
  return JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n';
}

/** Parses stream-json (or plain json) output: applies rate-limit events, returns the result event. */
export function readEvents(out) {
  let result = null;
  for (const line of String(out).split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    let ev;
    try { ev = JSON.parse(t); } catch { continue; }
    if (ev.type === 'rate_limit_event' || ev.rate_limit_info) applyEvent(ev);
    if (ev.type === 'system' && ev.model) setModel(ev.model);
    if (ev.type === 'result' || (ev.result !== undefined && ev.is_error !== undefined)) result = ev;
  }
  return result;
}

function limitError(until) {
  const when = until ? new Date(until) : null;
  const e = new Error(`Claude usage limit reached${when ? `: available again ${when.toISOString()}` : ''}.`);
  e.code = 'LIMIT';
  return e;
}

/** Pulls the first JSON object out of a reply (tolerates ```json fences and chatter). */
export function extractJson(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Coach did not return JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}
