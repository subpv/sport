import { Router } from 'express';
import { db } from '../db.js';

const r = Router();
const CATS = ['barbell', 'dumbbell', 'machine', 'cable', 'kettlebell', 'bodyweight', 'cardio', 'plates', 'other'];

r.get('/gyms', (req, res) => {
  const gyms = db.prepare('SELECT g.*, (SELECT COUNT(*) FROM equipment e WHERE e.gym_id = g.id) items FROM gyms g ORDER BY name').all();
  res.json(gyms);
});

r.post('/gyms', (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  if (!name) return res.status(400).json({ error: 'Name required' });
  const info = db.prepare('INSERT INTO gyms (name, notes, created_by) VALUES (?, ?, ?)').run(name, req.body?.notes ? String(req.body.notes).slice(0, 500) : null, req.user.id);
  res.status(201).json(db.prepare('SELECT * FROM gyms WHERE id = ?').get(info.lastInsertRowid));
});

r.get('/gyms/:id', (req, res) => {
  const gym = db.prepare('SELECT * FROM gyms WHERE id = ?').get(req.params.id);
  if (!gym) return res.status(404).json({ error: 'Gym not found' });
  gym.equipment = db.prepare('SELECT * FROM equipment WHERE gym_id = ? ORDER BY category, name').all(gym.id);
  res.json(gym);
});

r.patch('/gyms/:id', (req, res) => {
  const { name, notes } = req.body || {};
  if (name) db.prepare('UPDATE gyms SET name = ? WHERE id = ?').run(String(name).slice(0, 80), req.params.id);
  if (notes != null) db.prepare('UPDATE gyms SET notes = ? WHERE id = ?').run(String(notes).slice(0, 500), req.params.id);
  res.json({ ok: true });
});

r.delete('/gyms/:id', (req, res) => {
  db.prepare('DELETE FROM gyms WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

function cleanItem(b) {
  const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));
  return {
    name: String(b.name || '').trim().slice(0, 80),
    category: CATS.includes(b.category) ? b.category : 'other',
    min_kg: num(b.min_kg), max_kg: num(b.max_kg), step_kg: num(b.step_kg),
    count: Math.max(1, Math.round(Number(b.count) || 1)),
    notes: b.notes ? String(b.notes).slice(0, 300) : null,
  };
}

r.post('/gyms/:id/equipment', (req, res) => {
  if (!db.prepare('SELECT 1 FROM gyms WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Gym not found' });
  const items = (Array.isArray(req.body) ? req.body : [req.body]).map(cleanItem).filter((i) => i.name);
  const ins = db.prepare('INSERT INTO equipment (gym_id, name, category, min_kg, max_kg, step_kg, count, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const i of items) ins.run(req.params.id, i.name, i.category, i.min_kg, i.max_kg, i.step_kg, i.count, i.notes);
  res.status(201).json(db.prepare('SELECT * FROM equipment WHERE gym_id = ? ORDER BY category, name').all(req.params.id));
});

r.put('/equipment/:id', (req, res) => {
  const i = cleanItem(req.body || {});
  if (!i.name) return res.status(400).json({ error: 'Name required' });
  db.prepare('UPDATE equipment SET name=?, category=?, min_kg=?, max_kg=?, step_kg=?, count=?, notes=? WHERE id = ?')
    .run(i.name, i.category, i.min_kg, i.max_kg, i.step_kg, i.count, i.notes, req.params.id);
  res.json(db.prepare('SELECT * FROM equipment WHERE id = ?').get(req.params.id));
});

r.delete('/equipment/:id', (req, res) => {
  db.prepare('DELETE FROM equipment WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

export default r;
