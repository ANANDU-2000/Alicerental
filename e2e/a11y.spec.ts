import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signIn, settled, PAGES } from "./helpers";

// Automated WCAG 2.1 A/AA checks with axe-core. Serious and critical problems fail the run;
// moderate and minor ones are attached to the report for review.
test.describe("accessibility", () => {
  test.beforeEach(async ({ page }) => signIn(page, "Owner"));

  for (const p of [{ path: "/login", name: "login" }, ...PAGES]) {
    test(`${p.name} has no serious accessibility problems`, async ({ page }, info) => {
      if (p.path === "/login") await page.context().clearCookies();
      await page.goto(p.path);
      await settled(page);
      const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      const bad = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      await info.attach("axe-violations.json", { body: JSON.stringify(result.violations, null, 2), contentType: "application/json" });
      expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
});
