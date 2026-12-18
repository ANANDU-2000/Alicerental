import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

// Checks both what each role sees and what the server allows, so a hidden button is never the only guard.
test("reception: can open bookings, cannot reach staff, backups or prices through the API", async ({ page }) => {
  await signIn(page, "Reception");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Bookings" })).toBeVisible();
  expect((await page.request.get("/api/users")).status()).toBe(403);
  expect((await page.request.get("/api/backup")).status()).toBe(403);
  const put = await page.request.put("/api/settings", { data: { pricing: {} }, headers: { origin: new URL(page.url()).origin } });
  expect([400, 403]).toContain(put.status());
});

test("cleaning: sees rooms only and cannot create bookings through the API", async ({ page }) => {
  await signIn(page, "Cleaning");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Rooms" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /Payments/ })).toHaveCount(0);
  const res = await page.request.post("/api/bookings", { data: {}, headers: { origin: new URL(page.url()).origin } });
  expect(res.status()).toBe(403);
});

test("signed out: API refuses and pages send you to sign in", async ({ page }) => {
  await page.context().clearCookies();
  expect((await page.request.get("/api/bookings")).status()).toBe(401);
  await page.goto("/payments");
  await expect(page).toHaveURL(/\/login\?next=%2Fpayments/);
});

test("sign-in never redirects to another site", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/login?next=/%5Cexample.com");
  await page.getByRole("button", { name: /Demo Owner/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  expect(new URL(page.url()).host).toBe(new URL(page.context().pages()[0].url()).host);
  expect(page.url()).not.toContain("example.com");
});
