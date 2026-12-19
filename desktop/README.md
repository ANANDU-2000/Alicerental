# Alico Haven for Windows (desktop/)

A Tauri 2 app that opens the same Alico Haven web app from the server and adds an encrypted
offline database (SQLite), local backups, the Windows print dialog, notifications and updates.
There is one frontend: the Next.js app in `src/`. Guides for owners and staff are in `docs/windows/`.

## How it fits together

```
Windows app (Tauri, WebView2)                     Server (Vercel, Next.js + Postgres)
 ├ ui/index.html  start screen: checks the server,  ├ same pages and API as the browser and phone
 │                opens it, or the saved copy        └ all business rules, permissions, availability
 ├ src/store.rs   encrypted SQLite: cache, drafts,
 │                history, meta (key in Credential Manager)
 └ src/lib.rs     commands the server's pages may call (capabilities/server.json)

Web app (src/lib/client):
 ├ platform.ts  detects the Windows app, calls its commands
 ├ idb.ts       offline store: SQLite in the Windows app, IndexedDB in browsers
 └ drafts.ts    queue of offline bookings, expenses and payments; idempotent sync (clientRef)
```

## Build

Needs Node 22 and Rust (stable). On Windows nothing else; on Linux, the WebKitGTK dev packages
(only for compiling and tests; the Windows installer is built on Windows).

```bash
cd desktop
npm ci
npm test               # offline database tests
npx tauri build        # Windows: src-tauri/target/release/bundle/nsis/Alico Haven_<v>_x64-setup.exe
npx tauri dev          # runs against the server in %APPDATA%\com.alicohaven.desktop\config.json
```

CI (`.github/workflows/desktop.yml`) builds the installer and portable exe on `windows-latest`,
installs and launches it (`tests/smoke.ps1`), then runs the end-to-end test (`tests/e2e.mjs`)
against a server and Postgres started on the Windows machine. Artifacts: `alico-haven-windows`
(installer, portable exe, SHA256SUMS, screenshots) and `alico-haven-e2e-report`.

## Server address

Default: `https://alicerental.vercel.app`. To test against another copy, use **Server** on the
start screen, or write `{ "server": "https://…" }` to `%APPDATA%\com.alicohaven.desktop\config.json`.
Only https servers (or http on localhost) are accepted.

The Windows features need the web app from this branch or later on that server. An older server
still works in the window, with browser storage instead of SQLite.

## Version

Change `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`
together. Release tags: `desktop-v<version>`.

## Updates

See `docs/windows/6-updates-and-signing.md`. Signed in-app updates turn on when the signing key
secrets and the `TAURI_UPDATER_PUBKEY` variable exist; otherwise **Install update** opens the
GitHub release page.
