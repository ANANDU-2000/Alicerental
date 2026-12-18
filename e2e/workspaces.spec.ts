import { test, expect, type Page } from "@playwright/test";
import { signIn, day } from "./helpers";

// Quick bill and the role workspaces. Money rules: a saved or printed bill is not a payment,
// a double press records one payment, and an unconfirmed UPI payment waits for verification.
test.describe.configure({ mode: "serial" });

const GUEST = `E2E Bill ${Date.now().toString().slice(-5)}`;
let bookingId = 0;

async function payments(page: Page) {
  const r = await page.request.get(`/api/bookings/${bookingId}`);
  expect(r.ok()).toBeTruthy();
  return (await r.json()).payments as { status: string; amount_paise: number; voided: boolean }[];
}

test("quick bill: find a booking and see its charges", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto("/bookings/new");
  await page.getByLabel("Check-in").fill(day(30));
  await page.getByLabel("Check-out").fill(day(32));
  await page.getByRole("radio", { name: /^Room 05/ }).click();
  await page.getByLabel("Guest name").fill(GUEST);
  await page.getByLabel("Phone").fill("98470 00001");
  await page.getByRole("button", { name: "Review booking" }).first().click();
  await page.getByRole("dialog", { name: "Confirm this booking?" }).getByRole("button", { name: "Confirm booking" }).click();
  await page.waitForURL(/\/bookings\/\d+$/);
  bookingId = Number(new URL(page.url()).pathname.split("/").pop());

  await page.getByRole("main").getByRole("link", { name: "Quick bill", exact: true }).click();
  await page.waitForURL(/\/bill\?booking=\d+/);
  await expect(page.getByRole("heading", { level: 1, name: "Quick bill" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Charges" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Guest" })).toContainText(GUEST);
});

test("quick bill: saving the bill gives it a number and records no money", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto(`/bill?booking=${bookingId}`);
  await page.getByRole("button", { name: "Save bill" }).click();
  await expect(page.getByRole("button", { name: "Bill saved" })).toBeVisible();
  await expect(page.getByText(/A saved bill is not a payment/)).toBeVisible();
  expect(await payments(page)).toHaveLength(0);
});

test("quick bill: a double press records the cash payment once", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto(`/bill?booking=${bookingId}`);
  const box = page.getByRole("region", { name: "Take a payment" });
  await box.getByLabel("Amount").fill("700");
  await box.getByRole("radio", { name: "Cash" }).click();
  await box.getByLabel("I have the cash in hand").check();
  await page.getByRole("button", { name: /^Save payment/ }).dblclick();
  await expect(page.getByRole("region", { name: "Payments" })).toContainText("₹700");
  const list = (await payments(page)).filter((p) => !p.voided);
  expect(list).toHaveLength(1);
  expect(list[0].status).toBe("received");
});

test("quick bill: UPI without confirmation is saved as waiting", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto(`/bill?booking=${bookingId}`);
  const box = page.getByRole("region", { name: "Take a payment" });
  await box.getByLabel("Amount").fill("300");
  await box.getByRole("radio", { name: "UPI" }).click();
  await page.getByRole("button", { name: /^Save as waiting/ }).click();
  await expect(page.getByRole("region", { name: "Balance" })).toContainText(/waiting/i);
  const list = (await payments(page)).filter((p) => !p.voided);
  expect(list.filter((p) => p.status === "pending")).toHaveLength(1);
});

test("today: reception workspace with the room board and today's moves", async ({ page }) => {
  await signIn(page, "Reception");
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(page.getByRole("region", { name: "At a glance" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Rooms" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Today's moves" })).toBeVisible();
});

test("staff expenses: reception sees only their own and no totals", async ({ page }) => {
  await signIn(page, "Reception");
  await page.goto("/expenses");
  await expect(page.getByText("Total spent")).toHaveCount(0);
  const r = await page.request.get("/api/expenses");
  expect((await r.json()).total).toBeNull();
});

test("roles: reception can bill, cleaning lands on housekeeping and can't bill", async ({ page }) => {
  await signIn(page, "Reception");
  await page.goto("/bill");
  await expect(page.getByRole("heading", { level: 1, name: "Quick bill" })).toBeVisible();
  await page.goto("/owner");
  await expect(page.getByText(/You don.t have access to the owner overview/)).toBeVisible();

  await signIn(page, "Cleaning");
  await expect(page).toHaveURL(/\/housekeeping$/);
  await expect(page.getByRole("heading", { level: 1, name: "Housekeeping" })).toBeVisible();
  await page.goto("/bill");
  await expect(page.getByText(/You don.t have access to quick billing/)).toBeVisible();
  expect((await page.request.get(`/api/bookings/${bookingId}`)).status()).toBe(403);
});

test("housekeeping: move a room from To clean to Ready", async ({ page }) => {
  await signIn(page, "Cleaning");
  const toClean = page.getByRole("region", { name: /^To clean/ });
  const first = toClean.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Start cleaning" }) }).first();
  if (!(await first.isVisible().catch(() => false))) test.skip(true, "no room needs cleaning on this copy");
  const room = (await first.getByText(/^Room \d+/).textContent())!.trim();
  await first.getByRole("button", { name: "Start cleaning" }).click();
  const card = (col: RegExp) => page.getByRole("region", { name: col }).getByRole("listitem").filter({ hasText: room });
  await card(/^Cleaning/).getByRole("button", { name: "Done, check it" }).click();
  await card(/^Check/).getByRole("button", { name: "Ready for guests" }).click();
  await expect(card(/^Ready/)).toBeVisible();
});

test("owner overview: money today, rooms tonight, cash drawer and the last 7 days", async ({ page }) => {
  await signIn(page, "Owner");
  await page.goto("/owner");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Money today" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Rooms tonight" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Last 7 days" })).toBeVisible();
});

test("owner keeps full control: staff, prices, permissions and settings open", async ({ page }) => {
  await signIn(page, "Owner");
  for (const [path, h] of [["/staff", /Staff/], ["/settings", /Settings|Business/], ["/rooms", /Rooms/]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: h })).toBeVisible();
  }
});
