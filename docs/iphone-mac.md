# Alico Haven on iPhone and Mac

Both use the installed web app (PWA): the same screens, rules and data as everywhere else, with nothing to build or sign.

## iPhone (Safari)

1. Open the site in **Safari** (Add to Home Screen only works from Safari on most iPhones).
2. Tap **Share** > **Add to Home Screen** > **Add**.
3. Open **Alico Haven** from the Home Screen. It runs full screen, without Safari's bars. Sign in.

**Updates:** when a new version is published, the app notices the next time it is opened or brought back to the front and shows "A new version of Alico Haven is ready. Reload". Apple doesn't let a website update itself silently in the background.

**Offline on iPhone:** the main screens open without internet once visited, and offline booking drafts, expenses and payments queue and sync like on other devices. Limits Apple sets: if the app isn't opened for a few weeks, iOS may clear its saved data (items waiting to sync included), so sync before leaving a phone unused; there is no background sync, so the queue sends when the app is open; notifications need iOS 16.4 or later and the person's permission.

**Native iPhone app:** not built. It would need an Apple Developer account (US$99 per year), a Mac to build on, and App Store review; updates would then come through the App Store, not from GitHub directly. Worth it only if a feature needs the native app.

## Mac

- **Chrome or Edge:** open the site > address bar install icon (or menu > Install Alico Haven). It opens in its own window, in the Dock.
- **Safari (macOS Sonoma or later):** File > **Add to Dock**.

Updates arrive with every web release (same "Reload" notice). Offline works as on Windows' browser version (browser storage, not the encrypted SQLite file).

**Native Mac app:** the Windows app's code (Tauri) can build a Mac app on GitHub's Mac machines. To open without macOS blocking it, it must be signed and notarised with an Apple Developer account (US$99 per year). Not built until you decide it's needed.
