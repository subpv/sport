// Garmin Connect client: the same login flow the Garmin Connect mobile app uses (as implemented by
// the open-source "garth" library). SSO login -> ticket -> OAuth1 token (valid ~1 year) -> OAuth2
// access token (valid ~1 day, re-exchanged from the OAuth1 token when it expires).
// The password is only used during login and never stored.
import { createHmac, randomBytes } from 'node:crypto';

const env = process.env;
const DOMAIN = env.GARMIN_DOMAIN || 'garmin.com';
export const urls = {
  sso: env.GARMIN_SSO_URL || `https://sso.${DOMAIN}`,
  api: env.GARMIN_API_URL || `https://connectapi.${DOMAIN}`,
  consumer: env.GARMIN_CONSUMER_URL || 'https://thegarth.s3.amazonaws.com/oauth_consumer.json',
};
const UA_SSO = 'GCM-iOS-5.7.2.1';
const UA_OAUTH = 'com.garmin.android.apps.connectmobile';

export class GarminError extends Error {
  constructor(message, code = 'error', status = 0) { super(message); this.code = code; this.status = status; }
}

// ---- OAuth 1.0a (HMAC-SHA1) ------------------------------------------------------------------
const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

export function oauth1Header({ method, url, consumer, token = null, form = null, nonce, timestamp }) {
  const u = new URL(url);
  const oauth = {
    oauth_consumer_key: consumer.key,
    oauth_nonce: nonce || randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(timestamp || Math.floor(Date.now() / 1000)),
    oauth_version: '1.0',
    ...(token ? { oauth_token: token.key } : {}),
  };
  const params = [...u.searchParams, ...Object.entries(oauth), ...(form ? Object.entries(form) : [])]
    .map(([k, v]) => [enc(k), enc(v)])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  const base = [method.toUpperCase(), enc(u.origin + u.pathname), enc(params.map(([k, v]) => `${k}=${v}`).join('&'))].join('&');
  const sig = createHmac('sha1', `${enc(consumer.secret)}&${enc(token?.secret || '')}`).update(base).digest('base64');
  return 'OAuth ' + Object.entries({ ...oauth, oauth_signature: sig }).map(([k, v]) => `${enc(k)}="${enc(v)}"`).join(', ');
}

let consumerCache = null;
async function getConsumer() {
  if (env.GARMIN_CONSUMER_KEY && env.GARMIN_CONSUMER_SECRET) return { key: env.GARMIN_CONSUMER_KEY, secret: env.GARMIN_CONSUMER_SECRET };
  if (consumerCache) return consumerCache;
  const r = await fetch(urls.consumer, { signal: AbortSignal.timeout(15000) }).catch((e) => { throw new GarminError(`Could not load Garmin app key: ${e.message}`, 'network'); });
  if (!r.ok) throw new GarminError(`Could not load Garmin app key (${r.status})`, 'network');
  const j = await r.json();
  return (consumerCache = { key: j.consumer_key, secret: j.consumer_secret });
}

// ---- SSO session with a tiny cookie jar --------------------------------------------------------
class Session {
  constructor() { this.cookies = new Map(); this.referer = null; this.lastText = ''; }

  async request(method, url, { form, referer = true } = {}) {
    let target = url, body = form ? new URLSearchParams(form).toString() : undefined, m = method;
    for (let hop = 0; hop < 8; hop++) {
      const headers = { 'user-agent': UA_SSO, accept: 'text/html,application/xhtml+xml,*/*' };
      if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      if (referer && this.referer) headers.referer = this.referer;
      if (body) headers['content-type'] = 'application/x-www-form-urlencoded';
      let r;
      try { r = await fetch(target, { method: m, headers, body, redirect: 'manual', signal: AbortSignal.timeout(30000) }); }
      catch (e) { throw new GarminError(`Garmin is not reachable: ${e.message}`, 'network'); }
      for (const c of r.headers.getSetCookie?.() || []) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
        target = new URL(r.headers.get('location'), target).toString();
        m = 'GET'; body = undefined;
        continue;
      }
      this.lastText = await r.text();
      this.referer = target;
      if (r.status === 429) throw new GarminError('Garmin is rate limiting logins. Try again in an hour.', 'rate_limited', 429);
      if (r.status >= 400) throw new GarminError(`Garmin login page answered ${r.status}`, 'sso', r.status);
      return this.lastText;
    }
    throw new GarminError('Too many redirects during Garmin login', 'sso');
  }
}

const SSO = () => `${urls.sso}/sso`;
const SSO_EMBED = () => `${SSO()}/embed`;
const embedParams = () => ({ id: 'gauth-widget', embedWidget: 'true', gauthHost: SSO() });
const signinParams = () => ({ ...embedParams(), gauthHost: SSO_EMBED(), service: SSO_EMBED(), source: SSO_EMBED(), redirectAfterAccountLoginUrl: SSO_EMBED(), redirectAfterAccountCreationUrl: SSO_EMBED() });
const qs = (o) => new URLSearchParams(o).toString();
const csrfOf = (html) => html.match(/name="_csrf"\s+value="(.+?)"/)?.[1];
const titleOf = (html) => html.match(/<title>(.+?)<\/title>/)?.[1] || '';

/**
 * Step 1 of linking. Returns { tokens } when done, or { mfa: session } when Garmin asks for a code
 * (pass that session to finishMfa).
 */
