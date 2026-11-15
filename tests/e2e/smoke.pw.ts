// Plays the real app in a browser: loads, waits for the model, presses low and high keys, and checks the decisions
// through the window.__pt1 debug hook. Prints load and think-ahead timings.
import { expect, test } from "@playwright/test";
import { keyLabel } from "../../src/lib/notes";

test("plays words with the model, low keys lower than high keys", async ({ page }) => {
  const t0 = Date.now();
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveText(/playing by similarity|model ready/, { timeout: 60_000 });
  const lexiconMs = Date.now() - t0;
  await expect(page.getByTestId("status")).toHaveText("model ready", { timeout: 90_000 });
  const modelMs = Date.now() - t0;
  // this test checks absolute mode (low keys, low words); relational mode has its own test
  await page.getByRole("button", { name: "Pitch", exact: true }).click();
  await expect(page.getByTestId("mapping")).toContainText("Each key has its own tone");

  const low = page.getByRole("button", { name: keyLabel(0), exact: true });
  const high = page.getByRole("button", { name: keyLabel(16), exact: true });
  const played: { key: string; word: string; pitch: number; source: string }[] = [];
  const thinkMs: number[] = [];

  for (let i = 0; i < 8; i++) {
    const key = i % 2 ? high : low;
    // wait until the model has thought ahead for the current chain, then play
    await page.waitForFunction(() => { const d = window.__pt1; return !!d?.step && d.step.seq === d.seq && (d.step.source === "model" || d.chain.length === 0); },
                               null, { timeout: 30_000 });
    const before = await page.evaluate(() => ({ step: window.__pt1!.step, decisions: window.__pt1!.decisions }));
    if (before.step?.source === "model") thinkMs.push(before.step.ms);
    await key.click();
    const d = await page.evaluate(() => window.__pt1!.lastDecision!);
    const cand = before.step?.candidates.find((c) => c.word === d.word);
    played.push({ key: i % 2 ? "high" : "low", word: d.word, pitch: cand?.pitch ?? NaN, source: d.source });
    await expect(page.getByTestId("word")).toHaveText(d.word);
  }

  const chain = await page.evaluate(() => window.__pt1!.chain);
  console.log(`words ready ${lexiconMs} ms, model ready ${modelMs} ms`);
  console.log(`think-ahead (model) per note: ${thinkMs.map((x) => Math.round(x)).join(", ")} ms`);
  console.log("played:", played.map((p) => `${p.key}:${p.word}(${p.pitch})[${p.source}]`).join("  "));
  await page.screenshot({ path: "tests/e2e/smoke.png", fullPage: false });

  expect(chain).toHaveLength(8);
  expect(new Set(chain).size).toBe(8);                                  // no repeats
  expect(played.slice(1).every((p) => p.source === "model")).toBe(true); // model drove every step after the first
  const avg = (k: string) => played.filter((p) => p.key === k && !isNaN(p.pitch)).reduce((s, p, _, a) => s + p.pitch / a.length, 0);
  expect(avg("low")).toBeLessThan(avg("high"));

  // the explainer shows the last press: its chain, the chosen word marked, and the model's view of each candidate
  await page.getByRole("button", { name: "how it works" }).click();
  const panel = page.getByTestId("how-it-works");
  await expect(page.getByTestId("played-pick")).toHaveText(chain.at(-1)!);        // the played word is marked in the picks
  await expect(page.getByTestId("story")).toContainText(`"${chain.at(-2)}"`);     // looked for words near the previous word
  await expect(panel).toContainText("Top picks");
  await expect(page.getByTestId("rings")).toBeVisible();
  await expect(page.getByTestId("contour")).toContainText(chain.at(-1)!);
  await page.screenshot({ path: "tests/e2e/how-it-works.png", fullPage: false });
});
