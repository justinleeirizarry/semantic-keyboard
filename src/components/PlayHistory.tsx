// Every note played so far, newest first: the note, the word it played, and what the move did.
import type { PlayedNote } from "../App";

export default function PlayHistory({ history }: { history: PlayedNote[] }) {
  const recent = [...history].reverse();
  return (
    <ol className="flex w-full flex-col">
      {recent.map((item, i) => (
        // one grid per row with a fixed note column, so notes and words line up down the list.
        // Only the newest row fades in (a quick, opacity-only fade: this happens on every key press).
        <li
          key={item.timestamp}
          className={`grid grid-cols-[2.75rem_minmax(0,1fr)] sm:grid-cols-[3.5rem_minmax(0,1fr)] items-baseline py-1.5 sm:py-2
                      border-b border-rule last:border-b-0 ${i === 0 ? "animate-in fade-in-0 duration-150" : ""}`}
        >
          <span className="text-muted-foreground text-xl sm:text-2xl font-semibold tabular-nums">{item.note}</span>
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
            <span className="text-foreground font-medium text-2xl sm:text-3xl break-words">{item.word}</span>
            {item.tag && (
              <span className="text-muted-foreground text-xs whitespace-nowrap" data-testid="step-tag">{item.tag}</span>
            )}
            {item.bySimilarity && <span className="text-muted-foreground text-xs whitespace-nowrap">by similarity</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
