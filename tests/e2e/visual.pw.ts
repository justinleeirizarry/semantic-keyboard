// Visual regression: the page before any key is pressed, and with the explainer open, at phone to desktop sizes.
// Update the baselines on purpose only: pnpm exec playwright test visual --update-snapshots
import { expect, test, type Page } from "@playwright/test";

const SIZES = [
  { name: "phone-320", width: 320, height: 640, touch: true },
  { name: "phone-390", width: 390, height: 844, touch: true },
  { name: "tablet-768", width: 768, height: 1024, touch: true },
  { name: "laptop-1280", width: 1280, height: 720, touch: false },
  { name: "desktop-1440", width: 1440, height: 900, touch: false },
  { name: "desktop-1920", width: 1920, height: 1080, touch: false },
];

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveText("model ready", { timeout: 90_000 });
  await page.evaluate(() => document.fonts.ready);
}

for (const s of SIZES) {
  test.describe(s.name, () => {
    test.use({ viewport: { width: s.width, height: s.height }, hasTouch: s.touch, isMobile: s.touch });

    test("start", async ({ page }) => {
      await ready(page);
      await expect(page).toHaveScreenshot(`${s.name}-start.png`, { animations: "disabled", caret: "hide" });
    });

    test("how it works open", async ({ page }) => {
      await ready(page);
      await page.getByRole("button", { name: "how it works" }).click();
      await expect(page).toHaveScreenshot(`${s.name}-how.png`, { animations: "disabled", caret: "hide" });
    });
  });
}
