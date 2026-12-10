import { resolve } from 'node:path';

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
  claudeModel: env.CLAUDE_MODEL || '',          // e.g. "sonnet" or "opus"; empty = CLI default
  claudeTimeoutMs: Number(env.CLAUDE_TIMEOUT_MS || 5 * 60 * 1000),
  // Minutes between automatic Garmin Connect syncs (0 = off; "Sync now" still works).
  garminSyncMin: Number(env.GARMIN_SYNC_MIN ?? 15),
  maxUploadMb: Number(env.MAX_UPLOAD_MB || 300),
};
