// "How it works": for the last key press, a plain-words story of what the keyboard looked for, a picture of the
// words it could have played around the previous word (closer = more similar, higher = brighter), and the numbers
// for anyone curious.
import { placeLabels, textWidth, type Box } from "../lib/labels";
import { BANDS, echoScore, keyScore, poolFor, stepScore, type Band, type Candidate, type Decision, type Settings } from "../engine/brain";

export interface Explanation {
  note: string;
  prevNote: string | null;
  chain: string[];          // the chain before this press
  decision: Decision;
  candidates: Candidate[];
  settings: Settings;
  thinkMs: number;
  last?: { pitch: number; brightness: number };
  fromTune?: boolean;       // One Key replayed this note from the recorded tune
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
  const step = x.decision.step, echo = x.decision.echo;
  const pool = step ? poolFor(x.candidates, step.band, echo) : x.candidates;
  const z = pool.every((c) => c.p !== null) ? pool.reduce((a, c) => a + c.p!, 0) : null;
  // the key's own pool, then the other normal candidates (faded); other echoes' words and repeats are left out
  const inPoolWords = new Set(pool.map((c) => c.word));
  const shown = [...pool, ...x.candidates.filter((c) => c.group === undefined && !inPoolWords.has(c.word))];
  return shown.map((c) => {
    const inPool = pool.includes(c);
    const lp = z && inPool ? Math.log(c.p! / z + 1e-6) : null;
    const total = step && x.last
      ? (echo && inPool ? echoScore(c, lp, x.settings) : stepScore(c, lp, step.semitones, x.last, x.settings)).total
      : keyScore(c, x.decision.targetPitch, x.settings).total;
    return { c, total, share: z && inPool ? c.p! / z : null, inPool };
  });
}

const matchWords = (m: number) => (m >= 0.8 ? "almost exactly the same move" : m >= 0.6 ? "much the same move" : "a similar move");
const andList = (xs: string[]) => xs.join(" and ");

// One type scale for the whole panel: a 17px lead, 14px body, 12px section headings and captions.
const HEADING = "text-xs font-semibold text-muted-foreground";

const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

/** A word, quoted and in ink, as the story names it. */
function W({ children }: { children: string }) {
  return <b className="font-semibold text-foreground">"{children}"</b>;
}

/** What happened after the press, in the order it happened: gather, ask the model, weigh, pick. Numbered, because
 *  it is a real sequence, and with this press's own numbers, so it reads as the work it is. */
