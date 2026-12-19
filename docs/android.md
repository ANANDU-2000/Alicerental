# Alico Haven on Android

## Two ways, same app

| | Install from Chrome (PWA) | Alico Haven APK |
| --- | --- | --- |
| How | Open the site in Chrome > menu > **Install app** | Install the APK file (or later from Play Store) |
| What it is | The web app, installed | The same web app, opened full screen in Chrome (Trusted Web Activity) |
| Offline | Saved screens; offline booking drafts, expenses and payments queue in the phone's browser storage and sync like the Windows app | Same (it is the same Chrome storage) |
| Updates | Automatic with every web release | Screens and rules update automatically with every web release. Only the APK shell needs a new file, rarely |

Both share every rule with the website and the Windows app: availability is checked on the server, offline UPI payments arrive as waiting for verification, and the same item is never saved twice.

## Installing the APK (private distribution)

1. Download **Alico-Haven.apk** from the build (GitHub Actions artifact "alico-haven-android", or the release once published).
2. Open it on the phone. Android asks to allow installing from this source (Chrome or Files): allow it once.
3. Open **Alico Haven** and sign in.

Chrome must be installed (it is on almost every Android phone). Without it the app opens in the system WebView.

## Updates

- **Private APK:** Android never updates an APK silently. Staff install the new file over the old one when told; their data is kept, because it lives in Chrome's storage for the site, not in the APK. The new APK must be signed with the **same key**, or Android refuses it ("App not installed") and the old one must be uninstalled first.
- **Play Store:** updates install by themselves. Needs a Google Play developer account (US$25 once), the permanent key, and the store listing, privacy policy and review.

## Permanent signing key (one-time, developer)

Test builds are signed with a temporary key, so each new test build needs an uninstall first. To make updates install over each other:

1. `keytool -genkeypair -keystore alico-haven-android.keystore -alias alicohaven -keyalg RSA -keysize 2048 -validity 10000` (choose a password; keep the file and password safe: if lost, the app can't be updated, only reinstalled).
2. GitHub > Settings > Secrets and variables > Actions: secret `ANDROID_KEYSTORE_BASE64` (the file, base64-encoded) and `ANDROID_KEYSTORE_PASSWORD`.
3. The "Android app" workflow prints the certificate SHA-256. Put it in the Vercel environment variable `ANDROID_CERT_SHA256` and redeploy. The site then serves `/.well-known/assetlinks.json`, and the app opens full screen without the address bar.

## Tested

On an Android 14 emulator in GitHub Actions: the APK installs (version 1.0.0), opens the live site in Chrome, and installs again over itself (same key). Not yet tried on a real phone, and sign-in and offline use were not driven on the emulator; those are the same web app flows tested in the browser and Windows tests.
