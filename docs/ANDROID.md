# Android app

## Install

1. Get the APK: open `http://<your-server>:30080/app/sport.apk` in the phone's browser (once the signing key below
   is set up), or on GitHub open *Actions → Server image*, the latest successful run, and download the **android** artifact.
2. Copy the APK to your phone and open it. Allow "install unknown apps" for your file manager or browser when asked.
3. Open **Sport** and enter your server address (e.g. `http://truenas:30080` over Tailscale).
4. On the first recording, allow location **"Allow all the time"** and notifications. This keeps GPS running when the screen is off;
   a notification shows while you record.

Some phones (Samsung, Xiaomi, OnePlus…) kill background apps aggressively. If tracking stops with the screen off, set
*Settings → Apps → Sport → Battery* to **Unrestricted**.

## Updates: one tap

Every build puts the newest signed APK inside the server image. When TrueNAS has updated the server (by hand or
with the nightly cron job in [TRUENAS.md](TRUENAS.md)), the app shows **New version → Update** at the bottom. Tap it:
the app downloads the APK from your server and opens Android's installer. The very first time, Android asks to
allow Sport to install apps; allow it and tap Update again. *Settings → Check for updates* checks by hand.

This needs the signing key below: without it, CI uses a throwaway key and doesn't put the APK on the server.

## Signing key (one-time setup)

Android only installs an update over an existing app if both are signed with the same key. Without a key,
CI signs each build with a throwaway debug key, so you have to uninstall first (which also deletes recordings not yet uploaded).
Create one key and store it as GitHub secrets. You can reuse the key you made for another app (e.g. Juice):
put the same four secrets in this repository. On Fedora, `keytool` comes with `sudo dnf install java-21-openjdk-headless`.

```bash
keytool -genkeypair -v -keystore sport.jks -alias sport -keyalg RSA -keysize 2048 -validity 10000
```

```bash
base64 -w0 sport.jks
```

In the GitHub repo: *Settings → Secrets and variables → Actions*, add:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the base64 output |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `sport` |
| `ANDROID_KEY_PASSWORD` | the key password |

Keep `sport.jks` somewhere safe and out of the repository. If you lose it, the next update needs a one-time uninstall.

After adding the secrets, the next push builds a signed APK. Install that one by hand once (uninstall the old
debug-signed app first, because its key is different); from then on, updates are one tap.

## Build locally (optional)

Needs Node 24, JDK 21 and the Android SDK.

```bash
npm install && cd apps/android && npm install && npm run build:debug
```
