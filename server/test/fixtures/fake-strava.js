// Tiny stand-in for Strava's OAuth + API, for tests.
import { createServer } from 'node:http';

export function startFakeStrava() {
  const now = Date.now(), day = 86400e3;
  const iso = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');
  const acts = [
    { id: 501, name: 'Strava Lunch Run', sport_type: 'TrailRun', start_date: iso(now - 3 * 3600e3), utc_offset: 3600, distance: 2000, moving_time: 700, elapsed_time: 720,
      total_elevation_gain: 15, average_heartrate: 160, max_heartrate: 180, map: { summary_polyline: 'abc' } },
    { id: 502, name: 'Leg Day', sport_type: 'WeightTraining', start_date: iso(now - 2 * day), utc_offset: 3600, distance: 0, moving_time: 3000, elapsed_time: 3000, map: { summary_polyline: '' } },
    { id: 503, name: 'Old Ride', sport_type: 'GravelRide', start_date: iso(now - 200 * day), utc_offset: 7200, distance: 30000, moving_time: 4000, elapsed_time: 4300, map: { summary_polyline: 'xyz' } },
    { id: 504, name: 'Secret Walk', sport_type: 'Walk', start_date: iso(now - 400 * day), utc_offset: 0, distance: 3000, moving_time: 2000, elapsed_time: 2100, private: true, map: { summary_polyline: 'q' } },
  ];
  const state = { tokens: 0, refreshes: 0, streamCalls: 0, limitStreamsAfter: Infinity, deauth: 0, access: 'at-1' };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let body = ''; for await (const c of req) body += c;
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (url.pathname === '/oauth/token') {
      const b = JSON.parse(body || '{}');
      if (b.client_id !== 'cid' || b.client_secret !== 'csecret') return send(401, { message: 'bad client' });
      if (b.grant_type === 'authorization_code') {
        if (b.code !== 'good-code') return send(400, { message: 'bad code' });
        state.tokens++;
        // already expired, so the first API call has to refresh
        return send(200, { access_token: 'at-0', refresh_token: 'rt-1', expires_at: Math.floor(Date.now() / 1000) - 10, athlete: { firstname: 'Marlo', lastname: 'S' } });
      }
      if (b.grant_type === 'refresh_token' && b.refresh_token === 'rt-1') { state.refreshes++; return send(200, { access_token: state.access, refresh_token: 'rt-1', expires_at: Math.floor(Date.now() / 1000) + 21600 }); }
      return send(400, { message: 'bad grant' });
    }
    if (url.pathname === '/oauth/deauthorize') { state.deauth++; return send(200, {}); }
    if (req.headers.authorization !== `Bearer ${state.access}`) return send(401, { message: 'Authorization Error' });
    if (url.pathname === '/api/v3/athlete/activities') {
      const after = Number(url.searchParams.get('after')) * 1000, page = Number(url.searchParams.get('page')), per = Number(url.searchParams.get('per_page'));
      const list = acts.filter((a) => Date.parse(a.start_date) > after).sort((a, b) => Date.parse(a.start_date) - Date.parse(b.start_date));
      return send(200, list.slice((page - 1) * per, page * per));
    }
    const m = url.pathname.match(/^\/api\/v3\/activities\/(\d+)\/streams$/);
    if (m) {
      if (state.streamCalls >= state.limitStreamsAfter) return send(429, { message: 'Rate Limit Exceeded' });
      state.streamCalls++;
      const n = 120, latlng = [], time = [], altitude = [];
      for (let i = 0; i < n; i++) { latlng.push([55.67 + i * 0.0001, 12.56 + i * 0.0001]); time.push(i * 5); altitude.push(10 + i * 0.1); }
      return send(200, { latlng: { data: latlng }, time: { data: time }, altitude: { data: altitude } });
    }
    send(404, { message: 'not found' });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, state, url: `http://127.0.0.1:${server.address().port}` })));
}