export async function login(email, password) {
  const s = new Session();
  await s.request('GET', `${SSO_EMBED()}?${qs(embedParams())}`, { referer: false });
  const page = await s.request('GET', `${SSO()}/signin?${qs(signinParams())}`);
  const csrf = csrfOf(page);
  if (!csrf) throw new GarminError('Garmin login page changed (no CSRF token). Update the app or try later.', 'sso');
  const html = await s.request('POST', `${SSO()}/signin?${qs(signinParams())}`, { form: { username: email, password, embed: 'true', _csrf: csrf } });
  const title = titleOf(html);
  if (/MFA/i.test(title)) return { mfa: s };
  return { tokens: await afterLogin(s, html) };
}

/** Step 2 when the account uses two-step verification. */
export async function finishMfa(s, code) {
  const csrf = csrfOf(s.lastText);
  const html = await s.request('POST', `${SSO()}/verifyMFA/loginEnterMfaCode?${qs(signinParams())}`, {
    form: { 'mfa-code': String(code).trim(), embed: 'true', _csrf: csrf || '', fromPage: 'setupEnterMfaCode' },
  });
  return afterLogin(s, html);
}

async function afterLogin(s, html) {
  const title = titleOf(html);
  if (title !== 'Success') {
    if (/MFA/i.test(title)) throw new GarminError('Wrong verification code', 'mfa');
    if (/locked/i.test(html)) throw new GarminError('Garmin says this account is locked. Log in on connect.garmin.com first.', 'locked');
    throw new GarminError('Wrong Garmin email or password', 'credentials');
  }
  const ticket = html.match(/embed\?ticket=([^"]+)"/)?.[1];
  if (!ticket) throw new GarminError('Garmin login succeeded but sent no ticket', 'sso');
  const oauth1 = await getOAuth1(ticket);
  const oauth2 = await exchange(oauth1);
  return { oauth1, oauth2 };
}

async function getOAuth1(ticket) {
  const consumer = await getConsumer();
  const url = `${urls.api}/oauth-service/oauth/preauthorized?${qs({ ticket, 'login-url': SSO_EMBED(), 'accepts-mfa-tokens': 'true' })}`;
  const r = await fetch(url, { headers: { 'user-agent': UA_OAUTH, authorization: oauth1Header({ method: 'GET', url, consumer }) }, signal: AbortSignal.timeout(30000) });
  const text = await r.text();
  if (!r.ok) throw new GarminError(`Garmin token step failed (${r.status})`, 'oauth', r.status);
  const p = new URLSearchParams(text);
  if (!p.get('oauth_token')) throw new GarminError('Garmin sent no token', 'oauth');
  return { token: p.get('oauth_token'), secret: p.get('oauth_token_secret'), mfa_token: p.get('mfa_token') || null };
}

/** OAuth1 -> fresh OAuth2 access token. */
export async function exchange(oauth1) {
  const consumer = await getConsumer();
  const url = `${urls.api}/oauth-service/oauth/exchange/user/2.0`;
  const form = oauth1.mfa_token ? { mfa_token: oauth1.mfa_token } : {};
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'user-agent': UA_OAUTH, 'content-type': 'application/x-www-form-urlencoded',
      authorization: oauth1Header({ method: 'POST', url, consumer, token: { key: oauth1.token, secret: oauth1.secret }, form }),
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(30000),
  }).catch((e) => { throw new GarminError(`Garmin is not reachable: ${e.message}`, 'network'); });
  if (r.status === 401 || r.status === 403) throw new GarminError('Garmin no longer accepts the saved login. Link Garmin again.', 'relink', r.status);
  if (!r.ok) throw new GarminError(`Garmin token refresh failed (${r.status})`, 'oauth', r.status);
  const t = await r.json();
  return { access_token: t.access_token, expires_at: Date.now() + (Number(t.expires_in) || 3600) * 1000 };
}

/**
 * Authenticated API client. `tokens` is { oauth1, oauth2 }; onTokens is called when the access token
 * was renewed so the caller can store it.
 */
export function apiClient(tokens, onTokens = () => {}) {
  async function fresh(force = false) {
    if (force || !tokens.oauth2 || tokens.oauth2.expires_at < Date.now() + 60000) {
      tokens = { ...tokens, oauth2: await exchange(tokens.oauth1) };
      onTokens(tokens);
    }
    return tokens.oauth2.access_token;
  }
  async function get(path, { as = 'json' } = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch(urls.api + path, {
        headers: { authorization: `Bearer ${await fresh(attempt > 0)}`, 'user-agent': UA_SSO, accept: as === 'json' ? 'application/json' : '*/*' },
        signal: AbortSignal.timeout(60000),
      }).catch((e) => { throw new GarminError(`Garmin is not reachable: ${e.message}`, 'network'); });
      if (r.status === 401 && attempt === 0) continue;
      if (r.status === 429) throw new GarminError('Garmin is rate limiting. Will retry later.', 'rate_limited', 429);
      if (!r.ok) throw new GarminError(`Garmin API ${path.split('?')[0]} answered ${r.status}`, 'api', r.status);
      if (r.status === 204) return as === 'json' ? null : '';
      return as === 'json' ? r.json() : r.text();
    }
    throw new GarminError('Garmin no longer accepts the saved login. Link Garmin again.', 'relink', 401);
  }
  return {
    get,
    profile: () => get('/userprofile-service/socialProfile'),
    activities: (start = 0, limit = 20) => get(`/activitylist-service/activities/search/activities?start=${start}&limit=${limit}`),
    gpx: (id) => get(`/download-service/export/gpx/activity/${encodeURIComponent(id)}`, { as: 'text' }),
  };
}
