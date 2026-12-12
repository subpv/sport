// Installs the big programs the server uses into the data volume (TOOLS_DIR, /data/tools in the image) instead of
// baking them into the image: the registry behind Cloudflare refuses image layers over 100 MB, and each of these
// is bigger. Runs before the server at every container start: the first start downloads them (a few minutes),
// later starts only update what has a newer version. If a download fails, the copy from last time is used;
// without any copy the server still starts (the coach or the flyover videos then say what is missing).
//   Claude Code CLI  -> TOOLS_DIR/claude/bin/claude   (the coach; always the newest version)
//   Chromium shell   -> TOOLS_DIR/ms-playwright       (flyover videos; the version this image's playwright-core wants)
//   ffmpeg (static)  -> TOOLS_DIR/bin/ffmpeg          (flyover videos; johnvansickle.com build, refreshed when it changes)
import { spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const env = process.env;
const dir = env.TOOLS_DIR || join(env.DATA_DIR || './data', 'tools');
const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const log = (...a) => console.log('[tools]', ...a);
const run = (cmd, args, extraEnv = {}) =>
  spawnSync(cmd, args, { stdio: 'inherit', env: { ...env, ...extraEnv } }).status === 0;

mkdirSync(join(dir, 'bin'), { recursive: true });

// --- Claude Code CLI (the coach) ---
if ((env.COACH_MODE || 'claude') === 'claude') {
  log('Claude Code CLI: installing / updating …');
  const ok = run('npm', ['install', '-g', '--prefix', join(dir, 'claude'), '--no-fund', '--no-audit', '--loglevel=error',
    '@anthropic-ai/claude-code@latest'], { npm_config_update_notifier: 'false' });
  const has = existsSync(join(dir, 'claude', 'bin', 'claude'));
  log(ok ? 'Claude Code CLI ready' : has ? 'Claude Code CLI: update failed, using the installed one' : 'Claude Code CLI: install failed, the coach will not work until the next start');
}

if (env.FLYOVER !== 'off') {
  // --- Chromium headless shell (draws the flyover frames); its system libraries are in the image ---
  log('Chromium: checking …');
  const ok = run(process.execPath, [join(appDir, 'node_modules', 'playwright-core', 'cli.js'), 'install', '--only-shell', 'chromium'],
    { PLAYWRIGHT_BROWSERS_PATH: join(dir, 'ms-playwright') });
  log(ok ? 'Chromium ready' : 'Chromium: install failed, flyover videos are off until the next start');

  // --- ffmpeg (encodes the frames to MP4): a static build, downloaded again only when the file on the server changed ---
  const url = env.FFMPEG_URL || 'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz';
  const bin = join(dir, 'bin', 'ffmpeg'), stamp = join(dir, 'bin', 'ffmpeg.stamp');
  let tmp;
  try {
    const old = existsSync(bin) && existsSync(stamp) ? JSON.parse(readFileSync(stamp, 'utf8')) : null;
    const res = await fetch(url, { headers: old?.url === url && old.modified ? { 'If-Modified-Since': old.modified } : {} });
    if (res.status === 304) log('ffmpeg ready (up to date)');
    else if (!res.ok) throw new Error(`HTTP ${res.status}`);
    else {
      log('ffmpeg: downloading …');
      tmp = mkdtempSync(join(dir, 'ffmpeg-'));
      await pipeline(Readable.fromWeb(res.body), createWriteStream(join(tmp, 'f.tar.xz')));
      if (!run('tar', ['-xJf', join(tmp, 'f.tar.xz'), '-C', tmp])) throw new Error('could not unpack');
      const sub = readdirSync(tmp).find((n) => n.startsWith('ffmpeg-') && existsSync(join(tmp, n, 'ffmpeg')));
      if (!sub) throw new Error('no ffmpeg in the download');
      renameSync(join(tmp, sub, 'ffmpeg'), bin);
      writeFileSync(stamp, JSON.stringify({ url, modified: res.headers.get('last-modified') }));
      log('ffmpeg ready');
    }
  } catch (e) {
    log(`ffmpeg: ${e.message}; ${existsSync(bin) ? 'using the installed one' : 'flyover videos are off until the next start'}`);
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}
