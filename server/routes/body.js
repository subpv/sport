// Body composition scans: upload a photo/PDF of the printout and the coach reads the numbers,
// or type them in. Only the owner can see their scans.
import { Router } from 'express';
import multer from 'multer';
import { join, extname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { db, json } from '../db.js';
import { config } from '../config.js';
import { cleanValues, cleanDate, syncProfileWeight } from '../lib/body.js';
import { createJob } from '../coach/jobs.js';
import { todayLocal } from '../lib/streaks.js';

export const bodyDir = join(config.dataDir, 'media', 'body');
mkdirSync(bodyDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: bodyDir,
    filename: (req, file, cb) => cb(null, randomBytes(12).toString('hex') + (extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '')),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype) || file.mimetype === 'application/pdf'),
});

const r = Router();

const present = (s) => ({
  id: s.id, measured_at: s.measured_at, data: json(s.data, {}), device: s.device, notes: s.notes,
  has_file: !!s.file, mime: s.mime, pages: s.file ? 1 + json(s.files, []).length : 0, page_mimes: s.file ? [s.mime, ...json(s.files, []).map((f) => f.mime)] : [], status: s.status, error: s.error, created_at: s.created_at,
});
const own = (id, userId) => db.prepare('SELECT * FROM body_scans WHERE id = ? AND user_id = ?').get(id, userId);

r.get('/body', (req, res) => {
  const rows = db.prepare('SELECT * FROM body_scans WHERE user_id = ? ORDER BY measured_at, id').all(req.user.id);
  res.json(rows.map(present));
});

/** Manual entry (values typed in). */
r.post('/body', (req, res) => {
  const b = req.body || {};
  let data;
  try { data = cleanValues(b.data || b, { strict: true }); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (!Object.keys(data).length) return res.status(400).json({ error: 'Enter at least one value' });
  const info = db.prepare('INSERT INTO body_scans (user_id, measured_at, data, device, notes) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, cleanDate(b.measured_at, todayLocal(Number(b.tz) || 0)), JSON.stringify(data), b.device ? String(b.device).slice(0, 80) : null, b.notes ? String(b.notes).slice(0, 500) : null);
  syncProfileWeight(req.user.id);
  res.status(201).json(present(own(Number(info.lastInsertRowid), req.user.id)));
});

/** Upload a printout or screenshot: stored, then read by the coach in the background. */
// Several files: mode "pages" = pages of one scan (read together), "separate" = one scan each.
r.post('/body/scan', upload.array('file', 10), (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Upload a photo (JPG/PNG) or PDF of the scan' });
  const day = todayLocal(Number(req.body?.tz) || 0);
  const ins = db.prepare(`INSERT INTO body_scans (user_id, measured_at, file, mime, files, status) VALUES (?, ?, ?, ?, ?, 'reading')`);
  const groups = req.body?.mode === 'separate' ? files.map((f) => [f]) : [files];
  const scans = [], jobs = [];
  for (const [first, ...more] of groups) {
    const id = Number(ins.run(req.user.id, day, first.filename, first.mimetype, more.length ? JSON.stringify(more.map((f) => ({ file: f.filename, mime: f.mimetype }))) : null).lastInsertRowid);
    scans.push(present(own(id, req.user.id)));
    jobs.push(createJob(req.user.id, 'bodyscan', { scan_id: id }));
  }
  res.status(201).json({ scan: scans[0], job: jobs[0], scans, jobs });
});

/** Read the file again (e.g. after a limit error). */
r.post('/body/:id/read', (req, res) => {
  const s = own(req.params.id, req.user.id);
  if (!s?.file) return res.status(404).json({ error: 'Not found' });
  db.prepare(`UPDATE body_scans SET status = 'reading', error = NULL WHERE id = ?`).run(s.id);
  res.json({ job: createJob(req.user.id, 'bodyscan', { scan_id: s.id }) });
});

r.patch('/body/:id', (req, res) => {
  const s = own(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  let data;
  try { data = b.data ? cleanValues(b.data, { strict: true }) : json(s.data, {}); } catch (e) { return res.status(400).json({ error: e.message }); }
  db.prepare(`UPDATE body_scans SET measured_at = ?, data = ?, device = ?, notes = ?, status = CASE status WHEN 'reading' THEN 'reading' ELSE 'ok' END WHERE id = ?`)
    .run(cleanDate(b.measured_at, s.measured_at), JSON.stringify(data), b.device !== undefined ? (b.device ? String(b.device).slice(0, 80) : null) : s.device, b.notes !== undefined ? (b.notes ? String(b.notes).slice(0, 500) : null) : s.notes, s.id);
  syncProfileWeight(req.user.id);
  res.json(present(own(s.id, req.user.id)));
});

r.delete('/body/:id', async (req, res) => {
  const s = own(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  db.prepare('DELETE FROM body_scans WHERE id = ?').run(s.id);
  for (const f of [s.file, ...json(s.files, []).map((x) => x.file)]) if (f) await unlink(join(bodyDir, f)).catch(() => {});
  res.json({ ok: true });
});

r.get('/body/:id/file', (req, res) => {
  const s = own(req.params.id, req.user.id);
  if (!s?.file) return res.status(404).json({ error: 'Not found' });
  const pages = [{ file: s.file, mime: s.mime }, ...json(s.files, [])];
  const p = pages[Number(req.query.page) || 0];
  if (!p) return res.status(404).json({ error: 'Not found' });
  res.type(p.mime).sendFile(join(bodyDir, p.file), { headers: { 'Cache-Control': 'private, max-age=86400' } });
});

export default r;
