// Garmin Connect link for the signed-in user.
import { Router } from 'express';
import { status, link, mfa, unlink, syncSoon, setAuto } from '../garmin/sync.js';

const r = Router();
const fail = (res, e) => {
  const code = e.code || 'error';
  const http = code === 'credentials' || code === 'mfa' ? 400 : code === 'not_linked' ? 404 : code === 'rate_limited' ? 429 : 502;
  res.status(http).json({ error: e.message, code });
};

r.get('/garmin', (req, res) => res.json(status(req.user.id)));

r.post('/garmin/link', async (req, res) => {
  const { email, password, days, auto } = req.body || {};
  try { res.json({ ...(await link(req.user.id, email, password, days, auto !== false)), status: status(req.user.id) }); } catch (e) { fail(res, e); }
});

r.post('/garmin/mfa', async (req, res) => {
  try { res.json({ ...(await mfa(req.user.id, req.body?.code)), status: status(req.user.id) }); } catch (e) { fail(res, e); }
});

r.post('/garmin/sync', async (req, res) => {
  try { res.json({ ...(await syncSoon(req.user.id)), status: status(req.user.id) }); } catch (e) { fail(res, e); }
});

r.put('/garmin', (req, res) => { setAuto(req.user.id, req.body?.auto !== false); res.json(status(req.user.id)); });

r.delete('/garmin', (req, res) => { unlink(req.user.id); res.json(status(req.user.id)); });

export default r;
