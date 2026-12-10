# Sport

A self-hosted training app for you and a few friends, with a social feed, GPS recording, streaks, stats,
trophies, a 3D flyover video of your route, and a **coach powered by your own Claude subscription**.

Runs on your TrueNAS SCALE server. Use it in the browser, the **Android app**, or the **desktop app** (Windows and Fedora).

## Features

| | |
|---|---|
| **Feed** | Everyone on your server sees each other's runs, rides and gym sessions with a map, photos and videos. Kudos 👏 and comments. Mark an activity "only me" to keep it private. |
| **Record** | Big ▶ button. GPS tracking for run / ride / walk / hike (keeps running with the screen off in the Android app), a stopwatch for swim / other, and a gym logger. Recordings survive app restarts, and anything recorded offline uploads when you're back online. Import GPX from a watch, or add an activity manually. |
| **3D flyover** | Replays your route over 3D terrain with live distance, time and pace, and records it as a video you can attach to the post. |
| **Streaks** | Day streak and week streak (Strava-style: at least one activity per week), the last 7 days, and friends' streaks on the home screen. |
| **Stats** | Totals for the week, month, year and all time per sport. A 12-week chart. Best efforts (400 m, 1 km, mile, 5K, 10K, half, marathon), found anywhere inside your runs. Longest / biggest climb records. Strength PRs with estimated 1RM and a trend line. |
| **Trophies** | 40 trophies (bronze → platinum) for distance, speed, streaks, gym volume, early-bird runs and more. |
| **Coach** | Builds a week-by-week plan for the sports you pick, from your goals, history and personal bests. Shows today's session on the home screen with a *Start training* button. Gives feedback after every workout, and you can chat with it. |
| **Gym** | Write down the equipment at your gym (shared with friends). The coach prescribes exact **weights, sets, reps and rest**, only with equipment your gym has, and adds weight when you rate a lift "easy". The logger has a rest timer. |
| **Friends** | Leaderboard by streak, km, time or workouts in the last 7 days. Athlete pages. |

## How the coach uses Claude (no API key)

The server container includes the **Claude Code CLI**. It runs in headless mode (`claude -p`), logged in with **your Claude subscription**
through a long-lived token that you create once with `claude setup-token`. Every coach request (plan, workout, chat, feedback)
becomes one CLI call with your training data as context. Calls run one at a time, so they count against your normal Claude usage limits.

**Usage limits are visible to everyone.** After every coach call the server reads your subscription's **5-hour** and **weekly**
usage (from the CLI's rate-limit events and the same usage endpoint Claude Code's `/usage` uses; neither costs tokens).
The coach screen shows both as bars with their reset times, and the gym logger and chat show a compact version. When a
limit is reached, the coach shows *No tokens* with the time it comes back, and new requests fail instantly instead of waiting.

Set `COACH_MODE=mock` to try the app without Claude.

## Install

* **Server on TrueNAS SCALE:** follow [docs/TRUENAS.md](docs/TRUENAS.md) (paste a YAML file into *Install via YAML*).
* **Android:** [docs/ANDROID.md](docs/ANDROID.md)
* **Windows / Fedora:** download the installer from the [Apps workflow](../../actions/workflows/apps.yml) artifacts (or a release),
  run it, and enter your server address. The `.rpm` installs on Fedora with `sudo dnf install ./Sport-*.rpm`.

## Development

```bash
npm install
npm run dev          # http://localhost:8080 with the mock coach
npm test
```

```
server/          Node.js (Express + built-in SQLite)
  routes/        REST API
  lib/           GPS maths, best efforts, streaks, stats, trophies
  coach/         Claude CLI runner, prompts, context builder, job queue
web/             The UI (plain JS modules, no build step), served by the server and bundled into the apps
apps/android/    Capacitor wrapper + background GPS plugin
apps/desktop/    Electron wrapper (Windows .exe, Fedora .rpm, AppImage)
deploy/          TrueNAS YAML
```

Server settings (environment variables): `PORT`, `DATA_DIR`, `INVITE_CODE`, `APP_NAME`, `COACH_MODE` (`claude`|`mock`),
`CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_MODEL`, `CLAUDE_TIMEOUT_MS`, `MAX_UPLOAD_MB`.

Maps: © OpenStreetMap contributors, [OpenFreeMap](https://openfreemap.org), CARTO; terrain from the AWS Terrain Tiles open dataset.
