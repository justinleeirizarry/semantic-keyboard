// An agent plays musical patterns and checks that the shape of the melody shapes the word path:
// repeated notes stay close, octave leaps go far, a rising scale lifts the words, and relational mode avoids the
// synonym zone that absolute mode (nearest neighbours) falls into.
import { expect, test, type Page } from "@playwright/test";

interface Played { word: string; sim: number; band?: string; pitch: number; brightness: number; source: string }

async function play(page: Page, keys: string[]): Promise<Played[]> {
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  const out: Played[] = [];
  for (const name of keys) {
    await page.waitForFunction(() => { const d = window.__pt1; return !!d?.step && d.step.seq === d.seq && (d.step.source === "model" || d.chain.length === 0); },
                               null, { timeout: 30_000 });
    const cands = await page.evaluate(() => window.__pt1!.step!.candidates);
    await page.getByRole("button", { name, exact: true }).click();
    const d = await page.evaluate(() => window.__pt1!.lastDecision!);
    const c = cands.find((x) => x.word === d.word)!;
    out.push({ word: d.word, sim: c.sim, band: c.band, pitch: c.pitch, brightness: c.brightness, source: d.source });
  }
  return out;
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const show = (ps: Played[]) => ps.map((p) => `${p.word}${p.source === "start" ? "" : `(${p.sim.toFixed(2)})`}`).join(" → ");

test("the melody's shape shapes the word path", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveText("model ready", { timeout: 90_000 });
  await expect(page.getByTestId("mapping")).toContainText("How far you move between keys picks the word");

  // the history tags each word with the step that chose it: C4 -> F4 is +5 semitones, a related idea
  await page.getByRole("button", { name: "White key 1", exact: true }).click();          // C4
  await page.waitForFunction(() => window.__pt1?.step?.seq === window.__pt1?.seq);
  await page.getByRole("button", { name: "White key 4", exact: true }).click();          // F4
  await page.getByRole("button", { name: "History", exact: true }).click();              // the history is a chart view
  await expect(page.getByTestId("step-tag").first()).toHaveText("5 keys right · medium move");

  const white = (i: number) => `White key ${i}`;
  const repeat = await play(page, Array(7).fill(white(1)));
  const leaps = await play(page, [1, 8, 1, 8, 1, 8, 1].map(white));                   // C4 <-> C5
  const scale = await play(page, [1, 2, 3, 4, 5, 6, 7, 8].map(white));                 // C4 up to C5
  const falling = await play(page, [8, 7, 6, 5, 4, 3, 2, 1].map(white));               // C5 down to C4

  const simRepeat = mean(repeat.slice(1).map((p) => p.sim)), simLeap = mean(leaps.slice(1).map((p) => p.sim));
  const lift = (ps: Played[]) => mean(ps.slice(1).map((p, i) => (p.pitch + p.brightness) - (ps[i].pitch + ps[i].brightness)));
  console.log(`repeated note : ${show(repeat)}  | mean similarity ${simRepeat.toFixed(2)}`);
  console.log(`octave leaps  : ${show(leaps)}  | mean similarity ${simLeap.toFixed(2)}`);
  console.log(`rising scale  : ${show(scale)}  | mean lift per step ${lift(scale).toFixed(2)}`);
  console.log(`falling scale : ${show(falling)}  | mean lift per step ${lift(falling).toFixed(2)}`);

  // the explainer describes the last step of the falling scale: D4 -> C4, a close step down
  await page.getByRole("button", { name: "how it works" }).click();
  await expect(page.getByTestId("story")).toContainText("You moved 2 keys to the left: a small move.");
  await expect(page.getByTestId("story")).toContainText("a little darker");
  await expect(page.getByTestId("rings")).toBeVisible();
  await page.screenshot({ path: "tests/e2e/relational-how.png" });
  await page.getByRole("button", { name: "how it works" }).click();

  // the same scale in absolute mode, for the synonym comparison
  await page.getByRole("button", { name: "Pitch", exact: true }).click();
  await expect(page.getByTestId("mapping")).toContainText("Each key has its own tone");
  const absScale = await play(page, [1, 2, 3, 4, 5, 6, 7, 8].map(white));
  const syn = (ps: Played[]) => ps.slice(1).filter((p) => p.sim > 0.55).length / (ps.length - 1);
  const rel = [...repeat, ...leaps, ...scale, ...falling].filter((p) => p.source !== "start");
  console.log(`absolute scale: ${show(absScale)}`);
  console.log(`synonym-zone picks (similarity > 0.55): relational ${(100 * rel.filter((p) => p.sim > 0.55).length / rel.length).toFixed(0)}%, absolute ${(100 * syn(absScale)).toFixed(0)}%`);

  expect(simRepeat).toBeGreaterThan(simLeap + 0.1);
  expect(lift(scale)).toBeGreaterThan(0);
  // a random start word can already be as dark/low as words get, so compare the two directions rather than
  // demanding an absolute fall
  expect(lift(falling)).toBeLessThan(lift(scale));
  expect(rel.every((p) => p.sim <= 0.55)).toBe(true);
});
