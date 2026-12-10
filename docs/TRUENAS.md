# Install on TrueNAS SCALE

You need TrueNAS SCALE 24.10 (Electric Eel) or newer (the versions with Docker-based apps and *Install via YAML*).

## 1. Create the Claude token (on your PC, once)

The coach uses your normal Claude subscription (Pro or Max) through the Claude Code CLI.

1. Install Claude Code on your PC: https://claude.com/claude-code
2. Run:
   ```bash
   claude setup-token
   ```
3. Log in in the browser window that opens. The command prints a long token starting with `sk-ant-oat…`.
   Copy it: this is your `CLAUDE_CODE_OAUTH_TOKEN`. Treat it like a password.

## 2. Create a dataset for the data

*Datasets → Add Dataset* under your apps pool, e.g. `tank/apps/sport`.
Under *Edit Permissions*, make the user **apps** (uid 568) and group **apps** the owner.
The database, photos, videos and the Claude config all live here, so include it in your snapshots and backups.

## 3. Install via YAML

1. *Apps → Discover Apps →* **⋮** (top right) *→ Install via YAML*.
2. Name: `sport`.
3. Paste [`deploy/truenas-compose.yaml`](../deploy/truenas-compose.yaml) and change:
   * `TZ`: your time zone
   * `INVITE_CODE`: any code; friends need it to sign up
   * `CLAUDE_CODE_OAUTH_TOKEN`: the token from step 1
   * the volume path `/mnt/tank/apps/sport` → your dataset
4. Save. TrueNAS pulls `ghcr.io/subpv/sport:latest` and starts it.
5. Open `http://<truenas-ip>:30080` and create your account. **The first account becomes the admin.**

> If the pull fails with "unauthorized", open the package page on GitHub
> (your profile → *Packages → sport → Package settings*) and set the visibility to **Public**.

## 4. Use it outside your home (recommended: Tailscale)

GPS runs are recorded on the phone and uploaded when you're back online, but to see the feed or ask the coach
while you're away, the phone needs to reach the server:

* Install the **Tailscale** app from the TrueNAS app catalog, and Tailscale on your phone and PC.
* In the apps, use the server's Tailscale address, e.g. `http://truenas:30080` (MagicDNS) or `http://100.x.y.z:30080`.
* Friends: share the TrueNAS machine with them from the Tailscale admin console.

Don't expose port 30080 directly to the internet without HTTPS in front of it.

## 5. Strava import (optional)

Strava only lets apps in that the owner registered, so you create your own (free) Strava API app once:

1. Go to **strava.com/settings/api** (logged in as you) and create an app:
   * **Application Name:** Sport · **Category:** Training · **Website:** `https://sport.maidev.dk` (your address)
   * **Authorization Callback Domain:** `sport.maidev.dk`: only the domain, no `https://`, no path.
   * Upload any icon (the pigeon from `web/icons/icon-512.png` works).
2. Copy **Client ID** and **Client Secret** into the YAML and save (the app restarts):
   ```yaml
         STRAVA_CLIENT_ID: "123456"
         STRAVA_CLIENT_SECRET: paste-secret-here
         PUBLIC_URL: https://sport.maidev.dk
   ```
3. In Sport: Settings → **Strava → Connect**.

`PUBLIC_URL` must be the address you open Sport with from outside, and its domain must match the callback
domain in step 1, or Strava refuses the login with *redirect_uri invalid*.

**Friends:** a new Strava API app accepts only **one** athlete, you. For friends to connect too, ask Strava to
raise the app's athlete limit (the form is linked on the strava.com/settings/api page). Until then a friend sees
*Limit of connected athletes exceeded* on Strava's page.

## Updating

Every push to the repository's default branch builds a new `ghcr.io/subpv/sport:latest` (the tests run first).
By hand: *Apps → sport → Update* (or edit the app and save, which pulls `latest` again).

### Automatic updates (nightly)

*System → Advanced Settings → Cron Jobs → Add*:

* Description: `Update Sport`
* Command (one line):
  ```bash
  docker pull -q ghcr.io/subpv/sport:latest >/dev/null && [ "$(docker image inspect -f '{{.Id}}' ghcr.io/subpv/sport:latest)" != "$(docker inspect -f '{{.Image}}' sport)" ] && midclt call -job app.redeploy sport
  ```
* Run As User: `root`
* Schedule: *Custom*, e.g. minute `30`, hour `4` (every night at 04:30)

It downloads the newest image and restarts the app **only if the image changed** (a few seconds of downtime;
a coach answer that is being written at that moment is lost). Your data stays in the dataset.
Press **Run Now** once after saving: if the app is already up to date it does nothing; if it updates, the app
restarts. If you see an error about `app.redeploy`, open *Apps → sport* and use *Update* by hand, and report it.

## Troubleshooting

| Problem | Fix |
|---|---|
| Coach says *"Claude is not logged in"* | Token missing or expired: run `claude setup-token` again and update `CLAUDE_CODE_OAUTH_TOKEN`. |
| Coach is slow | A plan takes about 30–90 s. Requests are queued one at a time. The coach uses Opus by default; set `CLAUDE_MODEL: sonnet` for speed. |
| Coach hits a limit | Coach calls share your Claude usage limits. The coach screen shows the 5-hour and weekly usage and when they reset. |
| Limits show nothing | The usage bars appear after the first coach call, or when the server can reach `api.anthropic.com` with `CLAUDE_CODE_OAUTH_TOKEN`. |
| Garmin: *Wrong email or password* although it is right | Too many attempts make Garmin block logins for a while: wait an hour. Log in once on connect.garmin.com to clear any prompts there. |
| Garmin: *Login expired* | Garmin revoked the saved token (password change, or about a year passed). Press *Connect again* in Settings. |
| Garmin imports nothing | Only activities newer than the "Import past" choice are imported. Press *Sync now* and check the error under the Garmin card. |
| Permission denied on `/data` | The dataset must be owned by `apps` (568), or change `user:` in the YAML to match the owner. |
| Want to try without Claude | Set `COACH_MODE: mock`. |
