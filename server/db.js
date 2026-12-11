import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, accessSync, constants } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';

try {
  mkdirSync(config.dataDir, { recursive: true });
  mkdirSync(join(config.dataDir, 'media'), { recursive: true });
  accessSync(config.dataDir, constants.W_OK);
} catch (e) {
  const uid = process.getuid?.() ?? '?', gid = process.getgid?.() ?? '?';
  console.error(`\nSport can't write to its data folder ${config.dataDir} (${e.code || e.message}).`);
  console.error(`It runs as user ${uid}:${gid}. Give that user the folder on the host, e.g. on TrueNAS:`);
  console.error(`  chown -R ${uid}:${gid} /mnt/<pool>/<dataset>/sport/data\n`);
  process.exit(1);
}
// HOME is where the Claude CLI keeps its settings; inside Docker it lives on the data volume.
try { if (process.env.HOME) mkdirSync(process.env.HOME, { recursive: true }); } catch { /* read-only home is fine outside Docker */ }

export const db = new DatabaseSync(join(config.dataDir, 'sport.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  avatar_color  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tokens (
  token       TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device      TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  last_used   TEXT
);

-- One row per recorded / imported / manual activity (runs, rides, gym sessions ...)
CREATE TABLE IF NOT EXISTS activities (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport         TEXT NOT NULL,
  title         TEXT NOT NULL,
  description   TEXT,
  start_time    TEXT NOT NULL,              -- ISO 8601 UTC
  tz_offset_min INTEGER NOT NULL DEFAULT 0, -- minutes east of UTC on the recording device
  elapsed_s     INTEGER NOT NULL DEFAULT 0,
  moving_s      INTEGER NOT NULL DEFAULT 0,
  distance_m    REAL NOT NULL DEFAULT 0,
  elev_gain_m   REAL NOT NULL DEFAULT 0,
  track         TEXT,                       -- JSON [[lat, lon, ele, t_s, seg], ...]
  gym           TEXT,                       -- JSON {exercises:[{name, equipment, sets:[{reps, weight_kg, done}] , effort}]}
  bests         TEXT,                       -- JSON {"1000": seconds, ...}
  volume_kg     REAL NOT NULL DEFAULT 0,
  feeling       INTEGER,                    -- 1..5 how it felt
  visibility    TEXT NOT NULL DEFAULT 'everyone', -- everyone | private
  plan_session_id INTEGER,
  client_uuid   TEXT UNIQUE,                -- for idempotent offline uploads
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_act_user_time ON activities(user_id, start_time DESC);
CREATE INDEX IF NOT EXISTS idx_act_time ON activities(start_time DESC);

CREATE TABLE IF NOT EXISTS media (
  id          INTEGER PRIMARY KEY,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  mime        TEXT NOT NULL,
  kind        TEXT NOT NULL,                -- photo | video | flyover
  size        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kudos (
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (activity_id, user_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id          INTEGER PRIMARY KEY,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Likes on comments (a heart, like kudos for activities).
CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id  INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS trophies (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trophy_id   TEXT NOT NULL,
  activity_id INTEGER,
  unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, trophy_id)
);

-- Gyms are shared between everyone on the server, so friends at the same gym
-- only have to type the equipment list once.
CREATE TABLE IF NOT EXISTS gyms (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  notes       TEXT,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS equipment (
  id          INTEGER PRIMARY KEY,
  gym_id      INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,                -- barbell | dumbbell | machine | cable | kettlebell | bodyweight | cardio | other
  min_kg      REAL,
  max_kg      REAL,
  step_kg     REAL,
  count       INTEGER NOT NULL DEFAULT 1,
  notes       TEXT
);

CREATE TABLE IF NOT EXISTS coach_profiles (
  user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sports         TEXT NOT NULL DEFAULT '["run"]', -- JSON array
  goals          TEXT,
  level          TEXT DEFAULT 'beginner',
  days_per_week  INTEGER DEFAULT 2,
  session_min    INTEGER DEFAULT 45,
  preferred_days TEXT,                     -- JSON array of 1..7 (Mon..Sun)
  age            INTEGER,
  sex            TEXT,
  weight_kg      REAL,
  height_cm      REAL,
  injuries       TEXT,
  gym_id         INTEGER REFERENCES gyms(id) ON DELETE SET NULL,
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS plans (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  summary     TEXT,
  start_date  TEXT NOT NULL,                -- YYYY-MM-DD (a Monday)
  weeks       INTEGER NOT NULL,
  raw         TEXT NOT NULL,                -- JSON returned by the coach
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS plan_sessions (
  id          INTEGER PRIMARY KEY,
  plan_id     INTEGER REFERENCES plans(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,                -- YYYY-MM-DD
  sport       TEXT NOT NULL,
  title       TEXT NOT NULL,
  details     TEXT NOT NULL,                -- JSON session from the coach
  activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL,
  skipped     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ps_user_date ON plan_sessions(user_id, date);

CREATE TABLE IF NOT EXISTS coach_messages (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL,                -- user | coach
  content     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS coach_jobs (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,                -- plan | workout | chat | feedback
  status      TEXT NOT NULL DEFAULT 'queued', -- queued | running | done | error
  input       TEXT,
  result      TEXT,
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

-- Garmin Connect link: only Garmin's tokens are stored (encrypted), never the password.
CREATE TABLE IF NOT EXISTS garmin_links (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  garmin_user   TEXT,                        -- display name from Garmin, for the settings page
  tokens        TEXT NOT NULL,               -- AES-GCM encrypted {oauth1, oauth2}
  status        TEXT NOT NULL DEFAULT 'ok',  -- ok | error | relink
  error         TEXT,
  last_sync     TEXT,
  imported      INTEGER NOT NULL DEFAULT 0,
  import_from   TEXT NOT NULL,               -- ISO time: activities before this are not imported
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS strava_links (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  athlete       TEXT,                        -- name from Strava, for the settings page
  tokens        TEXT NOT NULL,               -- AES-GCM encrypted {access_token, refresh_token, expires_at}
  auto          INTEGER NOT NULL DEFAULT 1,  -- 1 = keep importing new activities, 0 = imported once
  status        TEXT NOT NULL DEFAULT 'ok',  -- ok | error | limited | relink
  error         TEXT,
  last_sync     TEXT,
  imported      INTEGER NOT NULL DEFAULT 0,
  import_from   TEXT NOT NULL,
  done          INTEGER NOT NULL DEFAULT 0,  -- 1 once the chosen history is fully imported
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Body composition measurements (InBody, Tanita, smart scales, ...). Private to their owner.
CREATE TABLE IF NOT EXISTS body_scans (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  measured_at   TEXT NOT NULL,               -- YYYY-MM-DD
  data          TEXT NOT NULL DEFAULT '{}',  -- {weight_kg, muscle_kg, fat_pct, ...}
  device        TEXT,
  notes         TEXT,
  file          TEXT,                        -- uploaded printout/photo in media/body
  mime          TEXT,
  status        TEXT NOT NULL DEFAULT 'ok',  -- ok | reading | error
  error         TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS body_scans_user ON body_scans(user_id, measured_at);
`);

// Small migrations for databases created by older versions.
const hasColumn = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
if (!hasColumn('activities', 'source')) db.exec('ALTER TABLE activities ADD COLUMN source TEXT');
if (!hasColumn('users', 'avatar_v')) db.exec('ALTER TABLE users ADD COLUMN avatar_v INTEGER'); // photo version, NULL = colour only
// Metric only: drop the old mile best effort from activities saved by earlier versions.
db.exec(`UPDATE activities SET bests = json_remove(bests, '$."1609"') WHERE bests LIKE '%"1609"%'`);
if (!hasColumn('users', 'lang')) db.exec('ALTER TABLE users ADD COLUMN lang TEXT'); // en | de, for the coach's replies
// Friends: user_id asked friend_id; 'pending' until accepted. Only friends see each other's activities and stats.
db.exec(`CREATE TABLE IF NOT EXISTS friendships (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'pending',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_at TEXT,
  PRIMARY KEY (user_id, friend_id)
)`);
// Garmin/Strava activities you deleted in Sport: the next sync must not bring them back.
db.exec(`CREATE TABLE IF NOT EXISTS deleted_imports (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_uuid TEXT NOT NULL,
  deleted_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, client_uuid)
)`);
if (!hasColumn('coach_profiles', 'birthdate')) db.exec('ALTER TABLE coach_profiles ADD COLUMN birthdate TEXT'); // YYYY-MM-DD; age follows from it
if (!hasColumn('body_scans', 'files')) db.exec('ALTER TABLE body_scans ADD COLUMN files TEXT'); // more pages of the same scan: [{file, mime}]
if (!hasColumn('coach_profiles', 'city')) db.exec('ALTER TABLE coach_profiles ADD COLUMN city TEXT'); // for the weather
if (!hasColumn('coach_profiles', 'lat')) db.exec('ALTER TABLE coach_profiles ADD COLUMN lat REAL');
if (!hasColumn('coach_profiles', 'lon')) db.exec('ALTER TABLE coach_profiles ADD COLUMN lon REAL');
if (!hasColumn('garmin_links', 'auto')) db.exec('ALTER TABLE garmin_links ADD COLUMN auto INTEGER NOT NULL DEFAULT 1');

/** Run fn inside a transaction. */
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const json = (s, fallback = null) => {
  if (s == null) return fallback;
  try { return JSON.parse(s); } catch { return fallback; }
};
