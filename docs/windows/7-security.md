# Security of the Windows app

| Area | How it is handled |
| --- | --- |
| Secrets in the app | None. The installer contains no database address, password, API key or admin password. All data goes through the same server and permission checks as the browser. |
| Sign-in | Same accounts and passwords as the web app. The session is a secure, http-only cookie kept in the WebView2 profile inside your Windows account folder. Signing out ends the session on the server. Changing your password signs out your other devices. |
| What the page can do on the PC | Only the cloud server's pages get the app's bridge, and only these actions: read/write the offline database, add to its activity list, show a notification, make/list/check/restore its own backups, open the backups folder, print, check/install updates. No file system, no shell, no other programs. |
| Offline database | SQLite in your Windows profile, every value encrypted with AES-256-GCM. The key is random per Windows account and stored in Windows Credential Manager. Copying the file to another computer or account does not reveal guest details. Each value is tied to its row, so values can't be swapped between rows. |
| Local backups | Encrypted copies of the offline database (same key). Only the app's own backup files can be restored; anything else is refused. A restore saves the current data first. |
| Cloud backups | Contain guest names and phones but no passwords. Keep them private. |
| Links | Links to other sites (WhatsApp, maps, UPI) open in the normal browser, never inside the app window. |
| Server address | The app talks to the configured server only (https; plain http is allowed only for a server on the same computer, for testing). Changing the server clears the saved screens. |
| Developer tools | Not included in the installed app. |
| Updates | Signed updates once the signing key is set (see `6-updates-and-signing.md`): the app refuses an update whose signature does not match. Until then, updates are downloaded from the project's GitHub release page over https. |
| Installer | Installs for the current Windows user (no administrator rights). Not yet code-signed, so SmartScreen shows a warning. |

Not covered by the app: Windows account security (use a Windows password or PIN on shared computers), disk encryption (turn on BitLocker or Device encryption if available), and antivirus.
