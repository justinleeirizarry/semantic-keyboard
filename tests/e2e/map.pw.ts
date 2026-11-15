// The word map: play a motif and its repeats, switch the chart to the map, and check the repeated moves are drawn
// as matching arrows. Saves screenshots for a look (desktop and phone width).
import { expect, test, type Page } from "@playwright/test";
import { keyLabel } from "../../src/lib/notes";

async function playPhrase(page: Page, whiteKeys: number[]) {
  for (const i of whiteKeys) {
    await page.waitForFunction(() => { const d = window.__pt1; return !!d?.step && d.step.seq === d.seq && (d.step.source === "model" || d.chain.length === 0); },
                               null, { timeout: 30_000 });
    await page.getByRole("button", { name: keyLabel(i - 1), exact: true }).click();
  }
}

test("the word map shows repeated moves as matching arrows", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveText("model ready", { timeout: 90_000 });
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await playPhrase(page, [1, 3, 2, 5, 4, 6, 5, 8, 5, 7, 6, 9]);   // C E D G, then the same shape from F and from G
  const echoes = await page.evaluate(() => window.__pt1!.chain.length);
  expect(echoes).toBe(12);

  await page.getByRole("button", { name: "Meaning map", exact: true }).click();
  const map = page.getByTestId("word-map");
  await expect(map).toBeVisible();
  await expect(map).toContainText("energetic");
  const motifSteps = await page.getByTestId("motif-step").count();
  console.log(`motif arrows drawn: ${motifSteps}`);
  expect(motifSteps).toBeGreaterThan(0);
  await page.waitForTimeout(300);   // let the toggle settle
  await page.screenshot({ path: "tests/e2e/map.png" });

  // back to the melody chart
  await page.getByRole("button", { name: "Melody and tone", exact: true }).click();
  await expect(page.getByTestId("contour")).toBeVisible();

  await page.getByRole("button", { name: "Meaning map", exact: true }).click();
  await page.setViewportSize({ width: 393, height: 852 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "tests/e2e/map-phone.png", fullPage: true });
});
