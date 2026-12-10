// Tracks the Claude subscription limits (5-hour window and weekly) so every user can see
// how much coach capacity is left and when it comes back.
//
// Two sources, both free (they cost no tokens):
//  1. rate_limit_event lines the Claude CLI prints in stream-json mode on every call.
//  2. The same usage endpoint Claude Code's /usage screen reads, called with
//     CLAUDE_CODE_OAUTH_TOKEN. Gives exact percentages for both windows.
// Plus: when a call fails because a limit was hit, the error text is parsed for the reset time.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { config } from '../config.js';

const USAGE_URL = process.env.CLAUDE_USAGE_URL || 'https://api.anthropic.com/api/oauth/usage';
const CACHE_MS = 60 * 1000;

const empty = () => ({ pct: null, resets_at: null, status: null });
const state = {
  five_hour: empty(),
  seven_day: empty(),
  limited_until: null, // ISO time; set when a call was refused because a limit is reached
  updated_at: null,
  source: null,
  model: null, // model id the CLI reported for the last answer
};
let lastFetch = 0, inflight = null, fetchError = null;

/** ms timestamp from unix seconds, ms or an ISO string. */
export function toTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) {
    const n = Number(v);
    return n < 1e12 ? n * 1000 : n;
  }
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}
const iso = (v) => { const t = toTime(v); return t ? new Date(t).toISOString() : null; };
const clampPct = (n) => (n == null || !Number.isFinite(Number(n)) ? null : Math.max(0, Math.min(100, Math.round(Number(n) * 10) / 10)));

function windowKey(type) {
  const t = String(type || '').toLowerCase();
  if (/five|5h|session|hour/.test(t)) return 'five_hour';
  if (/seven|7d|week/.test(t)) return 'seven_day';
  return null;
}

/** One `rate_limit_event` from the CLI's stream-json output. Field names are read loosely. */
export function applyEvent(ev) {
  const info = ev?.rate_limit_info || ev?.rateLimitInfo || ev;
  if (!info || typeof info !== 'object') return;
  const key = windowKey(info.rateLimitType ?? info.rate_limit_type ?? info.type);
  const status = info.status ?? null;
  const resets = iso(info.resetsAt ?? info.resets_at);
  let u = info.utilization ?? info.usage ?? null;
  if (u != null) u = Number(u) <= 1 ? Number(u) * 100 : Number(u); // fraction or percent
  if (key) {
    state[key] = { pct: clampPct(u) ?? state[key].pct, resets_at: resets || state[key].resets_at, status: status || state[key].status };
  }
  if (status === 'rejected') {
    state.limited_until = resets || state.limited_until || new Date(Date.now() + 60 * 60 * 1000).toISOString();
    if (key) state[key].pct = 100;
  }
  touch('cli');
}

/** Usage endpoint response: { five_hour: { utilization, resets_at }, seven_day: {...}, ... }. */
export function applyUsage(body) {
  if (!body || typeof body !== 'object') return;
  for (const key of ['five_hour', 'seven_day']) {
    const w = body[key];
    if (!w) continue;
    state[key] = { ...state[key], pct: clampPct(w.utilization), resets_at: iso(w.resets_at) };
  }
  // The windows are authoritative: lift a stale "limited" flag once both are below 100 %.
  if (state.limited_until && [state.five_hour, state.seven_day].every((w) => w.pct == null || w.pct < 100)) state.limited_until = null;
  touch('usage');
}

/**
 * Inspect an error message from the CLI. Returns true when it was a usage-limit refusal.
 * Known shapes: "Claude AI usage limit reached|1735689600", "You've hit your limit · resets 3pm",
 * "5-hour limit reached ∙ resets 9pm", "weekly limit reached".
 */
