// The word map: your words placed on two named directions -- dark to bright (up) and calm to energetic (right) --
// the same axes for every player, so the path of words has a shape you can see. When you repeat a motif, the
// keyboard replays its moves (an "echo"): each original step and its echoes are drawn as arrows in their own
// colour, so a repeated shape shows as matching arrows. Hovering a word shows the note it was played on.
import { useEffect, useState } from "react";
import type { ContourPoint } from "./ContourChart";

export interface MapPoint extends ContourPoint {
  dir?: number[];      // position along the named directions
  echoOf?: number;     // this word echoed the step from point echoOf to echoOf + 1
}

const WIDE = { W: 820, SHOWN: 12 }, NARROW = { W: 420, SHOWN: 8 };
const H_DEFAULT = 220, PAD_X = 78, PAD_TOP = 30, PAD_BOTTOM = 30;
const RANGE = 1.6;   // positions are in rating standard deviations; 90% of words sit within +-1.3 (fixed for everyone)
// repeated moves: two colours x two line styles, so orange only ever means "the word just played", and the four
// stay apart for colour-blind players too
const MOTIF_STYLES = [{ c: "var(--accent)", dash: undefined }, { c: "var(--foreground)", dash: undefined },
                      { c: "var(--accent)", dash: "7 5" }, { c: "var(--foreground)", dash: "7 5" }];
const AXES = { x: { dim: "arousal", lo: "calm", hi: "energetic" }, y: { dim: "brightness", lo: "dark", hi: "bright" } };

