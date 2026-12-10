// Strava link for the signed-in user (+ the public OAuth callback Strava sends the browser to).
import { Router } from 'express';
import { status, connectUrl, finishConnect, setAuto, unlink, syncUser } from '../strava/sync.js';
import { esc } from '../lib/html.js';

const r = Router();
const fail = (res, e) => {
  const code = e.code || 'error';
  const http = code === 'not_configured' ? 501 : code === 'not_linked' ? 404 : code === 'limited' ? 429 : 502;
  res.status(http).json({ error: e.message, code });
};
const soon = (p, ms = 20000) => { p.catch(() => {}); return Promise.race([p, new Promise((ok) => setTimeout(() => ok({ running: true }), ms))]); };

r.get('/strava', (req, res) => res.json(status(req.user.id)));

r.post('/strava/connect', (req, res) => {
  const { days, auto, web } = req.body || {};
  try { res.json({ url: connectUrl(req.user.id, req, { days, auto, web }) }); } catch (e) { fail(res, e); }
});

r.put('/strava', (req, res) => { setAuto(req.user.id, req.body?.auto !== false); res.json(status(req.user.id)); });

r.post('/strava/sync', async (req, res) => {
  try { res.json({ ...(await soon(syncUser(req.user.id))), status: status(req.user.id) }); } catch (e) { fail(res, e); }
});

r.delete('/strava', async (req, res) => { await unlink(req.user.id); res.json(status(req.user.id)); });

/** Strava redirects the browser here after login (no Sport token in this request: `state` ties it to the user). */
export async function stravaCallback(req, res) {
  const page = (title, text, ok) => res.status(ok ? 200 : 400).type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1016;color:#e8ecf2;font:16px system-ui,sans-serif;text-align:center">
<div style="max-width:340px;padding:24px"><img src="/icons/icon-192.png" width="72" height="72" alt="" style="border-radius:18px">
<h1 style="font-size:1.4rem;margin:16px 0 8px">${esc(title)}</h1><p style="color:#9aa4b2;line-height:1.5">${esc(text)}</p></div></body>`);
  try {
    const p = await finishConnect(req.query);
    if (p.cancelled) return page('Not connected', 'Strava was not connected. You can close this page.', false);
    if (p.web) return res.redirect('/#/settings');
    page('Strava connected', 'Your activities are being imported. Go back to the Sport app.', true);
  } catch (e) {
    page('Strava not connected', e.message, false);
  }
}

export default r;
