// "How it works": for the last key press, a plain-words story of what the keyboard looked for, a picture of the
// words it could have played around the previous word (closer = more similar, higher = brighter), and the numbers
// for anyone curious.
import { BANDS, keyScore, stepScore, type Band, type Candidate, type Decision, type Settings } from "../engine/brain";

export interface Explanation {
  note: string;
  prevNote: string | null;
  chain: string[];          // the chain before this press
  decision: Decision;
  candidates: Candidate[];
  settings: Settings;
  thinkMs: number;
  last?: { pitch: number; brightness: number };
}

const MOVE: Record<Band, string> = { close: "a small move", medium: "a medium move", far: "a big jump" };
const LOOKED_FOR: Record<Band, string> = { close: "similar to", medium: "related to, but not too similar to", far: "far from, but still connected to" };
const RING: Record<Band, string> = { close: "similar", medium: "related", far: "far" };
const keyPlace = (register: number) =>
  register < 2.5 ? "far left" : register < 4.5 ? "left side" : register < 5.5 ? "middle" : register < 7.5 ? "right side" : "far right";
const toneWord = (register: number) =>
  register < 3.5 ? "a deep, dark tone" : register < 6.5 ? "a middle tone" : "a light, bright tone";

interface Row { c: Candidate; total: number; share: number | null; inPool: boolean }

function rowsFor(x: Explanation): Row[] {
  const step = x.decision.step;
  const pool = step ? x.candidates.filter((c) => c.band === step.band) : x.candidates;
  const z = pool.every((c) => c.p !== null) ? pool.reduce((a, c) => a + c.p!, 0) : null;
  return x.candidates.map((c) => {
    const inPool = pool.includes(c);
    const total = step && x.last
      ? stepScore(c, z && inPool ? Math.log(c.p! / z + 1e-6) : null, step.semitones, x.last, x.settings).total
      : keyScore(c, x.decision.targetPitch, x.settings).total;
    return { c, total, share: z && inPool ? c.p! / z : null, inPool };
  });
}

function Story({ x, best }: { x: Explanation; best: Row[] }) {
  const step = x.decision.step;
  const lastWord = x.chain.at(-1);
  if (x.decision.source === "start" || !lastWord)
    return <p>First note: it picked an evocative word that suits this key, <b>{x.decision.word}</b>.</p>;
  const n = step ? Math.abs(step.semitones) : 0;
  const tops = best.slice(0, 3).map((r) => r.c.word);
  return (
    <div className="space-y-1" data-testid="story">
      {step ? (
        <>
          <p>
            You moved <b>{n === 0 ? "to the same key" : `${n} key${n > 1 ? "s" : ""} to the ${step.semitones > 0 ? "right" : "left"}`}</b>
            {n > 0 && <>: {MOVE[step.band]}</>}.
          </p>
          <p>
            So it looked for words {LOOKED_FOR[step.band]} <b>"{lastWord}"</b>
            {n > 0 && <>, a little {step.semitones > 0 ? "brighter" : "darker"}</>}.
          </p>
        </>
      ) : (
        <>
          <p>You pressed a key on the <b>{keyPlace(x.decision.targetPitch)}</b> of the keyboard.</p>
          <p>So it looked for words close to <b>"{lastWord}"</b> with {toneWord(x.decision.targetPitch)}.</p>
        </>
      )}
      <p>
        {x.decision.source === "model" ? "The model liked these best: " : "The model was still thinking, so it went by similarity: "}
        {tops.map((w, i) => (
          <span key={w}>{i > 0 && " · "}{w === x.decision.word ? <b>▶ {w}</b> : w}</span>
        ))}
        {!tops.includes(x.decision.word) && <> · <b>▶ {x.decision.word}</b></>}
      </p>
    </div>
  );
}

