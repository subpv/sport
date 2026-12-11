import { Router } from 'express';
import { db } from '../db.js';

const r = Router();
// egym: smart machines in a circuit that set the weight themselves (eGym and similar)
const CATS = ['barbell', 'dumbbell', 'machine', 'cable', 'kettlebell', 'bodyweight', 'cardio', 'plates', 'egym', 'other'];

// Gyms are places, not personal data: everyone on the server sees every gym and its equipment,
// so one person writes down the machines and the others just pick the gym.
const GYM = `SELECT g.*, u.display_name created_by_name,
    (SELECT COUNT(*) FROM equipment e WHERE e.gym_id = g.id) items,
    (SELECT COUNT(*) FROM coach_profiles p WHERE p.gym_id = g.id) members
  FROM gyms g LEFT JOIN users u ON u.id = g.created_by`;
const myGym = (userId) => db.prepare('SELECT gym_id FROM coach_profiles WHERE user_id = ?').get(userId)?.gym_id ?? null;
const shape = (g, userId, mine) => ({ ...g, mine: g.id === mine, can_delete: g.created_by == null || g.created_by === userId });

r.get('/gyms', (req, res) => {
  const mine = myGym(req.user.id);
  res.json(db.prepare(`${GYM} ORDER BY name COLLATE NOCASE`).all().map((g) => shape(g, req.user.id, mine)));
});

/** "This is my gym": the coach plans with its equipment and the eGym circuit starts from it. */
r.put('/gyms/:id/mine', (req, res) => {
  const on = req.body?.mine !== false;
  if (on && !db.prepare('SELECT 1 FROM gyms WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Gym not found' });
  // No profile yet: a row with just the gym (level NULL = the coach form was never filled in, onboarding still shows).
  db.prepare(`INSERT INTO coach_profiles (user_id, gym_id, level) VALUES (?, ?, NULL)
              ON CONFLICT(user_id) DO UPDATE SET gym_id = excluded.gym_id, updated_at = datetime('now')`).run(req.user.id, on ? Number(req.params.id) : null);
  res.json({ mine: on });
});

r.post('/gyms', (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  if (!name) return res.status(400).json({ error: 'Name required' });
  const info = db.prepare('INSERT INTO gyms (name, notes, created_by) VALUES (?, ?, ?)').run(name, req.body?.notes ? String(req.body.notes).slice(0, 500) : null, req.user.id);
  res.status(201).json(db.prepare('SELECT * FROM gyms WHERE id = ?').get(info.lastInsertRowid));
});

r.get('/gyms/:id', (req, res) => {
  const g = db.prepare(`${GYM} WHERE g.id = ?`).get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Gym not found' });
  const gym = shape(g, req.user.id, myGym(req.user.id));
  gym.equipment = db.prepare('SELECT * FROM equipment WHERE gym_id = ? ORDER BY category, name').all(gym.id);
  res.json(gym);
});

r.patch('/gyms/:id', (req, res) => {
  const { name, notes } = req.body || {};
  if (name) db.prepare('UPDATE gyms SET name = ? WHERE id = ?').run(String(name).slice(0, 80), req.params.id);
  if (notes != null) db.prepare('UPDATE gyms SET notes = ? WHERE id = ?').run(String(notes).slice(0, 500), req.params.id);
  res.json({ ok: true });
});

// Gyms and their equipment are shared by everyone (you train at the same places); only whoever added a gym can remove it.
r.delete('/gyms/:id', (req, res) => {
  const g = db.prepare('SELECT created_by FROM gyms WHERE id = ?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Gym not found' });
  if (g.created_by != null && g.created_by !== req.user.id) return res.status(403).json({ error: 'Only the person who added this gym can delete it' });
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

/** What you did last time on each exercise: { name: { weight_kg, reps, date } }. Prefills the eGym circuit. */
r.get('/gym/last', (req, res) => {
  const want = new Set(String(req.query.names || '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 40));
  const out = {};
  const rows = db.prepare(`SELECT start_time, gym FROM activities WHERE user_id = ? AND gym IS NOT NULL ORDER BY start_time DESC LIMIT 200`).all(req.user.id);
  for (const a of rows) {
    let g; try { g = JSON.parse(a.gym); } catch { continue; }
    for (const ex of g?.exercises || []) {
      const name = String(ex.name || '').trim();
      if (!want.has(name) || out[name]) continue;
      const sets = (ex.sets || []).filter((s) => s.done !== false && (Number(s.weight_kg) || Number(s.reps)));
      const top = sets.reduce((b, s) => (!b || Number(s.weight_kg) > Number(b.weight_kg) ? s : b), null);
      if (top) out[name] = { weight_kg: Number(top.weight_kg) || 0, reps: Number(top.reps) || 0, date: a.start_time.slice(0, 10) };
    }
    if (Object.keys(out).length === want.size) break;
  }
  res.json(out);
});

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
