// Live updates of the app's interface. The Android app ships with a copy of web/; when the server has a newer
// one, the app downloads just the files that changed (checked by SHA-256) and switches to them on the next
// start, falling back to the last working copy if the new one doesn't start. Native code (GPS, widgets,
// sharing) still needs a new APK: NATIVE_API says which native features this web/ expects.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Bump together with LiveUpdatePlugin.NATIVE_API when web/ starts using a new native plugin or method. */
export const NATIVE_API = 1;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/** { version, native, files: [{ p, h, s }] } for every file under dir (paths with forward slashes). */
export function webManifest(dir, version) {
  const files = walk(dir).map((f) => {
    const buf = readFileSync(f);
    return { p: relative(dir, f).split(sep).join('/'), h: createHash('sha256').update(buf).digest('hex'), s: buf.length };
  }).sort((a, b) => (a.p < b.p ? -1 : 1));
  return { version, native: NATIVE_API, files };
}
