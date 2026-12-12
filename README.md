# Sport

A self-hosted training app for you and a few friends, with a social feed, GPS recording, streaks, stats,
trophies, a 3D flyover video of your route, and a **coach powered by your own Claude subscription**.

Runs on your TrueNAS SCALE server. Use it in the browser, the **Android app**, or the **desktop app** (Windows and Fedora).

## Features

| | |
|---|---|
| **Feed** | You and your friends see each other's runs, rides and gym sessions with a map, photos and videos (the 3D flyover first). Kudos and comments. Mark an activity "only me" to keep it private. Photos and PDFs open full screen in the app. |
| **Record** | Big start button. GPS tracking for run / ride / walk / hike (keeps running with the screen off in the Android app), a stopwatch for swim / other, and a gym logger. Recordings survive app restarts, and anything recorded offline uploads when you're back online. Import GPX from a watch, or add an activity manually. Optional voice update every km. |
| **3D flyover** | Replays your route over 3D terrain with live distance, time and pace. The video (720×1280 MP4) is made by the server, not the phone: headless Chromium draws it frame by frame and ffmpeg encodes it, then it is attached to the post. Takes a few minutes on a small server. |
| **Streaks** | Week streak: weeks in a row (Monday to Sunday) with at least 2 workouts of 10+ minutes, on any days. No day streak, because rest days are part of training. This week's days and friends' streaks on the home screen. |
| **Stats** | Totals for the week, month, year and all time per sport. A 26-week activity heatmap and a 12-week chart. Best efforts (400 m, 1 km, mile, 5K, 10K, half, marathon), found anywhere inside your runs. Longest / biggest climb records. Strength PRs with estimated 1RM and a trend line. |
| **Trophies** | 47 trophies (bronze → platinum) for distance, speed, streaks, gym volume, early-bird runs and more. |
| **Coach** | Builds a week-by-week plan for the sports you pick, from your goals, history and personal bests. Shows today's session on the home screen with a *Start training* button. When you open the chat it comments on your newest workout (not before, to save tokens), and you can chat with it; answers are kept short. It always answers in the language set in the app. |
| **Gym** | Write down the equipment at your gym once: gyms are shared with everyone on the server, so others just tap **Make default**; when training somewhere else, pick that gym in the logger and the coach rewrites the workout for its equipment. The coach prescribes exact **weights, sets, reps and rest**, only with equipment your gym has, and adds weight when you rate a lift "easy". The logger has a rest timer. |
| **Garmin** | Connect your Garmin account once in *Settings*. Every 15 minutes the server imports new watch activities (GPS track, distance, heart rate, calories) into your feed, streaks, stats and trophies. Your password is used only to log in; the server keeps Garmin's login token, encrypted. Works with two-step verification. If you also recorded the same workout in the app, the watch copy is skipped. |
| **Friends** | Send a friend request to anyone on your server (they are listed, no need to swap emails); they accept or decline. Only friends see each other's activities, streaks and stats. Leaderboard by streak, km, time or workouts in the last 7 days. The *Invite* tab has your personal link (plus the server's invite code and the Android app) to share by WhatsApp & co.: whoever signs up with it needs no code and is your friend right away. |
| **Feedback** | *More → Feedback*: report a bug or an idea, with a screenshot. The admin sees everyone's feedback, answers and marks it done; the sender then gets a message in the app. Claude can read and tick off the list too, see below. |
| **Offline** | The Android app works without internet: pages show what was last loaded, and activities you save (photos included) wait on the phone and upload by themselves once the server can be reached. |
| **Weather** | Put your city in the coach profile and plans take the 16-day forecast into account. Outdoor sessions on rainy, stormy or very hot days get a warning with the dry hours, a button to move them to a dry day, and a phone notification the evening before. Forecast from [Open-Meteo](https://open-meteo.com) (free, no key); only the city's coordinates are sent. |
| **Live updates** | New Android app versions install themselves through the [BrochStore](https://store.maidev.dk). Most changes don't even need a new APK: when your server is updated, the Android app downloads just the changed interface files and uses them after a tap on *Reload* or at the next start, going back to the last working version if a new one doesn't start. See [docs/ANDROID.md](docs/ANDROID.md). |
| **Widgets** | Android home-screen widgets: the week streak (2×2, glows orange while the streak is alive) and streak + this week's distance and time + the next session (4×2). Tap to open the app, or the next session to start it. They refresh every half hour and whenever you open the app. Add them under Settings or by long-pressing the home screen. |
| **Drinking** | After a workout the app estimates your sweat loss (sport, time, pace, body weight) and tells you how much to drink; the coach mentions it too. |

## How the coach uses Claude (no API key)

The server container runs the **Claude Code CLI** (downloaded into the data folder at the first start and kept up to date at each start). It runs in headless mode (`claude -p`), logged in with **your Claude subscription**
through a long-lived token that you create once with `claude setup-token`. Every coach request (plan, workout, chat, feedback)
becomes one CLI call with your training data as context. Calls run one at a time, so they count against your normal Claude usage limits.

**Usage limits are visible to everyone.** After every coach call the server reads your subscription's **5-hour** and **weekly**
usage (from the CLI's rate-limit events and the same usage endpoint Claude Code's `/usage` uses; neither costs tokens).
The coach screen shows both as bars with their reset times, and the gym logger and chat show a compact version. When a
limit is reached, the coach shows *No tokens* with the time it comes back, and new requests fail instantly instead of waiting.

Set `COACH_MODE=mock` to try the app without Claude.

## Feedback for Claude

The admin can make a *feedback key* (More → Feedback → All → Access for Claude). With it, Claude (or any script)
reads the feedback without a login and marks it done, which sends the sender the "your feedback is done" message:

```bash
curl -H "Authorization: Bearer $SPORT_FEEDBACK_KEY" "https://your-server/api/admin/feedback?status=open&format=md"
```

```bash
curl -X PATCH -H "Authorization: Bearer $SPORT_FEEDBACK_KEY" -H 'content-type: application/json' \
  -d '{"status":"done","reply":"Fixed in the next update"}' https://your-server/api/admin/feedback/12
```

`status` can be `open`, `done` or `all`; without `format=md` the list is JSON. Screenshots are at
`/api/admin/feedback/<id>/image` (same key). A new key replaces the old one; the server stores only its hash.

## Garmin sync: how it works

Garmin has no public API for personal use, so Sport logs in the way the Garmin Connect mobile app does (the
same flow as the open-source *garth* library): your email and password go to Garmin once, Garmin returns a
login token that stays valid for about a year, and the server stores only that token (AES-256-GCM, with a key in
`DATA_DIR/secret.key` or `SECRET_KEY`). When Garmin stops accepting it, Settings shows *Login expired* with a
*Connect again* button. `GARMIN_SYNC_MIN` sets the interval (default 15, `0` = only the *Sync now* button).

Because this is an unofficial login, Garmin can change it at any time; if linking suddenly fails for everyone,
update the app. Garmin also limits login attempts: after several wrong passwords, wait an hour.

## Strava import

Settings → **Strava → Connect** opens Strava's own login page; Sport only asks for read access to activities.
Choose how far back to import (None, 7 days, 30 days, 1 year or All) and whether to **keep syncing** new
activities. Switched off, Strava is imported once and then left alone (the *Sync now* button still works).
The same switch exists for Garmin. Activities that are already in Sport (recorded on the phone or imported from
Garmin, starting within 10 minutes of each other) are not imported twice.

Strava allows about 100 API requests per 15 minutes, so a long history comes in over a few hours: the import
pauses at the limit and carries on by itself. Server setup (once): see *Strava* in [docs/TRUENAS.md](docs/TRUENAS.md).

## Install

* **Server on TrueNAS SCALE:** follow [docs/TRUENAS.md](docs/TRUENAS.md) (paste a YAML file into *Install via YAML*).
* **Android:** install *Sport* from the [BrochStore](https://store.maidev.dk); it also installs every update. See [docs/ANDROID.md](docs/ANDROID.md).
* **Fedora:** download the `.rpm` from the newest [release](https://git.maidev.dk/marlo/sport/releases),
  install it, and enter your server address. Releases have no Windows installer (there is no Windows build
  machine) and no AppImage (too big for the upload limit); build those yourself in `apps/desktop` with
  `npm ci && npm run dist:win` or `npm run dist:linux`, or use the browser. The `.rpm` installs on Fedora with `sudo dnf install ./Sport-*.rpm`.

## Releases

The code lives at https://git.maidev.dk/marlo/sport. A release is a tag; its message becomes the release notes:

```bash
git tag -a v1.2.3 -m "- what's new"
git push origin v1.2.3
```

[`.gitea/workflows/store-release.yml`](.gitea/workflows/store-release.yml) then runs the tests, builds the signed
APK (version `1.2.3`, versionCode `major*10000 + minor*100 + patch` = `10203`) and puts it on the Gitea release,
where the BrochStore picks it up; it also builds the server image `git.maidev.dk/marlo/sport:latest` and the
Fedora installer. The store's listing (name, description, icon, screenshots) is in [`store/`](store/).

## Development

```bash
npm install
npm run dev          # http://localhost:8080 with the mock coach
npm test             # server tests
npx playwright-core install --only-shell chromium   # once, for the browser tests
npm run test:e2e     # clicks through the app in headless Chromium (CHROMIUM_PATH=... for your own browser)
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

Maps: © OpenStreetMap contributors, [OpenFreeMap](https://openfreemap.org); terrain from the AWS Terrain Tiles open dataset.
