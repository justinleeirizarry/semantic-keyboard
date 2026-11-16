// The drawn keyboard and its sounds agree: left to right, every key is one semitone above the one before it.
import { expect, test } from "@playwright/test";

const ORDER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (label: string) => {
  const m = /^([A-G])( sharp )?(\d)$/.exec(label);
  if (!m) throw new Error(`not a note name: ${label}`);
  return 12 * (Number(m[3]) + 1) + ORDER[m[1]] + (m[2] ? 1 : 0);
};

test("keys rise one semitone at a time from left to right", async ({ page }) => {
  await page.goto("/");
  const keys = await page.locator(".keys-container button").evaluateAll((els) =>
    els.map((el) => { const r = el.getBoundingClientRect(); return { label: el.getAttribute("aria-label")!, x: r.left + r.width / 2 }; }));
  expect(keys).toHaveLength(29);

  const pitches = keys.sort((a, b) => a.x - b.x).map((k) => ({ ...k, midi: midi(k.label) }));
  const steps = pitches.slice(1).map((k, i) => `${pitches[i].label} -> ${k.label}: ${k.midi - pitches[i].midi}`);
  expect(steps.filter((s) => !s.endsWith(": 1"))).toEqual([]);
  expect(pitches[0].label).toBe("G3");
  expect(pitches.at(-1)!.label).toBe("B5");
});
