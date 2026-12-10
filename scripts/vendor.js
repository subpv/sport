// Copies browser libraries from node_modules into web/vendor so the web UI
// (and the Android / desktop builds that bundle it) never depend on a CDN.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'web', 'vendor');
mkdirSync(out, { recursive: true });

const files = [
  ['node_modules/maplibre-gl/dist/maplibre-gl.js', 'maplibre-gl.js'],
  ['node_modules/maplibre-gl/dist/maplibre-gl.css', 'maplibre-gl.css'],
];
for (const [src, dest] of files) {
  const p = join(root, src);
  if (!existsSync(p)) { console.warn(`[vendor] missing ${src} (run npm install)`); continue; }
  cpSync(p, join(out, dest));
}
console.log('[vendor] copied browser libraries to web/vendor');