export function applyError(msg) {
  const text = String(msg || '');
  if (!/limit (reached|exceeded)|hit your (usage )?limit|usage limit|rate.?limit|out of (usage|credits)|429/i.test(text)) return false;
  const stamp = text.match(/\|(\d{10,13})/);
  let until = stamp ? iso(Number(stamp[1])) : null;
  if (!until) {
    const tm = text.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (tm) {
      let h = Number(tm[1]);
      const ap = tm[3]?.toLowerCase();
      if (ap === 'pm' && h < 12) h += 12;
      if (ap === 'am' && h === 12) h = 0;
      const d = new Date(); d.setHours(h, Number(tm[2] || 0), 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
      until = d.toISOString();
    }
  }
  const key = /week|7.?d|seven/i.test(text) ? 'seven_day' : /5.?h|five|hour|session/i.test(text) ? 'five_hour' : null;
  state.limited_until = until || state.limited_until || new Date(Date.now() + 15 * 60 * 1000).toISOString();
  if (key) state[key] = { ...state[key], pct: 100, resets_at: until || state[key].resets_at, status: 'rejected' };
  touch('error');
  return true;
}

function touch(source) { state.updated_at = new Date().toISOString(); state.source = source; }

/** Tokens to try for the usage endpoint: a full `claude` login (has the profile scope) first, then the setup token. */
function usageTokens() {
  const out = [];
  try {
    const f = join(process.env.HOME || homedir(), '.claude', '.credentials.json');
    const oauth = JSON.parse(readFileSync(f, 'utf8'))?.claudeAiOauth;
    if (oauth?.accessToken && (!oauth.expiresAt || oauth.expiresAt > Date.now())) out.push(oauth.accessToken);
  } catch { /* no interactive login on this server */ }
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) out.push(process.env.CLAUDE_CODE_OAUTH_TOKEN);
  return out;
}

async function fetchUsage() {
  const tokens = usageTokens();
  if (!tokens.length) return;
  let err = null;
  for (const tok of tokens) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(USAGE_URL, {
        headers: { authorization: `Bearer ${tok}`, 'anthropic-beta': 'oauth-2025-04-20', accept: 'application/json', 'user-agent': 'sport-coach' },
        signal: ctrl.signal,
      });
      if (!r.ok) {
        const body = (await r.text().catch(() => '')).slice(0, 200);
        throw new Error(`usage endpoint answered ${r.status}${/scope|permission/i.test(body) ? ' (token lacks permission)' : ''}`);
      }
      applyUsage(await r.json());
      fetchError = null;
      return;
    } catch (e) { err = e.name === 'AbortError' ? new Error('usage endpoint timed out') : e; }
    finally { clearTimeout(timer); }
  }
  if (fetchError !== err.message) console.warn('[coach] could not read Claude usage:', err.message);
  fetchError = err.message;
}

/** Refresh from the usage endpoint (cached for a minute unless force). */
export async function refreshLimits(force = false) {
  if (config.coachMode === 'mock') return;
  if (!force && Date.now() - lastFetch < CACHE_MS) return inflight;
  lastFetch = Date.now();
  inflight = fetchUsage().finally(() => { inflight = null; });
  return inflight;
}

/** Fake but realistic numbers in mock mode, so the UI can be tried without Claude. */
let mockCalls = 0;
export function mockTick() {
  mockCalls++;
  const now = Date.now();
  state.five_hour = { pct: Math.min(100, 8 + mockCalls * 6), resets_at: new Date(now + 2.5 * 3600e3).toISOString(), status: 'allowed' };
  state.seven_day = { pct: Math.min(100, 31 + mockCalls), resets_at: new Date(now + 3.2 * 86400e3).toISOString(), status: 'allowed' };
  touch('mock');
}

/** The CLI reports which model answered (stream-json init event). */
export function setModel(m) { if (m && typeof m === 'string') state.model = m; }

/** Current limits as sent to the app. */
export function limits() {
  if (state.limited_until && Date.parse(state.limited_until) <= Date.now()) state.limited_until = null;
  for (const key of ['five_hour', 'seven_day']) {
    const w = state[key];
    if (w.resets_at && Date.parse(w.resets_at) <= Date.now()) state[key] = { pct: 0, resets_at: null, status: 'allowed' };
  }
  const known = [state.five_hour, state.seven_day].some((w) => w.pct != null || w.status || w.resets_at) || !!state.limited_until;
  return {
    known,
    limited: !!state.limited_until,
    limited_until: state.limited_until,
    five_hour: state.five_hour,
    seven_day: state.seven_day,
    updated_at: state.updated_at,
    source: state.source,
    model: state.model || (config.coachMode === 'mock' ? 'mock' : config.claudeModel || null),
    error: known ? null : fetchError,
    usage_error: fetchError, // why exact percentages are missing, if they are
  };
}

/** Test helper. */
export function resetLimits() {
  state.five_hour = empty(); state.seven_day = empty(); state.limited_until = null; state.updated_at = null; state.source = null; state.model = null;
  lastFetch = 0; fetchError = null; mockCalls = 0;
}