function useNarrow() {
  const q = "(max-width: 640px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q), on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

const where = (v: number, lo: string, hi: string) => (v > 0.5 ? hi : v < -0.5 ? lo : null);

export default function WordMap({ points, dims, height }: { points: MapPoint[]; dims: string[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const { W, SHOWN } = useNarrow() ? NARROW : WIDE;
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  const H = height && size.w && size.h ? Math.max(150, Math.min(420, (W * size.h) / size.w)) : H_DEFAULT;
  const xi = dims.indexOf(AXES.x.dim), yi = dims.indexOf(AXES.y.dim);
  const first = Math.max(0, points.length - SHOWN);
  const shown = points.map((p, i) => ({ p, i })).slice(first).filter(({ p }) => p.dir && p.dir.length > Math.max(xi, yi));
  if (xi < 0 || yi < 0 || shown.length === 0) return null;

  const clamp = (v: number) => Math.max(-RANGE, Math.min(RANGE, v));
  const px = (p: MapPoint) => PAD_X + ((clamp(p.dir![xi]) + RANGE) / (2 * RANGE)) * (W - 2 * PAD_X);
  const py = (p: MapPoint) => PAD_TOP + (1 - (clamp(p.dir![yi]) + RANGE) / (2 * RANGE)) * (H - PAD_TOP - PAD_BOTTOM);
  const at = new Map(shown.map(({ p, i }) => [i, { x: px(p), y: py(p), p }]));
  const last = shown[shown.length - 1].i;
  const age = (i: number) => (last - i) / Math.max(1, SHOWN - 1);   // 0 = newest, 1 = oldest shown

  // each remembered step gets a line style (in order of first echo, so the first is always solid green); its echoes share it
  const remembered = [...new Set(points.filter((p) => p.echoOf !== undefined).map((p) => p.echoOf!))];
  const colour = (step: number) => remembered.indexOf(step) % MOTIF_STYLES.length;   // index into MOTIF_STYLES
  const segColour = new Map<number, number>();   // step i -> i+1 drawn in a motif colour (originals and echoes)
  for (const { p, i } of shown) {
    if (p.echoOf === undefined) continue;
    segColour.set(i - 1, colour(p.echoOf));
    segColour.set(p.echoOf, colour(p.echoOf));
  }

  // trim a segment so its arrowhead stops at the dot's edge, not its centre
  const seg = (a: { x: number; y: number }, b: { x: number; y: number }, trim: number) => {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, t = Math.max(0, 1 - trim / d);
    return { x1: a.x, y1: a.y, x2: a.x + dx * t, y2: a.y + dy * t };
  };

  // labels: the newest word first, then the echoes, then the rest newest first; each above its dot, else below,
  // right or left, clear of every other label, every dot and the axis names; else none (hover shows the word)
  const order = [...shown].sort((a, b) => Number(b.i === last) - Number(a.i === last)
    || Number(b.p.echoOf !== undefined) - Number(a.p.echoOf !== undefined) || b.i - a.i);
  const midY = (PAD_TOP + H - PAD_BOTTOM) / 2;
  const boxes: { x: number; y: number; w: number }[] = [   // the axis names, so words don't land on them
    { x: W / 2, y: PAD_TOP - 14, w: AXES.y.hi.length * 6 + 8 }, { x: W / 2, y: H - PAD_BOTTOM + 18, w: AXES.y.lo.length * 6 + 8 },
  ];
  type Label = { x: number; y: number; anchor: "middle" | "start" | "end" };
  const labels = new Map<number, Label>();
  // every dot is an obstacle, the newest one a little bigger
  const dots = shown.map(({ i }) => ({ ...at.get(i)!, r: i === last ? 8 : 5 }));
  const taken: { l: number; r: number; t: number; b: number }[] = boxes.map((b) => ({ l: b.x - b.w / 2, r: b.x + b.w / 2, t: b.y - 11, b: b.y + 3 }));
  // the side axis names too ("calm" left of the plot, "energetic" right of it)
  const sideW = (t: string) => t.length * 6.2 + 6;
  taken.push({ l: PAD_X - 12 - sideW(AXES.x.lo), r: PAD_X - 8, t: midY - 8, b: midY + 7 },
             { l: W - PAD_X + 8, r: W - PAD_X + 12 + sideW(AXES.x.hi), t: midY - 8, b: midY + 7 });
  for (const { p, i } of order) {
    const c = at.get(i)!, fs = i === last ? 14 : 12, w = p.word.length * fs * 0.58 + 4, asc = fs * 0.75;
    const spots: Label[] = [
      { x: c.x, y: c.y - 10, anchor: "middle" }, { x: c.x, y: c.y + 8 + asc, anchor: "middle" },
      { x: c.x + 10, y: c.y + asc / 2 - 1, anchor: "start" }, { x: c.x - 10, y: c.y + asc / 2 - 1, anchor: "end" },
    ];
    for (const sp of spots) {
      const l = sp.anchor === "middle" ? sp.x - w / 2 : sp.anchor === "start" ? sp.x : sp.x - w;
      const bx = { l: l - 2, r: l + w + 2, t: sp.y - asc - 2, b: sp.y + 3 };
      const hits = (o: typeof bx) => o.l < bx.r && bx.l < o.r && o.t < bx.b && bx.t < o.b;
      if (bx.l < 0 || bx.r > W || bx.t < 0 || bx.b > H) continue;
      if (taken.some(hits) || dots.some((d) => hits({ l: d.x - d.r, r: d.x + d.r, t: d.y - d.r, b: d.y + d.r }))) continue;
      taken.push(bx); labels.set(i, sp); break;
    }
  }
  const h = hover !== null && at.has(hover) ? at.get(hover)!.p : null;
  const echoes = shown.some(({ p }) => p.echoOf !== undefined);
  const describe = (p: MapPoint) => [where(p.dir![yi], AXES.y.lo, AXES.y.hi), where(p.dir![xi], AXES.x.lo, AXES.x.hi)]
    .filter(Boolean).join(", ") || "middling";

  return (
    <figure className="flex w-full flex-col gap-1" style={height ? { height } : undefined} data-testid="word-map">
      <figcaption className="flex min-h-5 shrink-0 flex-wrap justify-center gap-x-5 text-xs text-muted-foreground" aria-live="polite">
        {h ? (
          <span><b className="font-semibold text-foreground">{h.note} → {h.word}</b> · {describe(h)}</span>
        ) : (<>
          <span className="inline-flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden><line x1="1" x2="21" y1="3" y2="3" stroke="var(--faint)" strokeWidth="1.5" strokeLinecap="round" /></svg>
            your words, in order
          </span>
          {echoes && (
            <span className="inline-flex items-center gap-1.5">
              <svg width="22" height="6" aria-hidden><line x1="1" x2="21" y1="3" y2="3" stroke={MOTIF_STYLES[0].c} strokeWidth="2.5" strokeLinecap="round" /></svg>
              same line = the same move, repeated
            </span>
          )}
        </>)}
      </figcaption>
      <div ref={setBox} className={height ? "min-h-0 flex-1" : undefined}>
        <svg viewBox={`0 0 ${W} ${H}`} className={height ? "block size-full overflow-visible" : "block w-full h-auto overflow-visible"}
             role="img" onMouseLeave={() => setHover(null)}
             aria-label={`Your words on a map from dark to bright and calm to energetic: ${shown.map(({ p }) => `${p.word} (${describe(p)})`).join(", ")}`}>
          <defs>
            {["var(--faint)", ...MOTIF_STYLES.map((m) => m.c)].map((c, k) => (
              <marker key={k} id={`wm-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,1 L9,5 L0,9 z" fill={c} />
              </marker>
            ))}
          </defs>
          {/* the axes: what each direction means */}
          <line x1={PAD_X} x2={W - PAD_X} y1={midY} y2={midY} stroke="var(--rule)" />
          <line x1={W / 2} x2={W / 2} y1={PAD_TOP} y2={H - PAD_BOTTOM} stroke="var(--rule)" />
          <text x={W / 2} y={PAD_TOP - 14} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">{AXES.y.hi}</text>
          <text x={W / 2} y={H - PAD_BOTTOM + 18} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">{AXES.y.lo}</text>
          <text x={PAD_X - 12} y={midY + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">{AXES.x.lo}</text>
          <text x={W - PAD_X + 12} y={midY + 4} textAnchor="start" fontSize="11" fill="var(--muted-foreground)">{AXES.x.hi}</text>

          {/* the path: plain steps first, faded with age; motif steps on top, as arrows in their colour */}
          {shown.slice(1).map(({ i }) => {
            const a = at.get(i - 1), b = at.get(i);
            if (!a || !b || segColour.has(i - 1)) return null;
            return <line key={`s${i}`} {...seg(a, b, 6)} stroke="var(--faint)" strokeWidth={1.25} strokeLinecap="round"
                         opacity={0.85 - 0.6 * age(i)} markerEnd="url(#wm-arrow-0)" />;
          })}
          {[...segColour].map(([i, k]) => {
            const a = at.get(i), b = at.get(i + 1);
            if (!a || !b) return null;
            return <line key={`m${i}`} {...seg(a, b, 7)} stroke={MOTIF_STYLES[k].c} strokeDasharray={MOTIF_STYLES[k].dash}
                         strokeWidth={2.5} strokeLinecap="round" markerEnd={`url(#wm-arrow-${k + 1})`} data-testid="motif-step" />;
          })}

          {shown.map(({ p, i }) => {
            const c = at.get(i)!, isLast = i === last, isHover = hover === i;
            return (
              <g key={`w${i}`}>
                <circle cx={c.x} cy={c.y} r={isLast || isHover ? 5.5 : 3.5} fill={isLast ? "var(--current)" : "var(--foreground)"}
                        opacity={isLast || isHover ? 1 : 1 - 0.55 * age(i)} stroke="var(--background)" strokeWidth={2} />
                {labels.has(i) && (
                  <text x={labels.get(i)!.x} y={labels.get(i)!.y} textAnchor={labels.get(i)!.anchor} fontSize={isLast ? 14 : 12} fontWeight={isLast || isHover ? 700 : 500}
                        stroke="var(--background)" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke"
                        fill={hover === null || isHover ? "var(--foreground)" : "var(--muted-foreground)"}
                        fillOpacity={isLast || isHover ? 1 : 1 - 0.45 * age(i)}>{p.word}</text>
                )}
              </g>
            );
          })}
          {/* hit targets, bigger than the dots */}
          {shown.map(({ i }) => {
            const c = at.get(i)!;
            return <circle key={`h${i}`} cx={c.x} cy={c.y} r={14} fill="transparent" onMouseEnter={() => setHover(i)} />;
          })}
        </svg>
      </div>
    </figure>
  );
}
