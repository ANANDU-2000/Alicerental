import { expect, type Page } from "@playwright/test";

export type Who = "Owner" | "Reception" | "Cleaning" | "Accounts";

/** Signs in with one of the demo copy's sign-in buttons. Refuses to run on anything but a test copy. */
export async function signIn(page: Page, who: Who) {
  await page.context().clearCookies();
  await page.goto("/login");
  const button = page.getByRole("button", { name: new RegExp(`Demo ${who}`) });
  await expect(button, "the demo sign-in buttons only exist on a test copy").toBeVisible();
  await button.click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await expect(page.getByText("TEST COPY for practice")).toBeVisible();
}

/** A date N days from today in IST, as YYYY-MM-DD. */
export function day(offset: number) {
  const now = new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000);
  return now.toISOString().slice(0, 10);
}

/** Pages a signed-in owner can open, for the layout and accessibility checks. */
export const PAGES = [
  { path: "/", name: "today" },
  { path: "/owner", name: "owner" },
  { path: "/bill", name: "quick-bill" },
  { path: "/housekeeping", name: "housekeeping" },
  { path: "/rooms", name: "rooms" },
  { path: "/bookings", name: "bookings" },
  { path: "/bookings/new", name: "new-booking" },
  { path: "/payments", name: "payments" },
  { path: "/expenses", name: "expenses" },
  { path: "/reports", name: "reports" },
  { path: "/history", name: "history" },
  { path: "/staff", name: "staff" },
  { path: "/settings", name: "settings" },
];

/** Waits until skeleton placeholders are gone, so checks see real content. */
export async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 15_000 });
}
