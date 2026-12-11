import { Router } from 'express';
import { userStats } from '../lib/stats.js';
import { computeStreaks } from '../lib/streaks.js';
import { listTrophies } from '../lib/trophies.js';
import { db } from '../db.js';

const r = Router();
const uid = (req) => Number(req.query.user) || req.user.id;
const exists = (id) => !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id);

r.get('/stats', (req, res) => {
  const id = uid(req);
  if (!exists(id)) return res.status(404).json({ error: 'User not found' });
  const tz = Number(req.query.tz) || 0;
  res.json({ ...userStats(id, tz, id === req.user.id), streaks: computeStreaks(id, tz) });
});

r.get('/trophies', (req, res) => {
  const id = uid(req);
  if (!exists(id)) return res.status(404).json({ error: 'User not found' });
  res.json(listTrophies(id, { progress: id === req.user.id })); // progress only for yourself (it can reveal bodyweight)
});

export default r;
