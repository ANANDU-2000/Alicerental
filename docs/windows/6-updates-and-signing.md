# Updates and code signing

## Most updates need nothing on the computer

The Windows app opens the same Alico Haven app as the browser, from the server. When the web app is updated and deployed, the Windows app gets it on its next start (or when you press **Reload** on "A new version of Alico Haven is ready"). Business rules, screens, bills and fixes all arrive this way.

Only changes to the Windows shell itself (offline database, backups, printing bridge) need a new installer. Those are rare.

## Checking for a new Windows app version

Admin & settings > This computer shows the version. Press **Check for updates**.

- If a newer version is published, press **Install update**. The app backs up the offline data first.
- **Today (no updater signing key yet)**: Install update opens the download page; run the new installer. Installing over the old version keeps all offline data and backups.
- **After the signing key is added (below)**: the app downloads the update, checks its digital signature, installs it and restarts by itself. An update that fails its signature check is refused and nothing changes.

The offline database is never replaced by an update. If a future version changes its layout, the app upgrades it in place, and refuses to open data made by a newer version rather than damaging it.

### If an update fails

1. Close the app. Your offline data is untouched, and a `before-update` backup is in `Documents\Alico Haven\Backups`.
2. Download the installer again and run it. It installs over the old version.
3. If the app then can't open its data, use This computer > Restore… with the `before-update` backup.

## Turning on signed automatic updates (one-time, developer)

1. On your own computer, in the `desktop` folder: `npx tauri signer generate -w ~/.tauri/alico-haven-updater.key` and choose a password. Keep the key file and password safe and private: if lost, a new key means users reinstall once.
2. GitHub repository > Settings > Secrets and variables > Actions:
   - Secret `TAURI_SIGNING_PRIVATE_KEY`: the contents of the key file.
   - Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password.
   - Variable `TAURI_UPDATER_PUBKEY`: the contents of the `.pub` file (public, safe to share).
3. The "Windows app" workflow then builds with signed updates on. Publish a release with a tag like `desktop-v1.0.1` and attach the files from the build (`*setup.exe`, `*.sig`, `latest.json`).

## Code signing and the "Windows protected your PC" warning

Windows SmartScreen warns about installers that are not signed with a code-signing certificate from a trusted authority. Today's installer is **not** signed, so users must click **More info > Run anyway** once. The app is still the same and is safe to run; the warning is about the publisher being unverified.

To remove the warning for everyone you need a certificate:

| Option | Cost (approx.) | Notes |
| --- | --- | --- |
| Azure Trusted Signing | about US$10 per month | Cheapest. Needs an Azure account and identity check of the business. Works from GitHub Actions. |
| OV code-signing certificate (Sectigo, DigiCert, SSL.com…) | about US$200–400 per year | Comes on a hardware token or cloud HSM. SmartScreen warning fades as downloads build reputation. |
| EV code-signing certificate | about US$300–600 per year | Warning gone from the first download. Needs a registered company. |

For a single guest house with a few computers, running unsigned and clicking "Run anyway" once per computer is acceptable. For distribution to other properties, get a certificate. The update signing key above is separate and free; it proves updates come from you.
