# Working without internet

When the internet drops (or the router has Wi-Fi but no internet), the app shows **Offline** at the bottom of the menu. You can keep working.

## What works offline

| You can | Notes |
| --- | --- |
| Open the app, even after closing it | Once it has been opened online and signed in on this computer. |
| See rooms, bookings, guests, payments, bills | As they were the last time this computer was online. A note says the data may be out of date. |
| Save a **booking draft** | It is **not a booking yet**. When the connection returns, the server checks the room is still free. If someone else took it, the draft stays on this computer marked **Room taken** for you to change. |
| Add an **expense** | Sent automatically when back online. Receipt photos can be added once online. |
| Record a **payment** | Marked **Waiting to sync**. It is not a receipt until it syncs. **UPI and bank payments always arrive on the server as waiting for verification**, even if you ticked that you saw the money, so someone checks them online. Cash is recorded as received because you confirmed it is in hand. |
| Print a bill that was already open | Use the print screen as usual. |

## What needs internet

- Check-in, check-out, cancellations and changes to existing bookings. These change shared records, so the server must confirm them at the moment you do them.
- Refunds.
- Verifying UPI payments, uploading photos, reports, staff and settings.

## Where offline work is kept

In an encrypted database on this computer (`%APPDATA%\com.alicohaven.desktop\alico-haven-offline.sqlite`). The key is kept in Windows Credential Manager for your Windows account, so the file can't be read if copied elsewhere. It is not browser storage, so clearing browser data does not remove it.

On sign-out, the saved screens (guest data) are cleared from this computer. Items waiting to sync stay until they are sent.
