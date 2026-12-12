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
4. Save. TrueNAS pulls `git.maidev.dk/marlo/sport:latest` and starts it.
   **The first start takes a few minutes:** the container downloads the Claude Code CLI (coach), Chromium and
   ffmpeg (flyover videos), about 650 MB, into the dataset (`tools/` folder). They are not in the image, because
   the registry behind Cloudflare refuses image layers over 100 MB. Every later start only checks for newer
   versions of them. Watch it under *Apps → sport → Logs* (lines starting with `[tools]`).
5. Open `http://<truenas-ip>:30080` and create your account. **The first account becomes the admin.**

> If the pull fails with "unauthorized", the repository (https://git.maidev.dk/marlo/sport) is private:
> in TrueNAS open *Apps → Configuration → Docker Registries → Add*, URI `https://git.maidev.dk`, your Gitea user
> name, and as password a Gitea token with *read:package* (Gitea → *Settings → Applications*).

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

Every release tag (`v1.2.3`, see *Releases* in the [README](../README.md#releases)) builds a new
`git.maidev.dk/marlo/sport:latest` in Gitea's registry (the tests run first).
The bottom of *Settings* shows the running version (`Sport 1.2.3 · abc1234`), so you can see if an update worked.

Update by hand (TrueNAS shell), the same way as Juice: Watchtower pulls the newest image and recreates the
container with it:

```bash
sudo docker run --rm -v /var/run/docker.sock:/var/run/docker.sock nickfedor/watchtower --run-once sport
```

`sport` is the `container_name` from the YAML. Your data stays in the dataset.

### Automatic updates (Watchtower in the YAML, hourly)

If Juice's YAML already has a `watchtower` service with `WATCHTOWER_LABEL_ENABLE: "true"`, it watches every
container on the TrueNAS with the label below, so Sport only needs the label (already in `deploy/truenas-compose.yaml`):

```yaml
    labels:
      - com.centurylinklabs.watchtower.enable=true
```

No Watchtower running yet? Add it as a second service in Sport's YAML, next to `sport`:

```yaml
  watchtower:
    image: nickfedor/watchtower:latest
    restart: unless-stopped
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    environment:
      WATCHTOWER_POLL_INTERVAL: "3600"
      WATCHTOWER_CLEANUP: "true"
      WATCHTOWER_LABEL_ENABLE: "true"
```

### Automatic updates (cron instead, nightly)

*System → Advanced Settings → Cron Jobs → Add*:

* Description: `Update Sport`
* Command: `docker run --rm -v /var/run/docker.sock:/var/run/docker.sock nickfedor/watchtower --run-once sport`
* Run As User: `root`
* Schedule: *Custom*, e.g. minute `30`, hour `4` (every night at 04:30)

If there is no new image it does nothing. If there is, the app restarts (a few seconds of downtime; a coach
answer that is being written at that moment is lost).

## Troubleshooting

| Problem | Fix |
|---|---|
| Coach says *"Claude is not logged in"* | Token missing or expired: run `claude setup-token` again and update `CLAUDE_CODE_OAUTH_TOKEN`. |
| Coach is slow | A plan takes about 30–90 s. Requests are queued one at a time. The coach uses Opus by default; set `CLAUDE_MODEL: sonnet` for speed. |
| Coach hits a limit | Coach calls share your Claude usage limits. The coach screen shows the 5-hour and weekly usage and when they reset. |
| 5h bar shows only "OK", no % | The setup token can't read Claude's usage page. Log in once inside the container: `sudo docker exec -it sport claude`, type `/login`, open the link, paste the code, then Ctrl+C. The login is kept in the data folder. |
| Limits show nothing | The usage bars appear after the first coach call, or when the server can reach `api.anthropic.com` with `CLAUDE_CODE_OAUTH_TOKEN`. |
| Garmin: *Wrong email or password* although it is right | Too many attempts make Garmin block logins for a while: wait an hour. Log in once on connect.garmin.com to clear any prompts there. |
| Garmin: *Login expired* | Garmin revoked the saved token (password change, or about a year passed). Press *Connect again* in Settings. |
| Garmin imports nothing | Only activities newer than the "Import past" choice are imported. Press *Sync now* and check the error under the Garmin card. |
| Permission denied on `/data` | The dataset must be owned by `apps` (568), or change `user:` in the YAML to match the owner. |
| Want to try without Claude | Set `COACH_MODE: mock`. |
| Coach says *"Claude CLI not found"* or no flyover videos | The download at the start failed (no internet?). The log (`[tools]` lines) says what; restart the app to try again. `FLYOVER: "off"` skips Chromium and ffmpeg. |
