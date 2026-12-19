# How syncing works

## When it happens

- As soon as the server can be reached again (the app checks every 15 seconds while offline).
- Every 2 minutes while anything is waiting.
- When you press **Sync now** in the sync box (click **Offline** or **N drafts** at the bottom of the menu).
- Open screens refresh every minute while the window is in front, so changes made by other staff on other devices appear without reloading.

## What the server checks

Every item carries its own reference number made on this computer. If the same item is sent twice (for example the connection drops halfway), the server recognises the reference and keeps one copy. Nothing is ever saved twice.

| Item | The server checks | If it can't be saved |
| --- | --- | --- |
| Booking draft | The room is free for those nights, prices, permissions | Stays on this computer as **Room taken**. Open it with **Fix and book**, pick another room or dates. |
| Expense | Permissions, amount, date | Shown as **Not saved** with the reason. **Try again** or **Discard**. |
| Payment | The booking still owes that much | If the bill changed meanwhile, shown as **Check amount**. Record the right amount online, then discard the draft. |

Nothing on the server is overwritten by an offline item. Edits to existing bookings are not made offline, because two staff could otherwise change the same booking at once; the server also refuses an online edit made on an out-of-date copy (each booking has a version number).

## Seeing what happened

Admin & settings > **This computer** > **Activity on this computer** lists what this computer queued, sent, could not send, or discarded. The guest house's full history is still in **History**.

## Limits to know

- A booking made offline is only a draft until it syncs. Tell the guest it is confirmed only after you see "Booking AH… is confirmed".
- Offline data is as fresh as the last time the computer was online.
- Each computer keeps its own queue. Two computers offline at the same time don't see each other's drafts until both sync.
- If a computer stays offline for days, sync it before relying on the room list.
