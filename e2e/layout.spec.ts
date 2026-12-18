import { test, expect } from "@playwright/test";
import { signIn, settled, PAGES } from "./helpers";

// Every page at every common width: nothing may scroll sideways, and a screenshot of each is kept
// in the report so layout changes can be compared release to release.
const WIDTHS = [360, 390, 430, 768, 1024, 1280, 1440, 1920];

for (const width of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: width < 768 ? 800 : 900 } });
    for (const p of PAGES) {
      test(`${p.name} fits ${width}px without sideways scrolling`, async ({ page }, info) => {
        await signIn(page, "Owner");
        await page.goto(p.path);
        await settled(page);
        const overflow = await page.evaluate(() => {
          const doc = document.documentElement;
          const wide = [...document.querySelectorAll<HTMLElement>("body *")]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.right <= window.innerWidth + 1) return false;
              // Inside something that scrolls on purpose (a wide table or calendar) is fine.
              for (let a = el.parentElement; a; a = a.parentElement) {
                const o = getComputedStyle(a).overflowX;
                if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return false;
              }
              return true;
            })
            .slice(0, 5)
            .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")} right=${Math.round(el.getBoundingClientRect().right)}`);
          return { scroll: doc.scrollWidth, inner: window.innerWidth, wide };
        });
        await info.attach(`${p.name}-${width}.png`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
        expect(overflow.wide, `elements past the right edge at ${width}px`).toEqual([]);
        expect(overflow.scroll).toBeLessThanOrEqual(overflow.inner + 1);
      });
    }
  });
}
