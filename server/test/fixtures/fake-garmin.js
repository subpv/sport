// A small stand-in for Garmin's SSO + Connect API, for tests. It verifies OAuth1 signatures with its
// own implementation, so a signing bug in the client makes the tests fail.
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';

const CK = 'ck-test', CS = 'cs-test';
const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function verifyOAuth1(req, url, form, tokenSecret) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('OAuth ')) return false;
  const p = Object.fromEntries([...h.slice(6).matchAll(/(\w+)="([^"]*)"/g)].map((m) => [decodeURIComponent(m[1]), decodeURIComponent(m[2])]));
  if (p.oauth_consumer_key !== CK || p.oauth_signature_method !== 'HMAC-SHA1') return false;
  const all = [...url.searchParams, ...Object.entries(p).filter(([k]) => k !== 'oauth_signature'), ...Object.entries(form || {})];
  const norm = all.map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join('&');
  const base = `${req.method}&${enc(`http://${req.headers.host}${url.pathname}`)}&${enc(norm)}`;
  const want = createHmac('sha1', `${enc(CS)}&${enc(tokenSecret || '')}`).update(base).digest('base64');
  return want === p.oauth_signature;
}

const day = 86400000;
const fmt = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

export function startFakeGarmin({ twinStart } = {}) {
  const state = { revoked: false, exchanges: 0, gpxCalls: 0, sigFailures: 0 };
  const now = Date.now();
  const acts = [
    { activityId: 1001, activityName: 'Watch Morning Run', startTimeGMT: fmt(now - day), startTimeLocal: fmt(now - day + 3600e3), activityType: { typeKey: 'trail_running' }, distance: 1500, duration: 600, movingDuration: 590, elapsedDuration: 620, elevationGain: 12, averageHR: 151, maxHR: 172, calories: 140, hasPolyline: true },
    { activityId: 1002, activityName: 'Strength', startTimeGMT: fmt(now - 2 * 3600e3), startTimeLocal: fmt(now - 2 * 3600e3 + 3600e3), activityType: { typeKey: 'strength_training' }, distance: 0, duration: 2700, hasPolyline: false },
    { activityId: 1003, activityName: 'Old Ride', startTimeGMT: fmt(now - 30 * day), startTimeLocal: fmt(now - 30 * day), activityType: { typeKey: 'road_biking' }, distance: 40000, duration: 5400, hasPolyline: true },
  ];
  if (twinStart) acts.push({ activityId: 1004, activityName: 'Twin', startTimeGMT: fmt(twinStart + 120e3), startTimeLocal: fmt(twinStart + 120e3), activityType: { typeKey: 'running' }, distance: 5000, duration: 1800, hasPolyline: false });

  const gpx = () => {
    let pts = '';
    for (let i = 0; i < 120; i++) pts += `<trkpt lat="${(52.1 + i * 0.0001).toFixed(6)}" lon="5.1"><ele>${10 + (i % 7)}</ele><time>${new Date(now - day + i * 5000).toISOString()}</time></trkpt>`;
    return `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>x</name><trkseg>${pts}</trkseg></trk></gpx>`;
  };

  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const form = Object.fromEntries(new URLSearchParams(body));
      const cookie = req.headers.cookie || '';
      const send = (code, data, headers = {}) => { res.writeHead(code, { 'content-type': typeof data === 'string' ? 'text/html' : 'application/json', ...headers }); res.end(typeof data === 'string' ? data : JSON.stringify(data)); };
      const page = (title, extra = '') => `<html><head><title>${title}</title></head><body><form><input type="hidden" name="_csrf" value="CSRF-1" /></form>${extra}</body></html>`;
      const p = url.pathname;

      if (p === '/consumer.json') return send(200, { consumer_key: CK, consumer_secret: CS });
      if (p === '/sso/embed' && !url.searchParams.get('ticket')) return send(200, page('GARMIN SSO'), { 'set-cookie': 'GARMIN-SSO=1; Path=/' });
      if (p === '/sso/signin' && req.method === 'GET') return cookie.includes('GARMIN-SSO=1') ? send(200, page('GARMIN Authentication Application'), { 'set-cookie': 'SESSION=abc; Path=/; HttpOnly' }) : send(403, 'no cookie');
      if (p === '/sso/signin' && req.method === 'POST') {
        if (form._csrf !== 'CSRF-1' || !cookie.includes('SESSION=abc')) return send(403, 'bad csrf');
        if (form.password !== 'pw') return send(200, page('GARMIN Authentication Application', 'Invalid sign in'));
        if (form.username === 'mfa@test') return send(200, page('Enter MFA code for login'));
        // success goes through a redirect, like the real thing
        return send(302, '', { location: '/sso/done', 'set-cookie': 'CASTGC=tgc; Path=/' });
      }
      if (p === '/sso/done') return cookie.includes('CASTGC=tgc') ? send(200, page('Success', '<script>var u = "https://sso.example/sso/embed?ticket=ST-42-abc";</script>')) : send(403, 'no tgc');
      if (p === '/sso/verifyMFA/loginEnterMfaCode') {
        if (form['mfa-code'] !== '123456') return send(200, page('Enter MFA code for login', 'Invalid code'));
        return send(200, page('Success', '<a href="https://sso.example/sso/embed?ticket=ST-43-mfa">go</a>'));
      }
      if (p === '/oauth-service/oauth/preauthorized') {
        if (!verifyOAuth1(req, url, null, '')) { state.sigFailures++; return send(401, 'bad signature'); }
        const t = url.searchParams.get('ticket');
        if (!/^ST-4[23]/.test(t)) return send(401, 'bad ticket');
        return send(200, `oauth_token=ot-1&oauth_token_secret=os-1${t.includes('mfa') ? '&mfa_token=mt-1' : ''}`, { 'content-type': 'text/plain' });
      }
      if (p === '/oauth-service/oauth/exchange/user/2.0') {
        if (!verifyOAuth1(req, url, form, 'os-1')) { state.sigFailures++; return send(401, 'bad signature'); }
        if (state.revoked) return send(401, 'revoked');
        state.exchanges++;
        return send(200, { access_token: `at-${state.exchanges}`, expires_in: 3600, refresh_token: 'rt' });
      }
      // API
      const auth = req.headers.authorization || '';
      if (!/^Bearer at-\d+$/.test(auth) || state.revoked) return send(401, { message: 'unauthorized' });
      if (p === '/userprofile-service/socialProfile') return send(200, { displayName: 'runner42', fullName: 'Test Runner' });
      if (p === '/activitylist-service/activities/search/activities') {
        const start = Number(url.searchParams.get('start')), limit = Number(url.searchParams.get('limit'));
        return send(200, acts.slice(start, start + limit));
      }
      const m = p.match(/^\/download-service\/export\/gpx\/activity\/(\d+)$/);
      if (m) { state.gpxCalls++; return send(200, gpx(), { 'content-type': 'application/gpx+xml' }); }
      send(404, { message: 'not found' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, state, url: `http://127.0.0.1:${server.address().port}` })));
}
