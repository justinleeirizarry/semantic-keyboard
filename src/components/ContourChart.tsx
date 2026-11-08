// Your melody and your words, side by side: one line for the notes you played (how high each note is), one for the
// words it chose (their tone, dark to bright). In Melody mode the two lines share a shape; in Pitch mode each word
// sits at its key's fixed height.

export interface ContourPoint { note: string; midi: number; word: string; tone: number }  // tone 1 (dark) .. 9 (bright)

const W = 640, H = 190, PAD_X = 64, PAD_TOP = 24, PAD_BOTTOM = 34, SHOWN = 10;
const LOW_NOTE = 60, HIGH_NOTE = 90;   // C4 .. F#6, the keyboard's range

export default function ContourChart({ points }: { points: ContourPoint[] }) {
  const pts = points.slice(-SHOWN);
  if (pts.length === 0) return null;
  const step = (W - 2 * PAD_X) / Math.max(1, SHOWN - 1);
  const x = (i: number) => PAD_X + i * step;
  const y = (t: number) => PAD_TOP + (1 - t) * (H - PAD_TOP - PAD_BOTTOM);         // t in 0..1, 1 = top
  const noteY = (m: number) => y((m - LOW_NOTE) / (HIGH_NOTE - LOW_NOTE));
  const wordY = (tone: number) => y((tone - 1) / 8);
  const line = (f: (p: ContourPoint) => number) => pts.map((p, i) => `${x(i)},${f(p)}`).join(" ");

  return (
    <figure className="w-full" data-testid="contour">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img"
           aria-label={`Your notes and your words: ${pts.map((p) => `${p.note} ${p.word}`).join(", ")}`}>
        <text x={W - 4} y={PAD_TOP + 4} textAnchor="end" className="fill-muted-foreground" fontSize="11">high · bright</text>
        <text x={W - 4} y={H - PAD_BOTTOM} textAnchor="end" className="fill-muted-foreground" fontSize="11">low · dark</text>
        {pts.map((p, i) => (   // the notes you played, along the bottom
          <text key={`a${i}`} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" className="fill-neutral-400">{p.note}</text>
        ))}
        <line x1={PAD_X - 20} x2={W - 80} y1={y(0.5)} y2={y(0.5)} className="stroke-neutral-200" strokeDasharray="2 4" />

        <polyline points={line((p) => noteY(p.midi))} fill="none" className="stroke-neutral-400" strokeWidth={1.5}
                  strokeDasharray="5 4" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <circle key={`n${i}`} cx={x(i)} cy={noteY(p.midi)} r={3} className="fill-neutral-400" />
        ))}

        <polyline points={line((p) => wordY(p.tone))} fill="none" className="stroke-foreground" strokeWidth={2.5}
                  strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => (
          <g key={`w${i}`}>
            <circle cx={x(i)} cy={wordY(p.tone)} r={i === pts.length - 1 ? 5 : 3.5} className="fill-foreground" />
            {/* labels alternate above and below the line so neighbours don't collide */}
            <text x={x(i)} y={wordY(p.tone) + ((pts.length - 1 - i) % 2 ? 17 : -9)} textAnchor="middle" fontSize={i === pts.length - 1 ? 14 : 12}
                  fontWeight={i === pts.length - 1 ? 700 : 500} className="fill-foreground">{p.word}</text>
          </g>
        ))}
      </svg>
      <figcaption className="flex justify-center gap-5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <svg width="22" height="6"><line x1="0" x2="22" y1="3" y2="3" className="stroke-neutral-400" strokeWidth="1.5" strokeDasharray="5 4" /></svg>
          your notes
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="22" height="6"><line x1="0" x2="22" y1="3" y2="3" className="stroke-foreground" strokeWidth="2.5" /></svg>
          your words, by tone
        </span>
      </figcaption>
    </figure>
  );
}
