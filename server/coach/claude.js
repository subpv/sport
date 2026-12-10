// Runs the Claude Code CLI in headless ("print") mode. It authenticates with your normal
// Claude subscription through CLAUDE_CODE_OAUTH_TOKEN (create one with `claude setup-token`),
// so no API key is needed. Calls are serialized so several users can't hammer your limits at once.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.js';

const workDir = join(config.dataDir, 'claude-work'); // empty dir: no CLAUDE.md or project files leak in
mkdirSync(workDir, { recursive: true });

let chain = Promise.resolve();

/** Queue a Claude call. Resolves with the reply text. */
export function askClaude(systemPrompt, userPrompt) {
  const run = chain.then(() => callOnce(systemPrompt, userPrompt));
  chain = run.catch(() => {});
  return run;
}

function callOnce(systemPrompt, userPrompt) {
  return new Promise((resolve, reject) => {
    const args = [
      '-p',
      '--output-format', 'json',
      '--tools', '',                  // pure text answers: no shell, no file access
      '--strict-mcp-config',
      '--no-session-persistence',
      '--system-prompt', systemPrompt,
    ];
    if (config.claudeModel) args.push('--model', config.claudeModel);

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
      let parsed = null;
      try { parsed = JSON.parse(out); } catch { /* not json */ }
      if (parsed && !parsed.is_error && typeof parsed.result === 'string') return resolve(parsed.result);
      const msg = parsed?.result || err.trim() || out.trim() || `claude exited with code ${code}`;
      if (/log ?in|auth|token|credential|401/i.test(msg)) return reject(new Error(`Claude is not logged in: set CLAUDE_CODE_OAUTH_TOKEN (run "claude setup-token" on your PC). Details: ${msg.slice(0, 300)}`));
      reject(new Error(msg.slice(0, 500)));
    });
    child.stdin.end(userPrompt);
  });
}

/** Pulls the first JSON object out of a reply (tolerates ```json fences and chatter). */
export function extractJson(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Coach did not return JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}
