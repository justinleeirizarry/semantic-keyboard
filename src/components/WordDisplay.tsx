// The stage: the word you just played, as the one big thing on the page, with a small line above it saying which
// note it was and what your move did. Before the first note it invites you to play.
import type { PlayedNote } from "../App";

// one size for the word and its placeholder, stepping down on short windows so the chart still fits above the keyboard
const WORD = "text-5xl sm:text-7xl lg:text-8xl xl:text-9xl [@media(min-height:761px)_and_(max-height:900px)]:lg:text-8xl " +
             "[@media(max-height:760px)]:lg:text-6xl font-bold tracking-[-0.04em] leading-[1.15]";

// while the page is scrolled the stage sticks to the top: keep it small there so the history stays readable
const COMPACT = "text-3xl sm:text-4xl font-bold tracking-[-0.03em] leading-[1.15]";

export default function WordDisplay({ current, compact = false }: { current: PlayedNote | null; compact?: boolean }) {
  const size = compact ? COMPACT : WORD;
  const facts = current ? [current.tag, current.bySimilarity && "picked by similarity while the model was still thinking"].filter(Boolean) : [];
  return (
    <div className="flex flex-col items-center gap-1 text-center min-w-0">
      <p className="flex min-h-5 flex-wrap items-baseline justify-center gap-x-2 text-sm text-muted-foreground">
        {current ? (
          <>
            <span className="font-semibold text-foreground tabular-nums">{current.note}</span>
            {facts.length > 0 && <span>{facts.join(" · ")}</span>}
          </>
        ) : (
          <>
            <span className="[@media(hover:none)]:hidden">Click the keys, or play with the A S D F … row of your keyboard</span>
            <span className="hidden [@media(hover:none)]:inline">Tap the keys to play</span>
          </>
        )}
      </p>
      {current ? (
        <div className={`${size} max-w-full truncate text-foreground`} data-testid="word">{current.word}</div>
      ) : (
        <div className={`${size} text-muted-foreground/60`} aria-hidden>press any key</div>
      )}
    </div>
  );
}
