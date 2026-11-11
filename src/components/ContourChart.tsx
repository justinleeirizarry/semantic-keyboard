// Your melody and your words, side by side: one line for the notes you played (how high each note is), one for the
// words it chose (their tone, dark to bright). In Melody mode the two lines share a shape; in Pitch mode each word
// sits at its key's fixed height. The words are the story (accent line, labelled); the notes are context (faint,
// dashed). Hovering a column shows that step in full.
import { useEffect, useState } from "react";

export interface ContourPoint { note: string; midi: number; word: string; tone: number }  // tone 1 (dark) .. 9 (bright)

// Wide screens show the last 10 notes; phones the last 6, drawn smaller so the text stays readable.
const WIDE = { W: 820, SHOWN: 10 }, NARROW = { W: 420, SHOWN: 6 };
const H_DEFAULT = 170, PAD_TOP = 24;
const PAD_BOTTOM = 46;   // room under the lowest word for its label, clear of the note names along the bottom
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
const LOW_NOTE = 60, HIGH_NOTE = 90;   // C4 .. F#6, the keyboard's range
const toneWord = (t: number) => (t < 3.5 ? "dark" : t < 6.5 ? "middle" : "bright");

/** `height` (px, legend included) fits the chart to the space it is given; the drawing keeps its text size and
 *  stretches vertically to fill it. Without it the chart keeps its default shape. */
/** The line is centred and spaced out to fill the width as it grows, with the bright/dark labels beside where it
 *  starts and the key underneath. */
export default function ContourChart({ points, height }: { points: ContourPoint[]; height?: number }) {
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
  const H = height && size.w && size.h ? Math.max(130, Math.min(420, (W * size.h) / size.w)) : H_DEFAULT;
  const pts = points.slice(-SHOWN);
  if (pts.length === 0) return null;
  const SIDE = 120;   // equal room each side, the left for the bright/dark labels
  const step = Math.min(W < 600 ? 90 : 150, (W - 2 * SIDE) / Math.max(1, pts.length - 1));
  const x0 = W / 2 - ((pts.length - 1) * step) / 2;
  const x = (i: number) => x0 + i * step;
  const y = (t: number) => PAD_TOP + (1 - t) * (H - PAD_TOP - PAD_BOTTOM);         // t in 0..1, 1 = top
  const noteY = (m: number) => y((m - LOW_NOTE) / (HIGH_NOTE - LOW_NOTE));
  const wordY = (tone: number) => y((tone - 1) / 8);
  const labelAbove = (i: number) => {   // peaks get their label above, dips below, so labels stay clear of the line
    const here = pts[i].tone, nb = [pts[i - 1], pts[i + 1]].filter(Boolean).map((p) => p.tone);
    return nb.length === 0 || here >= nb.reduce((a, b) => a + b, 0) / nb.length;
  };
  const line = (f: (p: ContourPoint) => number) => pts.map((p, i) => `${x(i)},${f(p)}`).join(" ");
  const last = pts.length - 1;
  const h = hover !== null && hover < pts.length ? hover : null;

  return (
    <figure className="flex w-full flex-col gap-1" style={height ? { height } : undefined} data-testid="contour">
      <figcaption className={`flex min-h-5 shrink-0 flex-wrap justify-center gap-x-5 text-xs text-muted-foreground order-last`} aria-live="polite">
        {h !== null ? (
          <span><b className="font-semibold text-foreground">{pts[h].note} → {pts[h].word}</b> · {toneWord(pts[h].tone)} tone</span>
        ) : (<>
        <span className="inline-flex items-center gap-1.5">
          <svg width="22" height="6" aria-hidden><line x1="1" x2="21" y1="3" y2="3" stroke="var(--faint)" strokeWidth="1.5" strokeDasharray="5 4" strokeLinecap="round" /></svg>
          your notes
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="22" height="6" aria-hidden><line x1="1" x2="21" y1="3" y2="3" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" /></svg>
          your words, by tone
        </span>
        </>)}
      </figcaption>
      <div ref={setBox} className={height ? "min-h-0 flex-1" : undefined}>
        <svg viewBox={`0 0 ${W} ${H}`} className={height ? "block size-full overflow-visible" : "block w-full h-auto overflow-visible"} role="img" onMouseLeave={() => setHover(null)}
             aria-label={`Your notes and your words: ${pts.map((p) => `${p.note} ${p.word}`).join(", ")}`}>
          {/* axis: what up and down mean, and the notes along the bottom */}
          <text x={x(0) - 44} y={y(1) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">{W < 600 ? "bright" : "high · bright"}</text>
          <text x={x(0) - 44} y={y(0) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">{W < 600 ? "dark" : "low · dark"}</text>
          <line x1={x(0) - 20} x2={x(last) + 20} y1={y(0.5)} y2={y(0.5)} stroke="var(--rule)" strokeWidth={1} />
          {pts.map((p, i) => (
            <text key={`a${i}`} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11"
                  fill={h === i ? "var(--foreground)" : "var(--muted-foreground)"} fontWeight={h === i ? 600 : 400}>{p.note}</text>
          ))}
          {h !== null && <line x1={x(h)} x2={x(h)} y1={PAD_TOP - 8} y2={H - PAD_BOTTOM + 6} stroke="var(--rule)" strokeWidth={1} />}

          {/* your notes: context */}
          <polyline points={line((p) => noteY(p.midi))} fill="none" stroke="var(--faint)" strokeWidth={1.5}
                    strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p, i) => (
            <circle key={`n${i}`} cx={x(i)} cy={noteY(p.midi)} r={3} fill="var(--faint)" stroke="var(--background)" strokeWidth={2} />
          ))}

          {/* your words: the story */}
          <polyline points={line((p) => wordY(p.tone))} fill="none" stroke="var(--accent)" strokeWidth={2}
                    strokeLinejoin="round" strokeLinecap="round" />
          {/* the move into the word just played, in the "now" colour */}
          {last > 0 && (
            <line x1={x(last - 1)} y1={wordY(pts[last - 1].tone)} x2={x(last)} y2={wordY(pts[last].tone)}
                  stroke="var(--current)" strokeWidth={2.5} strokeLinecap="round" />
          )}
          {pts.map((p, i) => (
            <g key={`w${i}`}>
              <circle cx={x(i)} cy={wordY(p.tone)} r={i === last || h === i ? 5.5 : 4} fill={i === last ? "var(--current)" : "var(--accent)"}
                      stroke="var(--background)" strokeWidth={2} />
              <text x={x(i)} y={wordY(p.tone) + (labelAbove(i) ? -11 : 19)} textAnchor="middle"
                    fontSize={i === last ? 14 : 12} fontWeight={i === last || h === i ? 700 : 500}
                    stroke="var(--background)" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke"
                    fill={h === null || h === i ? "var(--foreground)" : "var(--muted-foreground)"}>{p.word}</text>
            </g>
          ))}

          {/* hit targets: the whole column, wider than any mark */}
          {pts.map((_, i) => (
            <rect key={`hit${i}`} x={x(i) - step / 2} y={0} width={step} height={H} fill="transparent"
                  onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
      </div>
    </figure>
  );
}