/** The previous word in the middle, the candidates around it: distance = how different, up = brighter, down = darker. */
function Rings({ x, rows }: { x: Explanation; rows: Row[] }) {
  const S = 380, C = S / 2, step = x.decision.step;
  const radius = (c: Candidate) => {
    if (step && c.band) {   // place within the band's ring: more similar = further in
      const [lo, hi] = BANDS[c.band];
      const inner = { close: 42, medium: 92, far: 142 }[c.band];
      return inner + (1 - (c.sim - lo) / (hi - lo)) * 40;
    }
    return 42 + Math.min(1, Math.max(0, (0.75 - c.sim) / 0.45)) * 130;
  };
  const move = (c: Candidate) => x.last ? (c.pitch + c.brightness) - (x.last.pitch + x.last.brightness) : 0;
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const labelled = new Set(sorted.filter((r) => r.inPool).slice(0, 4).map((r) => r.c.word).concat(x.decision.word));
  return (
    <svg viewBox={`0 0 ${S} ${S - 40}`} className="w-full h-auto" role="img" data-testid="rings"
         aria-label={`Words it could have played around "${x.chain.at(-1)}"; it played "${x.decision.word}"`}>
      {step && (["close", "medium", "far"] as const).map((b) => {
        const r = { close: 62, medium: 112, far: 162 }[b];
        return (
          <g key={b} opacity={b === step.band ? 1 : 0.35}>
            <circle cx={C} cy={C - 20} r={r} fill="none" stroke="var(--rule)" strokeDasharray="3 4" />
            <text x={C + r * 0.71 + 4} y={C - 20 - r * 0.71} fontSize="10" className="fill-muted-foreground">{RING[b]}</text>
          </g>
        );
      })}
      <text x={C} y={12} textAnchor="middle" fontSize="10" className="fill-muted-foreground">↑ brighter</text>
      <text x={C} y={S - 44} textAnchor="middle" fontSize="10" className="fill-muted-foreground">↓ darker</text>
      {rows.map((r, i) => {
        const phi = Math.max(-1, Math.min(1, move(r.c) / 10)) * (Math.PI * 0.42);
        const side = i % 2 ? -1 : 1;
        const rr = radius(r.c);
        const cx = Math.max(30, Math.min(S - 30, C + side * rr * Math.cos(phi)));
        const cy = Math.max(26, Math.min(S - 62, C - 20 - rr * Math.sin(phi)));
        const chosen = r.c.word === x.decision.word;
        const faded = step ? !r.inPool : false;
        return (
          <g key={r.c.word} opacity={faded ? 0.2 : 1}>
            <circle cx={cx} cy={cy} r={chosen ? 6 : 2.5 + (r.share ?? 0) * 12} fill={chosen ? "var(--accent)" : "var(--faint)"} stroke="var(--background)" strokeWidth={chosen ? 2 : 0} />
            {labelled.has(r.c.word) && (
              <text x={cx} y={cy - 8} textAnchor="middle" fontSize={chosen ? 13 : 11} fontWeight={chosen ? 700 : 400}
                    className={chosen ? "fill-foreground" : "fill-muted-foreground"}>{r.c.word}</text>
            )}
          </g>
        );
      })}
      <circle cx={C} cy={C - 20} r={4} className="fill-foreground" />
      <text x={C} y={C - 4} textAnchor="middle" fontSize="12" fontWeight={600} className="fill-foreground">{x.chain.at(-1)}</text>
    </svg>
  );
}

function Numbers({ x, rows }: { x: Explanation; rows: Row[] }) {
  const step = x.decision.step;
  const shown = rows.filter((r) => r.inPool).sort((a, b) => b.total - a.total).slice(0, 8);
  const maxShare = Math.max(...shown.map((r) => r.share ?? 0), 1e-6);
  const moveOf = (c: Candidate) => x.last ? (c.pitch - x.last.pitch) + (c.brightness - x.last.brightness) : 0;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">Show the numbers</summary>
      <p className="mt-2 text-muted-foreground">
        {step ? `${Math.abs(step.semitones) === 0 ? "Same key" : `${Math.abs(step.semitones)} key${Math.abs(step.semitones) > 1 ? "s" : ""} ${step.semitones > 0 ? "right" : "left"}`}, so it looked among "${RING[step.band]}" words: ${BANDS[step.band][0]}–${BANDS[step.band][1]} alike, where 1 is the same word. `
              : `This key wants a tone of ${x.decision.targetPitch.toFixed(1)} out of 9 (1 darkest, 9 brightest). `}
        {x.decision.source === "model" ? `The model took ${Math.round(x.thinkMs)} ms.` : "The model hadn't finished, so these are similarity scores."}
      </p>
      <table className="mt-1 w-full text-left tabular-nums">
        <thead className="text-muted-foreground">
          <tr><th className="font-normal">word</th><th className="font-normal">model</th>
              <th className="font-normal">{step ? "moves" : "tone"}</th><th className="font-normal text-right">score</th></tr>
        </thead>
        <tbody>
          {shown.map(({ c, total, share }) => (
            <tr key={c.word} className={c.word === x.decision.word ? "font-bold" : ""}>
              <td>{c.word === x.decision.word ? "▶ " : ""}{c.word}</td>
              <td>{share !== null ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-1 bg-foreground/70 rounded" style={{ width: `${Math.max(2, (share / maxShare) * 40)}px` }} />
                  {(share * 100).toFixed(0)}%
                </span>) : <span className="text-muted-foreground">sim {c.sim.toFixed(2)}</span>}</td>
              <td>{step ? `${moveOf(c) > 0 ? "▲" : moveOf(c) < 0 ? "▼" : "·"} ${Math.abs(moveOf(c))}` : c.pitch}</td>
              <td className="text-right">{total.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-muted-foreground">
        Score = how much the model liked the word{step ? " (against the others in its group)" : ""} + {step ? "how well its tone moves the way your melody moved" : "how well it fits the key's tone"} + the tone slider. Highest score plays.
      </p>
    </details>
  );
}

export default function HowItWorks({ x }: { x: Explanation | null }) {
  const intro = (
    <p className="text-muted-foreground">
      Each key press, the keyboard picks a word that follows on from the ones before. A small AI model running in
      your browser makes the choice; nothing is sent anywhere.
    </p>
  );
  if (!x) return <div className="text-sm space-y-2">{intro}<p>Play a key to see how its word was chosen.</p></div>;
  const rows = rowsFor(x);
  const best = rows.filter((r) => r.inPool).sort((a, b) => b.total - a.total);
  return (
    <div className="text-sm text-foreground space-y-3" data-testid="how-it-works">
      {intro}
      <Story x={x} best={best} />
      {x.decision.source !== "start" && x.chain.length > 0 && <Rings x={x} rows={rows} />}
      <Numbers x={x} rows={rows} />
    </div>
  );
}
