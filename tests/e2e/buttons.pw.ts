// The PT-1's other buttons, played by an agent: Memory records a tune and One Key replays it with new words (which
// echo the moves the words made before), Select steps through a key's likeliest words, Down / Up set the demo's
// tempo, and Reset clears the recorded tune as well as the words.
import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const modelReady = (page: Page) => page.waitForFunction(() => {
  const d = window.__pt1; return !!d?.step && d.step.seq === d.seq && (d.step.source === "model" || d.chain.length === 0);
}, null, { timeout: 30_000 });

async function start(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveText("model ready", { timeout: 90_000 });
  await button(page, "Clear").click();
}

test("Memory records a tune and One Key replays it with new words that echo the old moves", async ({ page }) => {
  await start(page);
  const tune = [1, 3, 2, 5, 4, 6, 5, 8];   // C E D G, then the same shape from F
  await button(page, "Memory").click();
  await expect(button(page, "Memory")).toHaveClass(/pressed/);
  await expect(page.getByTestId("notice")).toContainText("recording · 0 notes");
  for (const k of [...tune, 9]) { await modelReady(page); await button(page, `White key ${k}`).click(); }
  await button(page, "Delete").click();   // undoes the extra note in the tune too
  await expect(page.getByTestId("notice")).toContainText(`recording · ${tune.length} notes`);
  await button(page, "Memory").click();
  await expect(page.getByTestId("notice")).toContainText(`tune saved · ${tune.length} notes`);
  await page.waitForTimeout(1100);   // the button's own press flash is over
  await expect(button(page, "Memory")).not.toHaveClass(/pressed/);
  const recorded = await page.evaluate(() => window.__pt1!.chain.slice());

  // replay it twice over a fresh chain, tapping the two One Key buttons in turn
  await button(page, "Clear").click();
  const notes: { note: string; word: string; echo: number | null; ms: number }[] = [];
  for (let i = 0; i < 2 * tune.length; i++) {
    await modelReady(page);
    const ms = await page.evaluate(() => window.__pt1!.step!.ms);
    await button(page, i % 2 ? "One Key 2" : "One Key 1").click();
    await expect(page.getByTestId("notice")).toContainText(`note ${(i % tune.length) + 1} of ${tune.length}`);
    const d = await page.evaluate(() => window.__pt1!.lastDecision!);
    notes.push({ note: d.note, word: d.word, echo: d.echo?.match ?? null, ms });
  }
  const keyNotes = await page.evaluate((ks) => ks.map((k) => document.querySelector(`[aria-label="White key ${k}"]`) && k), tune);
  expect(keyNotes.every(Boolean)).toBe(true);
  // the replays play the recorded notes: both passes alike, and the same shape as the tune
  expect(notes.slice(0, tune.length).map((n) => n.note)).toEqual(notes.slice(tune.length).map((n) => n.note));
  const second = notes.slice(tune.length + 2);   // from the second pass's third note the whole tune repeats
  const echoes = second.filter((n) => n.echo !== null);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const ms = notes.slice(1).map((n) => n.ms).sort((a, b) => a - b);
  console.log(`recorded: ${recorded.join(" → ")}`);
  console.log(`replayed: ${notes.map((n) => n.echo !== null ? `${n.word}[${n.echo.toFixed(2)}]` : n.word).join(" → ")}`);
  console.log(`second pass, notes 3-${tune.length}: ${echoes.length} of ${second.length} echo, mean match ` +
              `${echoes.length ? mean(echoes.map((n) => n.echo!)).toFixed(2) : "-"} | model answer median ${ms[ms.length >> 1].toFixed(0)} ms`);
  expect(echoes.length).toBeGreaterThanOrEqual(Math.ceil(second.length * 0.75));
  expect(mean(echoes.map((n) => n.echo!))).toBeGreaterThan(0.6);
  await expect(page.getByText("from your tune").first()).toBeVisible();
  await page.getByRole("button", { name: "how it works" }).click();
  await expect(page.getByTestId("from-tune")).toBeVisible();

  // Clear keeps the tune; Reset clears it
  await button(page, "Clear").click();
  await button(page, "One Key 1").click();
  await expect(page.getByTestId("notice")).toContainText(`note 1 of ${tune.length}`);
  await button(page, "Reset").click();
  await button(page, "One Key 1").click();
  await expect(page.getByTestId("notice")).toContainText("no tune yet");
});

test("Select steps through the key's likeliest words, and the next note builds on the one chosen", async ({ page }) => {
  await start(page);
  for (const k of [1, 3, 2]) { await modelReady(page); await button(page, `White key ${k}`).click(); }
  await modelReady(page);
  const first = await page.getByTestId("word").textContent();
  const alts = await page.evaluate(() => window.__pt1!.lastDecision!.alternatives!.map((a) => a.word));
  expect(alts.length).toBeGreaterThanOrEqual(2);
  const seen = [first];
  for (let i = 0; i < alts.length; i++) {
    await button(page, "Select").click();
    seen.push(await page.getByTestId("word").textContent());
  }
  console.log(`Select: ${seen.join(" → ")}`);
  await expect(page.getByTestId("choices")).toBeVisible();
  expect(new Set(seen.slice(0, alts.length)).size).toBe(alts.length);   // a different word each press
  expect(seen.at(-1)).toBe(first);                                       // and round to the start again
  await button(page, "Select").click();
  const chosen = await page.getByTestId("word").textContent();
  // its rank among the key's words (counting on from the word that played, which was drawn by chance, not always 1st)
  await expect(page.getByText(/\d(st|nd|rd|th) choice · <?\d+%/)).toBeVisible();
  await modelReady(page);
  await button(page, "White key 5").click();
  const chain = await page.evaluate(() => window.__pt1!.chain.slice());
  expect(chain.at(-2)).toBe(chosen);
  await expect(page.getByTestId("choices")).toHaveCount(0);   // the list is for the note Select was pressed on
});

test("Down / Up set the demo's tempo", async ({ page }) => {
  await start(page);
  for (let i = 0; i < 3; i++) await button(page, "Up").click();
  await expect(page.getByTestId("notice")).toContainText("tempo 130");
  await button(page, "Demo").click();
  const times: number[] = [];
  for (let n = 1; n <= 9; n++) {
    await page.waitForFunction((len) => window.__pt1!.chain.length >= len, n, { timeout: 10_000, polling: 10 });
    times.push(Date.now());
  }
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  const median = gaps[gaps.length >> 1], beat = 60000 / 130;
  console.log(`demo at 130: median gap ${median} ms (beat ${beat.toFixed(0)} ms), gaps ${gaps.join(", ")}`);
  expect(Math.abs(median - beat) / beat).toBeLessThan(0.15);
  for (let i = 0; i < 20; i++) await button(page, "Down").click();
  await expect(page.getByTestId("notice")).toContainText("tempo 60");
});
