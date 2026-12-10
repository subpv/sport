# Android app

## Install

1. On GitHub, open *Actions → Apps*, choose the latest successful run, and download the **android** artifact
   (or take `Sport-android.apk` from a release).
2. Copy the APK to your phone and open it. Allow "install unknown apps" for your file manager or browser when asked.
3. Open **Sport** and enter your server address (e.g. `http://truenas:30080` over Tailscale).
4. On the first recording, allow location **"Allow all the time"** and notifications. This keeps GPS running when the screen is off;
   a notification shows while you record.

Some phones (Samsung, Xiaomi, OnePlus…) kill background apps aggressively. If tracking stops with the screen off, set
*Settings → Apps → Sport → Battery* to **Unrestricted**.

## Keep updates installable (one-time setup)

Android only installs an update over an existing app if both are signed with the same key. Without a key,
CI signs each build with a throwaway debug key, so you have to uninstall first (which also deletes recordings not yet uploaded).
Create one key and store it as GitHub secrets:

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

Keep `sport.jks` somewhere safe and out of the repository.

## Build locally (optional)

Needs Node 24, JDK 21 and the Android SDK.

```bash
npm install && cd apps/android && npm install && npm run build:debug
```
