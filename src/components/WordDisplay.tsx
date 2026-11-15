// The stage: the word you just played, as the one big thing on the page, with a small line above it saying which
// note it was and what your move did. The current mode's rule only shows when it's needed: before the first note,
// and in the small line right after you switch between Melody and Pitch (until the next note).
import type { ReactNode } from "react";
import type { PlayedNote } from "../session/session";
import type { Alternative } from "../engine/brain";

const pct = (chance: number) => (chance < 0.005 ? "<1%" : `${Math.round(chance * 100)}%`);
const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

// one size for the word and its placeholder, stepping down on short windows so the chart still fits above the keyboard
const WORD = "text-5xl sm:text-7xl lg:text-8xl xl:text-9xl [@media(min-height:761px)_and_(max-height:900px)]:lg:text-8xl " +
             "[@media(max-height:760px)]:lg:text-6xl font-bold tracking-[-0.04em] leading-[1.15]";

// while the page is scrolled the stage sticks to the top: keep it small there so the history stays readable
const COMPACT = "text-3xl sm:text-4xl font-bold tracking-[-0.03em] leading-[1.15]";

interface Props {
  current: PlayedNote | null;
  compact?: boolean;
  modeName: string;    // "Melody" or "Pitch"
  modeText: string;    // that mode's rule, in plain words
  showMode: boolean;   // the mode was just switched
  choices?: Alternative[];   // after Select: the key's likeliest words, to show which one is playing
  beside?: ReactNode;        // shown just right of the word, on its baseline (wide screens, not when compact)
}

export default function WordDisplay({ current, compact = false, modeName, modeText, showMode, choices, beside }: Props) {
  const size = compact ? COMPACT : WORD;

  if (!current)
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="max-w-[60ch] text-sm leading-relaxed text-muted-foreground text-balance" data-testid="mapping">{modeText}</p>
        <div className={`${size} text-muted-foreground/60`} aria-hidden>press any key</div>
        <p className="text-xs text-muted-foreground">
          <span className="[@media(hover:none)]:hidden">Click the keys, or play with the A S D F … row of your keyboard</span>
          <span className="hidden [@media(hover:none)]:inline">Tap the keys to play</span>
        </p>
      </div>
    );

  const chosen = current.choice !== undefined && choices?.[current.choice];
  const facts = [current.tag, chosen && `${ordinal(current.choice! + 1)} choice · ${pct(chosen.chance)}`,
                 current.bySimilarity && "meaning only"].filter(Boolean);
  // the small line under the word (above it in the compact sticky bar): which note, what the move did, or right
  // after a switch, the new mode's rule. Under the word, so the word itself never moves when this line changes.
  const caption = (
    <p className="flex min-h-5 max-w-[60ch] flex-wrap items-baseline justify-center gap-x-2 text-sm text-muted-foreground text-balance">
      {showMode && !compact ? (
        <>
          <span className="font-semibold text-foreground">Now in {modeName}.</span>
          <span data-testid="mapping">{modeText}</span>
        </>
      ) : (
        <>
          <span className="font-semibold text-foreground tabular-nums">{current.note}</span>
          {facts.length > 0 && (
            <span title={current.bySimilarity
              ? "meaning only: you played before the model had finished, so this word was picked by closeness of meaning alone" : undefined}>
              {/* a repeated move ("repeats X → Y") in green, as in History and on the meaning map */}
              {facts.flatMap((f) => String(f).split(" · ")).map((part, k) => (
                <span key={k}>{k > 0 && " · "}<span className={part.startsWith("repeats") ? "text-accent font-medium" : undefined}>{part}</span></span>
              ))}
            </span>
          )}
        </>
      )}
    </p>
  );
  return (
    <div className="flex flex-col items-center gap-1 text-center min-w-0">
      {compact && caption}
      {/* truncate clips to the line box, and the tight leading leaves no room for g/j/p/q/y: pad the box down, then
          take the space back so the layout doesn't move */}
      {/* wide screens with something beside the word: three columns (empty | word | beside), baseline-aligned, so the
          word stays centred and the extra sits on the word's baseline just right of it */}
      <div className={`${size} max-w-full ${beside && !compact ? "lg:grid lg:w-full lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-baseline" : ""}`}>
        {beside && !compact && <span className="hidden lg:block" aria-hidden />}
        <div className="truncate pb-[0.14em] -mb-[0.14em] text-foreground" data-testid="word">{current.word}</div>
        {beside && !compact && (
          <div className="hidden lg:block justify-self-start pl-[0.25em] whitespace-nowrap text-left font-normal tracking-normal leading-normal">
            {beside}
          </div>
        )}
      </div>
      {!compact && <div className="mt-1">{caption}</div>}
      {choices && !compact && (
        // Select steps through these: the key's likeliest words and how likely each was to play
        <ol className="flex max-w-[70ch] flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground" data-testid="choices"
            aria-label="This key's likeliest words">
          {choices.map((c) => (
            <li key={c.word} className={c.word === current.word ? "font-semibold text-foreground" : undefined}>
              {c.word} <span className="tabular-nums text-xs">{pct(c.chance)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
