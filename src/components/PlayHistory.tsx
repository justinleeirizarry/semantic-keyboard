// Every note played so far, newest first: the note, the word it played, and what the move did.
import type { PlayedNote } from "../session/session";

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
          <span className="relative text-muted-foreground text-xl sm:text-2xl font-semibold tabular-nums">
            {/* the word just played: an orange dot, as on the charts */}
            {i === 0 && <span aria-hidden className="absolute -left-4 top-1/2 size-2 -translate-y-1/2 rounded-full bg-(--current)" />}
            {item.note}
          </span>
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
            <span className={`font-medium text-2xl sm:text-3xl break-words ${i === 0 ? "text-(--current)" : "text-foreground"}`}>{item.word}</span>
            {item.tag && (
              <span className="text-muted-foreground text-xs whitespace-nowrap" data-testid="step-tag">
                {/* a repeated move ("repeats X → Y") in green, like the repeated-move lines on the meaning map */}
                {item.tag.split(" · ").map((part, k) => (
                  <span key={k}>{k > 0 && " · "}<span className={part.startsWith("repeats") ? "text-accent font-medium" : undefined}>{part}</span></span>
                ))}
              </span>
            )}
            {item.bySimilarity && <span className="text-muted-foreground text-xs whitespace-nowrap">meaning only</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
