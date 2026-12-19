# Test report: Alico Haven for Windows 1.0.0 and the V2 platforms

Date: 19 December 2026. Branch `test/windows-desktop`. Nothing here touched the live site or the live database.

## Where the Windows tests ran

On GitHub's Windows Server machines (`windows-latest`, WebView2 runtime), from the "Windows app" workflow, run 50452039431. Each run installs the real installer built in the same run. The end-to-end test starts the Alico Haven server from this branch on the same Windows machine with a throwaway Postgres database, points the installed app at it, and drives the app window. "Offline" in these tests means the server was stopped so the app could not reach it; Wi-Fi itself was not switched off. The window is driven through a test build that differs from the installer only by an open debugging port; the update checks (U3, U4) use the normal installed build.

## Install checks (installer, real build)

- [PASS] Install (silent, current user, no admin) exit 0, C:\Users\runneradmin\AppData\Local\Alico Haven\alico-haven.exe
- [PASS] Start menu shortcut C:\Users\runneradmin\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Alico Haven\Alico Haven.lnk
- [PASS] Version information Alico Haven 1.0.0
- [PASS] App starts and keeps running pid 2692
- [PASS] Main window titled Alico Haven title 'Alico Haven 1.0.0'
- [PASS] Offline database created C:\Users\runneradmin\AppData\Roaming\com.alicohaven.desktop\alico-haven-offline.sqlite
- [PASS] Database is SQLite 
- [PASS] Key kept in Windows Credential Manager 
- [PASS] Only one copy runs at a time 1 running
- [PASS] Closes cleanly 
- [PASS] No journal left after close 
- [PASS] Uninstall removes the program 
- [PASS] Uninstall keeps offline data 

Offline database tests (Rust, on Windows): 9 passed (encryption on disk, wrong key keeps the old file, no row swapping, backup check, reopen).

## End-to-end checks (numbers follow your test list)

| # | Check | Result |
|---|---|---|
| 0 | Test server and accounts ready: owner + staff Reena created, 7 rooms | PASS |
| 2 | Launch the installed app and sign in: signed in through the sign-in form, now at http://localhost:3000/owner | PASS |
| 3 | Create a booking online: booking AH1001 (confirmed) saved on the server, made from the app window | PASS |
| 4 | Lose the connection (server stopped): the app shows Offline and keeps the saved Expenses screen open | PASS |
| 5 | Add an expense while offline: saved in the encrypted local database: Gas cylinder (offline test), ₹850, status pending | PASS |
| 6 | Record a UPI payment while offline (pending sync): queued: ₹500 upi, verified=false, status pending | PASS |
| 7 | Close and reopen the app while offline: opened from the saved copy without the server; 2 items still waiting in the local database | PASS |
| 8 | Reconnect and sync on its own: both items left the queue after the server came back (no button pressed) | PASS |
| 9 | Synced records are correct on the server: expense ₹850; payment R00001 ₹500 upi status pending (not verified) | PASS |
| 10 | Same records seen from the cloud app on other devices: a second owner sign-in sees the expense; staff Reena sees the payment on the booking (staff only see their own expenses, by design); the desktop page shows the payment waiting for verification | PASS |
| 14a | Room taken by another staff member while this computer was offline: draft kept as "conflict" (This room is already booked for some of those nights); server still has 1 booking (Reena's), nothing overwritten | PASS |
| 14b | Same offline payment sent twice is saved once: resent with the same reference; still 1 payment on the server | PASS |
| 14c | Two staff collect the same balance at the same moment: owner 400, Reena 200: only one collection of ₹3500 accepted | PASS |
| 11 | 80 mm bill: print preview in the app and PDF: preview shown; 80 mm PDF 80 x 105 mm, 1 page(s); 58 mm PDF 58 x 91 mm, 1 page(s). Not sent to a physical printer. | PASS |
| 12 | A4 invoice, A4 and A5 bills as PDF: invoice A4 210 x 297 mm, 1 page(s); bill A4 210 x 297 mm, 1 page(s); bill A5 148 x 210 mm, 1 page(s). Not sent to a physical printer. | PASS |
| 13a | Local backup, check and restore on this computer: backup alico-haven-manual-20261219-061243.sqlite checked (1 item); restored after clearing; data before restore kept as alico-haven-before-restore-20261219-061243.sqlite | PASS |
| 13b | Cloud backup restored into an isolated test database: restored 2 bookings, 2 payments, 1 expenses into a separate database; the live test database was not touched | PASS |
| info | Version and offline database details: version 1.0.0, encrypted database 68 KB, key in Windows Credential Manager, history 8 entries | PASS |
| U1 | Offline items waiting before the update: 2 items waiting in the local database, app version 1.0.0 | PASS |
| U2 | Update interrupted halfway keeps data: installer stopped after 1.5 s; still 2 items waiting | PASS |
| U3 | Install 1.0.1 over 1.0.0: now version 1.0.1; 2 items still waiting, database file kept | PASS |
| U4 | Updated app syncs the items from before the update: the installed 1.0.1 app (normal build) sent the expense and the UPI payment (still waiting for verification); queue empty | PASS |

Web app unit tests (vitest): 41 passed, including the offline queue (payments, conflicts, retries, duplicate prevention). Type check clean.

## Not tested, and why

| Item | Why |
|---|---|
| Printing on a physical 80 mm / 58 mm / A4 printer | No printer on the test machine. Print preview and PDFs at every size were checked; the guide covers driver settings. Please print one 80 mm bill and one A4 invoice on your printers. |
| Wi-Fi switched off (as opposed to server unreachable) | CI machines can't drop their network. The app treats both the same way (browser offline flag, or the server not answering). |
| Invalid update signature | Signed updates need the signing key you create (docs/windows/6-updates-and-signing.md). Until then, Install update opens the release page. |
| Windows 10 / 11 desktop editions | Tested on GitHub's Windows Server image (same WebView2 runtime as Windows 10/11). Please try the installer on the owner's PC. |
| Insufficient disk space, device restart mid-write | Not simulated. SQLite writes are transactional (WAL, synchronous=full); a failed write is reported and the item stays queued. |

## Other platforms

| Platform | State |
|---|---|
| Android APK | Built on GitHub (Trusted Web Activity: the same web app full screen in Chrome). On an Android 14 emulator it installs, opens the live site in Chrome, and installs again over itself. Signed with a temporary test key until you add a permanent one, so each new test build needs an uninstall first. Not tested on a real phone. |
| Mobile PWA (Android, iPhone) | Existing web app, installable. Now checks for a new version whenever it is reopened. Not tested on a real iPhone here. |
| Mac | PWA recommended (free). A native Mac app from the same Tauri code needs an Apple Developer account (US$99/year) for signing and notarisation. |
| iPhone native app | Not built: needs an Apple Developer account and a Mac. The PWA covers it. |
| Web | Unchanged in production. This branch's web changes go live only when merged to main (your yes). |
