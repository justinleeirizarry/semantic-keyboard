// An agent plays a motif and then the same motif in other keys, and measures whether the word path repeats the
// motif's shape: each echoing key should replay the earlier move (along brightness, warmth, energy, weight, mood)
// much more closely than a random word from the same candidates would. This is the measurable version of the idea
// that meaning, like a melody, is a shape of moves.
import { expect, test, type Page } from "@playwright/test";

interface Note { word: string; echo?: { from: [string, string]; match: number; length: number }; groupMean?: number; ms: number }

async function play(page: Page, whiteKeys: number[]): Promise<Note[]> {
  const out: Note[] = [];
  for (const i of whiteKeys) {
    await page.waitForFunction(() => { const d = window.__pt1; return !!d?.step && d.step.seq === d.seq && (d.step.source === "model" || d.chain.length === 0); },
                               null, { timeout: 30_000 });
    const step = await page.evaluate(() => window.__pt1!.step!);
    await page.getByRole("button", { name: `White key ${i}`, exact: true }).click();
    const d = await page.evaluate(() => window.__pt1!.lastDecision!);
    const group = d.echo ? step.candidates.filter((c) => c.group === d.echo!.group) : [];
    out.push({ word: d.word, echo: d.echo, ms: step.ms,
               groupMean: group.length ? group.reduce((a, c) => a + (c.match ?? 0), 0) / group.length : undefined });
  }
  return out;
}

test("a repeated motif repeats the shape of the word path", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveText("model ready", { timeout: 90_000 });

  // C E D G (up 4, down 2, up 5), then the same shape from F and from G (white keys keep those steps here)
  const phrase = [1, 3, 2, 5, 4, 6, 5, 8, 5, 7, 6, 9];
  const all: Note[] = [];
  for (let run = 0; run < 5; run++) {
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    const notes = await play(page, phrase);
    all.push(...notes);
    console.log(notes.map((n) => n.echo ? `${n.word}[echo ${n.echo.match.toFixed(2)}]` : n.word).join(" → "));
  }
  const echoes = all.filter((n) => n.echo);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const match = mean(echoes.map((n) => n.echo!.match)), base = mean(echoes.map((n) => n.groupMean!));
  const ms = all.slice(1).map((n) => n.ms);
  console.log(`echoes: ${echoes.length} of ${5 * 4} expected | move match ${match.toFixed(2)} ` +
              `(average of its shortlist ${base.toFixed(2)}; a random word at that distance ~0.0) | think-ahead median ${ms.sort((a, b) => a - b)[ms.length >> 1].toFixed(0)} ms`);

  // in each later statement the 3rd note continues a 2-step repeat and the 4th a 3-step one: 4 echoes per run
  expect(echoes.length).toBeGreaterThanOrEqual(5 * 4 * 0.75);
  // a random word at the same distance matches ~0.0 (pt1-system-one experiment 3); the shortlist average is printed
  // for interest only: the shortlist holds the best matches already, so it varies too much run to run to test against
  expect(match).toBeGreaterThan(0.6);
  expect(echoes.every((n) => n.echo!.match >= 0.5)).toBe(true);   // a weak match plays as a normal step

  // the explainer tells the echo story only when the last note really echoed (a match under 0.5 plays normally)
  await page.getByRole("button", { name: "how it works" }).click();
  if (all.at(-1)!.echo) {
    await expect(page.getByTestId("story")).toContainText("You repeated a 4-note pattern from earlier in your tune.");
    await expect(page.getByTestId("echo")).toContainText("Back then,");
  } else {
    await expect(page.getByTestId("story")).toContainText("You moved");
    await expect(page.getByTestId("echo")).toHaveCount(0);
  }
  await page.waitForTimeout(400);   // let the panel finish fading in
  await page.screenshot({ path: "tests/e2e/echo-how.png" });
});
