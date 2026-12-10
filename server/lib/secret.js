// Encrypts small secrets at rest (Garmin tokens). The key comes from SECRET_KEY, or is created once
// in DATA_DIR/secret.key (readable only by the server user). Losing the key only means re-linking.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.js';

let key = null;
function getKey() {
  if (key) return key;
  if (process.env.SECRET_KEY) return (key = createHash('sha256').update(process.env.SECRET_KEY).digest());
  const file = join(config.dataDir, 'secret.key');
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  return (key = createHash('sha256').update(readFileSync(file, 'utf8').trim()).digest());
}

export function seal(obj) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', getKey(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

export function unseal(str) {
  const buf = Buffer.from(String(str), 'base64');
  const d = createDecipheriv('aes-256-gcm', getKey(), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
}
