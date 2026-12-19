# Backups and restoring

There are two kinds of backup.

## 1. Cloud backup (the guest house's data)

Everything: bookings, payments, bills, expenses, closings, activity and uploaded files (no passwords).

- **Make one**: Admin & settings > Backups > **Download backup** (owner only). In the Windows app the file is saved in Downloads **and** copied to `Documents\Alico Haven\Backups`, and "This computer" shows the time of the last one.
- Do it weekly and keep a copy somewhere safe (a USB drive or your own cloud storage). The file has guest names and phone numbers, so keep it private.
- The database host (Neon) also keeps its own restore history.

**Restoring a cloud backup** never happens from inside the app and never overwrites the live database. It is restored into a **new, empty** database with the restore command in the main README ("Backup and restore"), checked there, and only then pointed at by the app. Ask your developer to do this.

## 2. This computer's offline data

The encrypted offline database: items waiting to sync, saved screens and this computer's activity list.

- **Automatic**: once a day when the app starts. The last 60 automatic backups are kept.
- **By hand**: Admin & settings > This computer > **Back up now**.
- **Before risky steps**: the app makes one before every restore and every update.
- Folder: `Documents\Alico Haven\Backups` (**Open backups folder** button).
- These backups can only be opened on the same computer and Windows account (they are encrypted with that account's key).

**Restore** (owner): This computer > **Restore…** > pick a backup. The app first **checks** it (healthy file, made by this app, readable on this computer) and shows how many items it holds. Only then can you press Restore, and you confirm once more. The current data is saved as a `before-restore` backup first, so a restore can always be undone. Nothing on the server changes.

If a backup fails, Windows shows a notification "Alico Haven: backup failed" with the reason (for example, the disk is full).