function Steps({ x, best }: { x: Explanation; best: Row[] }) {
  const step = x.decision.step, echo = x.decision.echo, lastWord = x.chain.at(-1)!;
  const byModel = best.some((r) => r.share !== null);
  const fav = byModel ? [...best].sort((a, b) => (b.share ?? 0) - (a.share ?? 0))[0] : null;
  const rank = best.findIndex((r) => r.c.word === x.decision.word) + 1;
  // the model's favourite can lose on the weighing (a bright word after a move to the left, say): say so, or the
  // top picks below would seem to contradict step 2
  const pushedOut = !!fav && fav.c.word !== x.decision.word && best.indexOf(fav) >= 3;
  // ...or just move another word ahead of it (still in the top picks)
  const overtaken = !!fav && !pushedOut && best[0] !== fav;
  const toneLean = x.settings.tone > 60 ? "bright" : x.settings.tone < 40 ? "dark" : null;
  const gather = echo ? <>It gathered {best.length} words that could make the same move from <W>{lastWord}</W>.</>
    : step ? <>It gathered {best.length} words {LOOKED_FOR[step.band]} <W>{lastWord}</W>.</>
    : <>It gathered the {best.length} words closest in meaning to <W>{lastWord}</W>.</>;
  const ask = fav ? <>It asked its language model which of them should come next. Its favourite was <W>{fav.c.word}</W> ({Math.round(fav.share! * 100)}%).</>
    : <>You played before its language model had finished, so it went by closeness of meaning alone.</>;
  // step 3: what the model's answer was weighed against. A repeated note has no direction, so then only the tone
  // slider counts (and with it centred, nothing does)
  const sameKey = !!step && step.semitones === 0;
  const lean = toneLean && <>your tone slider, which leans {toneLean}</>;
  const weigh = sameKey
    ? (lean ? <>It weighed that against {lean}.</> : <>A repeated note has no direction, so there was nothing else to weigh.</>)
    : <>{echo ? <>It weighed that against how closely each word repeats the move</>
        : step ? <>It weighed that against which words move the way your melody did: a little {step.semitones > 0 ? "brighter" : "darker"}</>
        : <>It weighed that against what this key wants: {toneWord(x.decision.targetPitch)}</>}
       {lean && <>, and against {lean}</>}.</>;
  // step 4: the pick. When the favourite was weighed down but still played, say both, or steps 2 and 4 seem to clash
  const favPlayed = !!fav && fav.c.word === x.decision.word;
  const pick = rank <= 1 ? <><W>{x.decision.word}</W> came out on top.</>
    : favPlayed ? <>After the weighing <W>{x.decision.word}</W> was only {ordinal(rank)}, but the mode slider lets it take a chance, so it played it anyway.</>
    : <>The mode slider lets it take a chance, so it played <W>{x.decision.word}</W>, {ordinal(rank)} after the weighing.</>;
  return (
    <ol className="flex flex-col gap-1.5 text-sm leading-relaxed text-muted-foreground" data-testid="steps">
      {[gather, ask, <>{weigh}{pushedOut ? <> That pushed <W>{fav!.c.word}</W> out of the top picks.</>
        : overtaken && <> That moved <W>{best[0].c.word}</W> ahead of <W>{fav!.c.word}</W>.</>}</>, pick].map((t, k) => (
        <li key={k} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-baseline text-pretty">
          <span className="text-xs tabular-nums text-faint">{k + 1}</span><span>{t}</span>
        </li>
      ))}
    </ol>
  );
}

function Story({ x, best }: { x: Explanation; best: Row[] }) {
  const step = x.decision.step;
  const lastWord = x.chain.at(-1);
  if (x.decision.source === "start" || !lastWord)
    return (
      <section className="flex flex-col gap-2" data-testid="story">
        <p className="text-[17px] font-medium leading-snug text-balance">Your first note.</p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          With nothing to follow yet, it picked an evocative word that suits this key: <b className="font-semibold text-foreground">{x.decision.word}</b>.
        </p>
      </section>
    );
  const n = step ? Math.abs(step.semitones) : 0;
  const echo = x.decision.echo;
  return (
    <section className="flex flex-col gap-3" data-testid="story">
      {echo ? (
        <div className="flex flex-col gap-2">
          <p className="text-[17px] font-medium leading-snug text-balance">
            You repeated a <b className="font-semibold">{echo.length + 1}-note pattern</b> from earlier in your tune.
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty" data-testid="echo">
            {/* the earlier move it repeats, in green: the same "repeats X → Y" the caption shows */}
            Back then, <b className="font-semibold text-accent">"{echo.from[0]}"</b> went to <b className="font-semibold text-accent">"{echo.from[1]}"</b>
            {echo.towards.length > 0 && <>: {andList(echo.towards)}</>}. So it aimed for {matchWords(echo.match)} from <b className="font-semibold text-foreground">"{lastWord}"</b>.
          </p>
        </div>
      ) : step ? (
        <p className="text-[17px] font-medium leading-snug text-balance">
          You moved <b className="font-semibold">{n === 0 ? "to the same key" : `${n} key${n > 1 ? "s" : ""} to the ${step.semitones > 0 ? "right" : "left"}`}</b>
          {n > 0 && <>: {MOVE[step.band]}</>}.
        </p>
      ) : (
        <p className="text-[17px] font-medium leading-snug text-balance">
          You played <b className="font-semibold">{x.note}</b>, on the {keyPlace(x.decision.targetPitch)} of the keyboard.
        </p>
      )}
      <Steps x={x} best={best} />
    </section>
  );
}

