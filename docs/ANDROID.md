# Android app

## Install

1. Install **Sport** from the [BrochStore](https://store.maidev.dk). Allow "install unknown apps" for the BrochStore when asked.
2. Open **Sport** and enter your server address (e.g. `http://truenas:30080` over Tailscale).
3. On the first recording, allow location **"Allow all the time"** and notifications. This keeps GPS running when the screen is off;
   a notification shows while you record.

Some phones (Samsung, Xiaomi, OnePlus…) kill background apps aggressively. If tracking stops with the screen off, set
*Settings → Apps → Sport → Battery* to **Unrestricted**.

## Updates

New APKs come through the BrochStore, which installs them by itself. Each release tag builds one
(see *Releases* in the [README](../README.md#releases)): `.gitea/workflows/store-release.yml` signs it and puts it on the
Gitea release, and the BrochStore picks it up from there. The app itself no longer looks for new APKs.

### Interface updates without a new APK

Most changes are to the interface (pages, buttons, texts), not to the native parts (GPS in the background,
widgets, sharing). For those the app doesn't need a new APK: once the server is updated, the app downloads just
the changed files from it (checked by SHA-256) and shows **New version ready**. *Reload* switches right away;
otherwise the next start does. The first start of a new interface is a trial: if it doesn't come up, the app goes
back to the last one that worked and skips that version. Settings shows both versions (*App 1.0.44 · Interface
1.0.47*). A new APK always starts from its own copy again, and when an interface needs native parts the installed
app lacks (`NATIVE_API` in `server/lib/webmanifest.js` and `LiveUpdatePlugin.java`), the app waits for the APK.

## Signing key

Android only installs an update over an existing app if both are signed with the same key. The release workflow
reads it from these Gitea secrets (set at user level, shared by all apps):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the keystore file as one line of base64 |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore's password (the key's password is the same) |
| `ANDROID_KEY_ALIAS` | the key's name (`apps`) |
| `RELEASE_TOKEN` | a Gitea token that may create releases and push to the package registry |

`app/build.gradle` signs with the key when `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD` and
`ANDROID_KEY_ALIAS` are set, and with the debug key otherwise. The version comes from `APP_VERSION_NAME` and
`APP_VERSION_CODE`, which the workflow takes from the tag. Never change the package name (`app.sport.training`):
Android would treat it as a different app.

## Build locally (optional)

Needs Node 24, JDK 21 and the Android SDK. Without the variables above the APK is signed with the debug key.

```bash
npm install && cd apps/android && npm install && npm run build:debug
```
