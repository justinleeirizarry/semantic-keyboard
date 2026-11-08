// "How it works": for the last key press, what the chain was, which words were candidates, what the model thought
// of each, and how the key's pitch and the tone slider tipped the choice.
import { keyScore, type Candidate, type Decision, type Settings } from "../engine/brain";

export interface Explanation {
  note: string;
  chain: string[];          // the chain before this press
  decision: Decision;
  candidates: Candidate[];
  settings: Settings;
  thinkMs: number;
}

const SOURCE: Record<Decision["source"], string> = {
  model: "the model judged every candidate",
  fallback: "the model was still thinking: picked by similarity alone",
  start: "first note: an evocative word near this key's pitch",
};

export default function HowItWorks({ x }: { x: Explanation | null }) {
  if (!x) return <p className="text-sm text-muted-foreground">Play a key to see how its word was chosen.</p>;
  const rows = x.candidates
    .map((c) => ({ c, s: keyScore(c, x.decision.targetPitch, x.settings) }))
    .sort((a, b) => b.s.total - a.s.total)
    .slice(0, 8);
  const maxP = Math.max(...x.candidates.map((c) => c.p ?? 0), 1e-6);
  return (
    <div className="text-sm text-foreground space-y-3" data-testid="how-it-works">
      <p>
        <span className="text-muted-foreground">Chain: </span>
        {x.chain.length ? x.chain.slice(-3).join(" → ") : "(empty)"}
        <span className="text-muted-foreground"> · key </span>{x.note}
        <span className="text-muted-foreground"> wants pitch ≈ </span>{x.decision.targetPitch.toFixed(1)}
        <span className="text-muted-foreground"> / 9</span>
      </p>
      <p className="text-muted-foreground">
        {x.candidates.length} candidates (nearest words to "{x.chain.at(-1) ?? "—"}"), {SOURCE[x.decision.source]}
        {x.decision.source === "model" ? ` in ${Math.round(x.thinkMs)} ms` : ""}.
      </p>
      <table className="w-full text-left tabular-nums">
        <thead className="text-muted-foreground text-xs">
          <tr><th className="font-normal">word</th><th className="font-normal">fits the chain</th>
              <th className="font-normal">pitch</th><th className="font-normal text-right">score</th></tr>
        </thead>
        <tbody>
          {rows.map(({ c, s }) => (
            <tr key={c.word} className={c.word === x.decision.word ? "font-bold" : ""}>
              <td className="py-0.5">{c.word === x.decision.word ? "▶ " : ""}{c.word}</td>
              <td>
                {c.p !== null ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-block h-1.5 bg-foreground/70 rounded" style={{ width: `${Math.max(2, (c.p / maxP) * 60)}px` }} />
                    {(c.p * 100).toFixed(0)}%
                  </span>
                ) : <span className="text-muted-foreground">sim {c.sim.toFixed(2)}</span>}
              </td>
              <td>{c.pitch}</td>
              <td className="text-right">{s.total.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">
        score = log(model probability) + pitch fit to the key + tone fit (brightness); the mode slider sets how often a
        lower-scoring word is picked for variety.
      </p>
    </div>
  );
}
