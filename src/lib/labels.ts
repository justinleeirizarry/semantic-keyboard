// Label placement for the word charts: each label tries above its dot, then below, right and left, and takes the
// first spot clear of every label placed so far, every dot and anything else marked as taken (axis names, ring
// names). Items go in priority order; one that finds no room gets none (its chart shows the word on hover),
// except an item marked `always` (the word just played), which takes the least crowded spot instead.

export interface Spot { x: number; y: number; anchor: "middle" | "start" | "end" }
export interface Box { l: number; r: number; t: number; b: number }
export interface Dot { x: number; y: number; r: number }

/** Roughly how wide a word is at this font size (the charts' sans-serif runs about 0.58em a letter). */
export const textWidth = (text: string, fontSize: number) => text.length * fontSize * 0.58 + 4;

export function placeLabels<K>(items: { key: K; x: number; y: number; text: string; fontSize: number; always?: boolean }[],
                               dots: Dot[], taken: Box[], width: number, height: number): Map<K, Spot> {
  const placed = new Map<K, Spot>(), boxes = [...taken];
  const hits = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  for (const it of items) {
    const w = textWidth(it.text, it.fontSize), asc = it.fontSize * 0.75;
    const spots: Spot[] = [
      { x: it.x, y: it.y - 10, anchor: "middle" }, { x: it.x, y: it.y + 8 + asc, anchor: "middle" },
      { x: it.x + 10, y: it.y + asc / 2 - 1, anchor: "start" }, { x: it.x - 10, y: it.y + asc / 2 - 1, anchor: "end" },
    ];
    let best: { sp: Spot; bx: Box; clashes: number } | null = null;
    for (const sp of spots) {
      const l = sp.anchor === "middle" ? sp.x - w / 2 : sp.anchor === "start" ? sp.x : sp.x - w;
      const bx = { l: l - 2, r: l + w + 2, t: sp.y - asc - 2, b: sp.y + 3 };
      if (bx.l < 0 || bx.r > width || bx.t < 0 || bx.b > height) continue;
      const clashes = boxes.filter((o) => hits(o, bx)).length
                    + dots.filter((d) => hits({ l: d.x - d.r, r: d.x + d.r, t: d.y - d.r, b: d.y + d.r }, bx)).length;
      if (clashes === 0) { best = { sp, bx, clashes }; break; }
      if (it.always && (!best || clashes < best.clashes)) best = { sp, bx, clashes };
    }
    if (best && (best.clashes === 0 || it.always)) { boxes.push(best.bx); placed.set(it.key, best.sp); }
  }
  return placed;
}