/** The top picks, best first (a real ranking, so it's numbered), with the word that played marked. */
function Picks({ x, best }: { x: Explanation; best: Row[] }) {
  const top = best.slice(0, 3);
  const played = best.find((r) => r.c.word === x.decision.word);
  const shown = played && !top.includes(played) ? [...top, played] : top;
  const byModel = x.decision.source === "model";
  const maxShare = Math.max(...shown.map((r) => r.share ?? 0), 1e-6);
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className={HEADING}>{byModel ? "Top picks" : "Top picks by closeness of meaning (you played before the model finished)"}</h3>
        {byModel && <span className="shrink-0 text-[11px] text-muted-foreground">model liked it</span>}
      </div>
      <ol className="flex flex-col">
        {shown.map((r) => {
          const isPlayed = r.c.word === x.decision.word;
          return (
            <li key={r.c.word} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-x-2 border-b border-rule py-1.5 last:border-b-0">
              <span className="text-xs tabular-nums text-muted-foreground">{best.indexOf(r) + 1}</span>
              <span className={`truncate text-[15px] ${isPlayed ? "font-semibold text-foreground" : "text-foreground"}`}>
                {/* the word that played: an orange dot before it, as in History and the numbers table (a blank one keeps
                    the other words aligned); "played" is there for screen readers */}
                <span aria-hidden className={`mr-1.5 inline-block size-1.5 rounded-full align-middle ${isPlayed ? "bg-(--current)" : ""}`} />
                <span data-testid={isPlayed ? "played-pick" : undefined}>{r.c.word}</span>
                {isPlayed && <span className="sr-only"> (played)</span>}
              </span>
              {byModel && r.share !== null ? (
                <span className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
                  <span className="h-1 w-12 overflow-hidden rounded-full bg-rule">
                    <span className={`block h-full rounded-full ${isPlayed ? "bg-(--current)" : "bg-faint"}`} style={{ width: `${Math.max(6, (r.share / maxShare) * 100)}%` }} />
                  </span>
                  <span className="w-8 text-right">{Math.round(r.share * 100)}%</span>
                </span>
              ) : <span />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The previous word in the middle, the candidates around it: distance = how different, up = brighter, down = darker. */
function Rings({ x, rows }: { x: Explanation; rows: Row[] }) {
  const S = 380, C = S / 2, CY = C - 20, step = x.decision.step;
  const radius = (c: Candidate) => {
    if (step && c.band) {   // place within the band's ring: more similar = further in
      const [lo, hi] = BANDS[c.band];
      const inner = { close: 42, medium: 92, far: 142 }[c.band];
      return inner + (1 - (c.sim - lo) / (hi - lo)) * 40;
    }
    return 42 + Math.min(1, Math.max(0, (0.75 - c.sim) / 0.45)) * 130;
  };
  const move = (c: Candidate) => x.last ? (c.pitch + c.brightness) - (x.last.pitch + x.last.brightness) : 0;
  const dots = rows.map((r, i) => {
    const phi = Math.max(-1, Math.min(1, move(r.c) / 10)) * (Math.PI * 0.42);
    const side = i % 2 ? -1 : 1, rr = radius(r.c);
    return { r, chosen: r.c.word === x.decision.word, faded: step ? !r.inPool : false,
             cx: Math.max(30, Math.min(S - 30, C + side * rr * Math.cos(phi))),
             cy: Math.max(26, Math.min(S - 62, CY - rr * Math.sin(phi))) };
  });
  // Label the played word, then the best few, each around its dot (above, below, right or left) clear of every
  // other label, every dot, the centre word and the ring names; one that finds no room is left unlabelled, except
  // the played word and the top pick (order[0..1]: the played word first, then the best by score), which always get one.
  const prev = x.chain.at(-1) ?? "";
  const taken: Box[] = [{ l: C - textWidth(prev, 12) / 2, r: C + textWidth(prev, 12) / 2, t: CY + 5, b: CY + 20 },   // the centre word
                        { l: C - 30, r: C + 30, t: 0, b: 16 }, { l: C - 30, r: C + 30, t: S - 56, b: S - 40 }];   // brighter / darker
  if (step) for (const b of ["close", "medium", "far"] as const) {   // the ring names
    const r = { close: 62, medium: 112, far: 162 }[b], x0 = C + r * 0.71 + 4, y0 = CY - r * 0.71;
    taken.push({ l: x0, r: x0 + RING[b].length * 5.6, t: y0 - 9, b: y0 + 3 });
  }
  const order = [...dots].filter((d) => !d.faded).sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.r.total - a.r.total).slice(0, 6);
  const labels = placeLabels(order.map((d) => ({ key: d.r.c.word, x: d.cx, y: d.cy, text: d.r.c.word, fontSize: d.chosen ? 13 : 11, always: d.chosen || d === order[0] || d === order[1] })),
                             [...dots.map((d) => ({ x: d.cx, y: d.cy, r: d.chosen ? 8 : 4 })), { x: C, y: CY, r: 6 }], taken, S, S - 40);
  return (
    // in the desktop panel the picture takes whatever height is left, so the panel fits without scrolling
    <svg viewBox={`0 0 ${S} ${S - 40}`} className="block w-full h-auto lg:max-h-[max(180px,calc(100dvh-33rem))]" role="img" data-testid="rings"
         aria-label={`Words it could have played around "${x.chain.at(-1)}"; it played "${x.decision.word}"`}>
      {step && (["close", "medium", "far"] as const).map((b) => {
        const r = { close: 62, medium: 112, far: 162 }[b];
        return (
          <g key={b} opacity={b === step.band ? 1 : 0.4}>
            <circle cx={C} cy={CY} r={r} fill="none" stroke="var(--rule)" strokeDasharray="3 4" />
            <text x={C + r * 0.71 + 4} y={CY - r * 0.71} fontSize="10" fill="var(--muted-foreground)">{RING[b]}</text>
          </g>
        );
      })}
      <text x={C} y={12} textAnchor="middle" fontSize="10" fill="var(--muted-foreground)">brighter</text>
      <text x={C} y={S - 44} textAnchor="middle" fontSize="10" fill="var(--muted-foreground)">darker</text>
      {dots.map((d) => (
        <circle key={d.r.c.word} cx={d.cx} cy={d.cy} r={d.chosen ? 6 : 2.5 + (d.r.share ?? 0) * 12} opacity={d.faded ? 0.2 : 1}
                fill={d.chosen ? "var(--current)" : "var(--faint)"} stroke="var(--background)" strokeWidth={d.chosen ? 2 : 0} />
      ))}
      {dots.filter((d) => labels.has(d.r.c.word)).map((d) => (
        <text key={`l-${d.r.c.word}`} x={labels.get(d.r.c.word)!.x} y={labels.get(d.r.c.word)!.y} textAnchor={labels.get(d.r.c.word)!.anchor}
              fontSize={d.chosen ? 13 : 11} fontWeight={d.chosen ? 700 : 400}
              stroke="var(--background)" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke"
              fill={d.chosen ? "var(--foreground)" : "var(--muted-foreground)"}>{d.r.c.word}</text>
      ))}
      {/* the previous word, the last step of your tune: green, as on the line chart */}
      <circle cx={C} cy={CY} r={4} fill="var(--accent)" />
      <text x={C} y={CY + 16} textAnchor="middle" fontSize="12" fontWeight={600} fill="var(--foreground)"
            stroke="var(--background)" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">{x.chain.at(-1)}</text>
    </svg>
  );
}

function Picture({ x, rows }: { x: Explanation; rows: Row[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className={HEADING}>Where the words sit</h3>
      <Rings x={x} rows={rows} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        "{x.chain.at(-1)}" sits in the middle. Nearer means more alike, higher means brighter.
      </p>
    </section>
  );
}

function Numbers({ x, rows }: { x: Explanation; rows: Row[] }) {
  const step = x.decision.step, echo = x.decision.echo;
  const shown = rows.filter((r) => r.inPool).sort((a, b) => b.total - a.total).slice(0, 8);
  const moveOf = (c: Candidate) => x.last ? (c.pitch - x.last.pitch) + (c.brightness - x.last.brightness) : 0;
  return (
    <details className="group mt-auto border-t border-rule pt-4 text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="transition-transform duration-150 group-open:rotate-90">
          <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Show the numbers
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <p className="leading-relaxed text-muted-foreground">
          {step ? `${Math.abs(step.semitones) === 0 ? "Same key" : `${Math.abs(step.semitones)} key${Math.abs(step.semitones) > 1 ? "s" : ""} ${step.semitones > 0 ? "right" : "left"}`}, so it looked among "${RING[step.band]}" words: ${BANDS[step.band][0]}–${BANDS[step.band][1]} alike, where 1 is the same word. `
                : `This key wants a tone of ${x.decision.targetPitch.toFixed(1)} out of 9 (1 darkest, 9 brightest). `}
          {x.decision.source === "model" ? `The model took ${Math.round(x.thinkMs)} ms.` : "You played before the model had finished, so this word was picked by closeness of meaning alone."}
        </p>
        <table className="w-full text-left tabular-nums">
          <thead className="text-muted-foreground">
            <tr className="border-b border-rule">
              <th className="py-1 font-medium">Word</th><th className="py-1 font-medium">Model</th>
              <th className="py-1 font-medium">{echo ? "Same move" : step ? "Tone move" : "Tone"}</th><th className="py-1 text-right font-medium">Score</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ c, total, share }) => (
              <tr key={c.word} className={`border-b border-rule/60 last:border-b-0 ${c.word === x.decision.word ? "font-semibold" : ""}`}>
                <td className="py-1">
                  {/* the word that played: an orange dot, as everywhere else (a blank one keeps the other words aligned) */}
                  <span aria-hidden className={`mr-1.5 inline-block size-1.5 rounded-full align-middle ${c.word === x.decision.word ? "bg-(--current)" : ""}`} />
                  {c.word}
                </td>
                <td className="py-1">{share !== null ? `${(share * 100).toFixed(0)}%` : <span className="text-muted-foreground">alike {c.sim.toFixed(2)}</span>}</td>
                <td className="py-1">{echo ? `${Math.round((c.match ?? 0) * 100)}%` : step ? `${moveOf(c) > 0 ? "+" : ""}${moveOf(c)}` : c.pitch}</td>
                <td className="py-1 text-right">{total.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="leading-relaxed text-muted-foreground">
          Score = how much the model liked the word{step ? " (against the others in its group)" : ""} + {echo ? "how closely it repeats the earlier move (brightness, warmth, energy, weight and mood)" : step ? "how well its tone moves the way your melody moved" : "how well it fits the key's tone"} + the tone slider. The highest score plays.
        </p>
      </div>
    </details>
  );
}

export default function HowItWorks({ x }: { x: Explanation | null }) {
  if (!x)
    return (
      <div className="flex flex-col gap-3 text-sm leading-relaxed">
        <p className="text-[17px] font-medium leading-snug text-balance text-foreground">Each key press picks a word that follows on from the ones before.</p>
        <p className="text-muted-foreground">
          A small AI model running in your browser makes the choice; nothing is sent anywhere. Play a key to see how its word was chosen.
        </p>
      </div>
    );
  // after the first note the story speaks for itself; the intro would only push the picture down
  const rows = rowsFor(x);
  const best = rows.filter((r) => r.inPool).sort((a, b) => b.total - a.total);
  const started = x.decision.source !== "start" && x.chain.length > 0;
  return (
    <div className="flex min-h-full flex-col gap-6 text-sm text-foreground" data-testid="how-it-works">
      {x.fromTune && (
        <p className="-mb-3 text-xs font-medium text-accent" data-testid="from-tune">
          Replaying your tune: the same notes as before, new words.
        </p>
      )}
      <Story x={x} best={best} />
      {started && <Picks x={x} best={best} />}
      {started && <Picture x={x} rows={rows} />}
      <Numbers x={x} rows={rows} />
    </div>
  );
}
