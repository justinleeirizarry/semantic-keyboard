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
const MOTIF_COLOURS = ["var(--motif-1)", "var(--motif-2)", "var(--motif-3)", "var(--motif-4)"];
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

  // each remembered step gets a colour (in order of first echo, so the first is always blue); its echoes share it
  const remembered = [...new Set(points.filter((p) => p.echoOf !== undefined).map((p) => p.echoOf!))];
  const colour = (step: number) => MOTIF_COLOURS[remembered.indexOf(step) % MOTIF_COLOURS.length];
  const segColour = new Map<number, string>();   // step i -> i+1 drawn in a motif colour (originals and echoes)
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
  // else not at all, so no two labels overlap
  const order = [...shown].sort((a, b) => Number(b.i === last) - Number(a.i === last)
    || Number(b.p.echoOf !== undefined) - Number(a.p.echoOf !== undefined) || b.i - a.i);
  const midY = (PAD_TOP + H - PAD_BOTTOM) / 2;
  const boxes: { x: number; y: number; w: number }[] = [   // the axis names, so words don't land on them
    { x: W / 2, y: PAD_TOP - 14, w: AXES.y.hi.length * 6 + 8 }, { x: W / 2, y: H - PAD_BOTTOM + 18, w: AXES.y.lo.length * 6 + 8 },
  ];
  const labels = new Map<number, number>();
  for (const { p, i } of order) {
    const c = at.get(i)!, w = p.word.length * (i === last ? 7.8 : 6.6) + 6;
    for (const y of [c.y - 10, c.y + 18]) {
      if (boxes.some((b) => Math.abs(b.x - c.x) < (b.w + w) / 2 && Math.abs(b.y - y) < 15)) continue;
      boxes.push({ x: c.x, y, w }); labels.set(i, y); break;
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
              <svg width="22" height="6" aria-hidden><line x1="1" x2="21" y1="3" y2="3" stroke="var(--motif-1)" strokeWidth="2.5" strokeLinecap="round" /></svg>
              same colour = the same move, repeated
            </span>
          )}
        </>)}
      </figcaption>
      <div ref={setBox} className={height ? "min-h-0 flex-1" : undefined}>
        <svg viewBox={`0 0 ${W} ${H}`} className={height ? "block size-full overflow-visible" : "block w-full h-auto overflow-visible"}
             role="img" onMouseLeave={() => setHover(null)}
             aria-label={`Your words on a map from dark to bright and calm to energetic: ${shown.map(({ p }) => `${p.word} (${describe(p)})`).join(", ")}`}>
          <defs>
            {["var(--faint)", ...MOTIF_COLOURS].map((c, k) => (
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
          {[...segColour].map(([i, c]) => {
            const a = at.get(i), b = at.get(i + 1);
            if (!a || !b) return null;
            return <line key={`m${i}`} {...seg(a, b, 7)} stroke={c} strokeWidth={2.5} strokeLinecap="round"
                         markerEnd={`url(#wm-arrow-${MOTIF_COLOURS.indexOf(c) + 1})`} data-testid="motif-step" />;
          })}

          {shown.map(({ p, i }) => {
            const c = at.get(i)!, isLast = i === last, isHover = hover === i;
            return (
              <g key={`w${i}`}>
                <circle cx={c.x} cy={c.y} r={isLast || isHover ? 5.5 : 3.5} fill={isLast ? "var(--current)" : "var(--foreground)"}
                        opacity={isLast || isHover ? 1 : 1 - 0.55 * age(i)} stroke="var(--background)" strokeWidth={2} />
                {labels.has(i) && (
                  <text x={c.x} y={labels.get(i)} textAnchor="middle" fontSize={isLast ? 14 : 12} fontWeight={isLast || isHover ? 700 : 500}
                        fill={hover === null || isHover ? "var(--foreground)" : "var(--muted-foreground)"}
                        opacity={isLast || isHover ? 1 : 1 - 0.45 * age(i)}>{p.word}</text>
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
