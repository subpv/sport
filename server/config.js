import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;

export const config = {
  port: Number(env.PORT || 8080),
  dataDir: resolve(env.DATA_DIR || './data'),
  appName: env.APP_NAME || 'Sport',
  // Required to create an account. If empty, registration is open (fine on a LAN / Tailscale only).
  inviteCode: env.INVITE_CODE || '',
  // claude = run the Claude Code CLI (uses your Claude subscription via CLAUDE_CODE_OAUTH_TOKEN)
  // mock   = canned answers, for development without Claude
  coachMode: env.COACH_MODE || 'claude',
  claudeBin: env.CLAUDE_BIN || 'claude',
  claudeModel: env.CLAUDE_MODEL ?? 'opus',      // "opus" = the newest Opus; "sonnet" is faster and uses less of your limit; empty = CLI default
  claudeTimeoutMs: Number(env.CLAUDE_TIMEOUT_MS || 5 * 60 * 1000),
  // Minutes between automatic Garmin Connect syncs (0 = off; "Sync now" still works).
  garminSyncMin: Number(env.GARMIN_SYNC_MIN ?? 15),
  // Strava: create your own API app at strava.com/settings/api (free) and paste its id + secret.
  stravaClientId: env.STRAVA_CLIENT_ID || '',
  stravaClientSecret: env.STRAVA_CLIENT_SECRET || '',
  // Public address of this server (e.g. https://sport.example.com), for Strava's login redirect.
  // Empty = taken from the request (works behind Cloudflare / a reverse proxy).
  publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
  // Weather for the coach plan (Open-Meteo, free, no key). Only the city's coordinates are sent.
  weatherUrl: env.WEATHER_URL || 'https://api.open-meteo.com/v1/forecast',
  geocodeUrl: env.GEOCODE_URL || 'https://geocoding-api.open-meteo.com/v1/search',
  maxUploadMb: Number(env.MAX_UPLOAD_MB || 300),
  // The Android app for one-tap updates and invites (release images bake it in)
  apkDir: env.SPORT_APK_DIR || resolve(dirname(fileURLToPath(import.meta.url)), '..', 'apk'),
};
