// 3D flyover videos, made on the server instead of the phone: headless Chromium opens web/flyover.html,
// draws the flyover frame by frame (each frame waits for its map tiles) and ffmpeg turns the frames
// into an MP4 that is attached to the activity. One video at a time; the phone only asks and waits.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { db, json } from '../db.js';
import { config } from '../config.js';
import { localTitle } from './titles.js';

const FPS = 30;
// renderers side by side: all cores but one, at most 3 (each Chromium needs ~300 MB)
const WORKERS = Math.max(1, Math.min(Number(process.env.FLYOVER_WORKERS) || 3, cpus().length - 1));
const mediaDir = join(config.dataDir, 'media');
const jobs = new Map(); // activity id -> { status: queued|running|error, progress, error }
let chain = Promise.resolve();
let available = null;

/** Can this server render videos? Needs ffmpeg and a Chromium (Playwright's, or CHROMIUM_PATH). */
export async function flyoverAvailable() {
  if (process.env.FLYOVER === 'off') return false;
  if (available !== null) return available;
  try {
    const ff = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version'], { stdio: 'ignore' });
    if (ff.status !== 0) return (available = false);
    // start it once: Playwright's headless shell (what the image installs) is not at chromium.executablePath()
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
    await browser.close();
    available = true;
  } catch { available = false; }
  return available;
}

export function flyoverStatus(activityId) {
  const j = jobs.get(activityId);
  const media = db.prepare(`SELECT id, mime FROM media WHERE activity_id = ? AND kind = 'flyover' ORDER BY id DESC LIMIT 1`).get(activityId);
  return { status: j?.status || (media ? 'done' : 'none'), progress: j?.progress ?? (media ? 1 : 0), error: j?.error || null, media_id: media?.id ?? null };
}

/** Queue a video for this activity (the owner's, with a GPS track). */
export function queueFlyover(activityId) {
  const j = jobs.get(activityId);
  if (j && (j.status === 'queued' || j.status === 'running')) return flyoverStatus(activityId);
  jobs.set(activityId, { status: 'queued', progress: 0 });
  chain = chain.then(() => render(activityId)).catch(() => {});
  return flyoverStatus(activityId);
}

async function render(activityId) {
  const job = jobs.get(activityId);
  job.status = 'running';
  const a = db.prepare(`SELECT a.id, a.user_id, a.sport, a.title, a.track, a.moving_s, a.elapsed_s, u.display_name, u.lang
    FROM activities a JOIN users u ON u.id = a.user_id WHERE a.id = ?`).get(activityId);
  const track = json(a?.track, []);
  if (!a || track.length < 2) { Object.assign(job, { status: 'error', error: 'This activity has no GPS track' }); return; }
  const file = `${randomBytes(12).toString('hex')}.mp4`;
  const out = join(mediaDir, file);
  const browsers = [];
  const tmp = await mkdtemp(join(config.dataDir, 'flyover-'));
  const started = Date.now();
  try {
    const { chromium } = await import('playwright-core');
    const lang = a.lang === 'de' ? 'de' : 'en';
    const activity = {
      sport: a.sport, title: localTitle(a.title, lang), track, moving_s: a.moving_s, elapsed_s: a.elapsed_s,
      user: { display_name: a.display_name },
    };
    // One software-WebGL Chromium mostly works one core: a few side by side, each drawing a slice of the frames.
    const n = WORKERS;
    const pages = await Promise.all(Array.from({ length: n }, async () => {
      const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
      });
      browsers.push(browser);
      // the size of a phone in portrait: 720 x 1280 video
      const page = await browser.newPage({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 });
      page.setDefaultTimeout(120000);
      await page.goto(`http://127.0.0.1:${config.port}/flyover.html`);
      await page.waitForFunction(() => window.flyReady === true);
      return page;
    }));
    const counts = await Promise.all(pages.map((pg) => pg.evaluate(([act, l]) => window.fly.start(act, l), [activity, lang])));
    const frames = counts[0];
    let done = 0;
    await Promise.all(pages.map(async (pg, w) => {
      for (let k = Math.floor((w * frames) / n); k < Math.floor(((w + 1) * frames) / n); k++) {
        if (Date.now() - started > 45 * 60e3) throw new Error('Rendering took too long');
        await writeFile(join(tmp, `${String(k).padStart(5, '0')}.jpg`), Buffer.from(await pg.evaluate((i) => window.fly.frame(i), k), 'base64'));
        job.progress = ++done / frames;
      }
    }));
    await Promise.all(browsers.splice(0).map((br) => br.close().catch(() => {})));

    await new Promise((res, rej) => {
      const ff = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(tmp, '%05d.jpg'),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      ff.stderr.on('data', (d) => (err += d));
      ff.on('error', rej);
      ff.on('close', (c) => (c === 0 ? res() : rej(new Error(err.trim() || `ffmpeg exited with ${c}`))));
    });

    // the new video replaces an older flyover of this activity
    const old = db.prepare(`SELECT id, filename FROM media WHERE activity_id = ? AND kind = 'flyover'`).all(a.id);
    const size = statSync(out).size;
    db.prepare('INSERT INTO media (activity_id, user_id, filename, mime, kind, size) VALUES (?, ?, ?, ?, ?, ?)').run(a.id, a.user_id, file, 'video/mp4', 'flyover', size);
    for (const m of old) {
      db.prepare('DELETE FROM media WHERE id = ?').run(m.id);
      await unlink(join(mediaDir, m.filename)).catch(() => {});
    }
    jobs.delete(activityId);
    console.log(`[flyover] activity ${a.id}: ${frames} frames in ${Math.round((Date.now() - started) / 1000)} s with ${n} renderers`);
  } catch (e) {
    console.error(`[flyover] activity ${activityId} failed:`, e.message);
    Object.assign(job, { status: 'error', error: e.message });
    await unlink(out).catch(() => {});
  } finally {
    await Promise.all(browsers.map((br) => br.close().catch(() => {})));
    await rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
