// "How it works": for the last key press, what the chain was, which words were candidates, what the model thought
// of each, and how the step from the previous note (relational) or the key's pitch (absolute) tipped the choice.
import { BANDS, keyScore, stepScore, type Candidate, type Decision, type Settings } from "../engine/brain";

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

const SOURCE: Record<Decision["source"], string> = {
  model: "the model judged every candidate",
  fallback: "the model was still thinking: picked by similarity alone",
  start: "first note: an evocative word near this key's pitch",
};
const BAND_TEXT = { close: "close association", medium: "related idea", far: "distant leap" };

export default function HowItWorks({ x }: { x: Explanation | null }) {
  if (!x) return <p className="text-sm text-muted-foreground">Play a key to see how its word was chosen.</p>;
  const step = x.decision.step;
  const pool = step ? x.candidates.filter((c) => c.band === step.band) : x.candidates;
  const z = pool.every((c) => c.p !== null) ? pool.reduce((a, c) => a + c.p!, 0) : null;
  const rows = pool
    .map((c) => ({
      c,
      total: step && x.last
        ? stepScore(c, z ? Math.log(c.p! / z + 1e-6) : null, step.semitones, x.last, x.settings).total
        : keyScore(c, x.decision.targetPitch, x.settings).total,
      share: z ? c.p! / z : null,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);
  const maxShare = Math.max(...rows.map((r) => r.share ?? 0), 1e-6);
  const moveOf = (c: Candidate) => x.last ? (c.pitch - x.last.pitch) + (c.brightness - x.last.brightness) : 0;
  return (
    <div className="text-sm text-foreground space-y-3" data-testid="how-it-works">
      <p>
        <span className="text-muted-foreground">Chain: </span>
        {x.chain.length ? x.chain.slice(-3).join(" → ") : "(empty)"}
      </p>
      {step ? (
        <p data-testid="step">
          {x.prevNote} → {x.note}:{" "}
          <span className="font-bold">
            {step.semitones === 0 ? "same note" : `${step.semitones > 0 ? "+" : ""}${step.semitones} semitones`}
          </span>
          <span className="text-muted-foreground"> → </span>{BAND_TEXT[step.band]}
          <span className="text-muted-foreground"> (similarity {BANDS[step.band][0]}–{BANDS[step.band][1]})</span>
          {step.semitones !== 0 && <>, <span className="text-muted-foreground">heading </span>
            {step.semitones > 0 ? "higher and brighter" : "lower and darker"}</>}
        </p>
      ) : (
        <p>
          <span className="text-muted-foreground">Key </span>{x.note}
          <span className="text-muted-foreground"> wants pitch ≈ </span>{x.decision.targetPitch.toFixed(1)}
          <span className="text-muted-foreground"> / 9</span>
        </p>
      )}
      <p className="text-muted-foreground">
        {pool.length} candidates{step ? ` in that band` : ` (nearest words to "${x.chain.at(-1) ?? "—"}")`},{" "}
        {SOURCE[x.decision.source]}{x.decision.source === "model" ? ` in ${Math.round(x.thinkMs)} ms` : ""}.
      </p>
      <table className="w-full text-left tabular-nums">
        <thead className="text-muted-foreground text-xs">
          <tr><th className="font-normal">word</th><th className="font-normal">fits the chain</th>
              <th className="font-normal">{step ? "moves" : "pitch"}</th><th className="font-normal text-right">score</th></tr>
        </thead>
        <tbody>
          {rows.map(({ c, total, share }) => (
            <tr key={c.word} className={c.word === x.decision.word ? "font-bold" : ""}>
              <td className="py-0.5">{c.word === x.decision.word ? "▶ " : ""}{c.word}</td>
              <td>
                {share !== null ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-block h-1.5 bg-foreground/70 rounded" style={{ width: `${Math.max(2, (share / maxShare) * 60)}px` }} />
                    {(share * 100).toFixed(0)}%
                  </span>
                ) : <span className="text-muted-foreground">sim {c.sim.toFixed(2)}</span>}
              </td>
              <td>{step ? `${moveOf(c) > 0 ? "▲" : moveOf(c) < 0 ? "▼" : "·"} ${Math.abs(moveOf(c))}` : c.pitch}</td>
              <td className="text-right">{total.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">
        {step
          ? "score = log(model probability within the band) + movement in pitch and brightness the way the melody moved + tone fit; "
          : "score = log(model probability) + pitch fit to the key + tone fit (brightness); "}
        the mode slider sets how often a lower-scoring word is picked for variety.
      </p>
    </div>
  );
}
