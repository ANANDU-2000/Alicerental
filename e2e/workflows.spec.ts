import { test, expect, type Page } from "@playwright/test";
import { signIn, day } from "./helpers";

// The main front-desk workflows, run in order on the demo copy as the owner.
test.describe.configure({ mode: "serial" });

const GUEST = `E2E Guest ${Date.now().toString().slice(-5)}`;
let bookingUrl = "";

async function createBooking(page: Page, name: string, from: number, nights: number, room: string) {
  await page.goto("/bookings/new");
  await page.getByLabel("Check-in").fill(day(from));
  await page.getByLabel("Check-out").fill(day(from + nights));
  await page.getByRole("radio", { name: new RegExp(`^Room ${room}`) }).click();
  await page.getByLabel("Guest name").fill(name);
  await page.getByLabel("Phone").fill("98470 00000");
  await page.getByRole("button", { name: "Review booking" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Confirm this booking?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm booking" }).click();
  await page.waitForURL(/\/bookings\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

test("owner signs in to the overview and can open Today", async ({ page }) => {
  await signIn(page, "Owner");
  await expect(page).toHaveURL(/\/owner$/);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(page.getByRole("region", { name: "At a glance" })).toBeVisible();
});

test("today: walk-in from a free room, then check in with an ID photo", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto("/");
  const free = page.getByRole("button", { name: /^Room \d+ Free Free/ }).first();
  if (!(await free.isVisible().catch(() => false))) test.skip(true, "no free, clean room on this copy today");
  await free.click();
  const room = page.getByRole("dialog", { name: /^Room / });
  await room.getByRole("button", { name: "New booking" }).click();
  const sheet = page.getByRole("dialog", { name: "New booking" });
  await expect(sheet.getByRole("radio", { name: /^Room /, checked: true })).toBeVisible();
  await sheet.getByLabel("Guest name").fill(`${GUEST} Walk-in`);
  await sheet.getByLabel("Phone").fill("98470 00002");
  await sheet.getByRole("button", { name: "Save booking" }).dblclick();
  const done = page.getByRole("dialog", { name: "Booking saved" });
  await expect(done).toBeVisible();
  await done.getByRole("button", { name: "Check in now" }).click();
  const ci = page.getByRole("dialog", { name: "Check in" });
  await expect(ci.getByRole("button", { name: /^Check in · Room/ })).toBeVisible();
  // Without an ID or a reason, check-in is refused with a plain message.
  await ci.getByRole("button", { name: /^Check in · Room/ }).click();
  await expect(ci.getByText(/Add a photo of the guest.s ID/)).toBeVisible();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await ci.locator('input[type="file"]').first().setInputFiles({ name: "id.png", mimeType: "image/png", buffer: png });
  await expect(ci.getByRole("img", { name: /Front of the guest.s ID/ })).toBeVisible();
  await ci.getByRole("radio", { name: "Later" }).click();
  await ci.getByRole("button", { name: /^Check in · Room/ }).click();
  await expect(ci).toBeHidden();
  await expect(page.getByText(new RegExp(`${GUEST} Walk-in checked in`))).toBeVisible();
});

test("booking: create an advance booking", async ({ page }) => {
  await signIn(page, "Owner");
  bookingUrl = await createBooking(page, GUEST, 40, 2, "07");
  await expect(page.getByText("Confirmed").first()).toBeVisible();
});

test("booking: edit the guest name", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto(bookingUrl);
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Guest name").fill(`${GUEST} Edited`);
  await page.getByRole("button", { name: "Save changes" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Save these changes?" });
  if (await dialog.isVisible().catch(() => false)) await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/\/bookings\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name: `${GUEST} Edited` })).toBeVisible();
});

test("payment: record cash once, even when Save is pressed twice", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto(bookingUrl);
  await page.getByRole("button", { name: "Record payment" }).click();
  const dialog = page.getByRole("dialog", { name: "Record payment" });
  await dialog.getByLabel("Amount").fill("1000");
  await dialog.getByRole("radio", { name: "Cash" }).click();
  await dialog.getByLabel("I have the cash in hand").check();
  const save = dialog.getByRole("button", { name: "Save payment" });
  await save.dblclick();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText("1 record")).toBeVisible();
  await expect(page.getByText("₹1,000").first()).toBeVisible();
});

test("payment: a UPI payment that isn't confirmed waits for verification", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto(bookingUrl);
  await page.getByRole("button", { name: "Record payment" }).click();
  const dialog = page.getByRole("dialog", { name: "Record payment" });
  await dialog.getByLabel("Amount").fill("500");
  await dialog.getByRole("radio", { name: "UPI" }).click();
  await dialog.getByRole("button", { name: "Save as waiting" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/waiting for verification/).first()).toBeVisible();
});

test("booking: cancel a booking with a reason", async ({ page }) => {
  await signIn(page, "Owner");
  await createBooking(page, `${GUEST} Cancel`, 50, 1, "06");
  await page.getByRole("button", { name: "Cancel" }).click();
  const dialog = page.getByRole("dialog", { name: /Cancel booking/ });
  await dialog.getByLabel("Reason").fill("Guest changed plans (test)");
  await dialog.getByRole("button", { name: "Cancel booking" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Cancelled").first()).toBeVisible();
});

test("check-out: from Today, with the balance still owed", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto("/");
  const link = page.getByRole("region", { name: "Leaving" }).getByRole("link", { name: "Check out" }).first();
  await expect(link).toBeVisible();
  await link.click();
  const dialog = page.getByRole("dialog", { name: /^Check out / });
  await expect(dialog).toBeVisible();
  const allow = dialog.getByLabel(/Check out anyway/);
  if (await allow.isVisible().catch(() => false)) await allow.check();
  await dialog.getByRole("button", { name: "Check out" }).click();
  await expect(page.getByRole("dialog", { name: /has checked out/ })).toBeVisible();
});

test("cleaning: start cleaning and mark a room ready", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto("/rooms");
  await page.getByRole("button", { name: /Needs cleaning/ }).first().click();
  await page.getByRole("button", { name: "Start cleaning" }).click();
  await expect(page.getByRole("button", { name: "Mark ready" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Mark ready" }).first().click();
  await expect(page.getByText(/Ready/).first()).toBeVisible();
});

test("expense: add, then edit", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto("/expenses");
  await page.getByRole("button", { name: "Add expense" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add expense" });
  await dialog.getByLabel("What for").fill("E2E light bulbs");
  await dialog.getByLabel("Amount").fill("240");
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("E2E light bulbs")).toBeVisible();
  await page.getByRole("button", { name: "Edit E2E light bulbs" }).click();
  dialog = page.getByRole("dialog", { name: "Edit expense" });
  await dialog.getByLabel("Amount").fill("260");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("₹260").first()).toBeVisible();
});

test("daily closing: opening cash, then close the day", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto("/reports");
  await page.getByRole("button", { name: /Set opening cash|Change opening/ }).click();
  let dialog = page.getByRole("dialog", { name: "Opening cash" });
  await dialog.getByLabel("Amount").fill("2000");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Close today" }).click();
  dialog = page.getByRole("dialog", { name: /^Close / });
  await dialog.getByRole("button", { name: "Close day" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Closed").first()).toBeVisible();
});
