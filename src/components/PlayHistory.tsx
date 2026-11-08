
import { gsap } from "gsap";
import { useEffect, useRef } from "react";

interface PlayedNote {
  note: string;
  word: string;
  timestamp: number;
  tag?: string;      // the step that chose the word (Melody) or the key's register (Pitch)
}

interface PlayHistoryProps {
  history: PlayedNote[];
  currentNote: string | null;
}

export default function PlayHistory({ history }: PlayHistoryProps) {
  const recentHistory = [...history].reverse();
  const historyItemsRef = useRef<HTMLDivElement>(null);
  const prevLengthRef = useRef(0);

  // Animate only the new item when history changes
  useEffect(() => {
    if (
      historyItemsRef.current &&
      recentHistory.length > prevLengthRef.current
    ) {
      const newItem = historyItemsRef.current.children[0]; // First child is newest (reversed)
      if (newItem) {
        gsap.fromTo(
          newItem,
          { opacity: 0, y: -10 },
          {
            opacity: 1,
            y: 0,
            duration: 0.3,
            ease: "power2.out",
          },
        );
      }
    }
    prevLengthRef.current = recentHistory.length;
  }, [recentHistory.length]);

  return (
    <div className="flex flex-col">
      <div className="space-y-2 md:space-y-3 pb-2 md:pb-4">
        {recentHistory.length === 0 ? (
          <p className="text-neutral-400 text-xs sm:text-sm text-center">
            Play a key to start...
          </p>
        ) : (
          <div ref={historyItemsRef}>
            {recentHistory.map((item) => (
              <div
                key={item.timestamp}
                className="flex items-center gap-2 sm:gap-3 text-sm py-1.5 sm:py-2"
              >
                <span className="font-mono text-muted-foreground text-3xl font-medium flex-shrink-0">
                  {item.note}
                </span>
                <span className="text-muted-foreground">→</span>
                <span className="text-foreground font-medium text-3xl">
                  {item.word}
                </span>
                {item.tag && (
                  <span className="text-muted-foreground text-xs whitespace-nowrap self-center" data-testid="step-tag">
                    {item.tag}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
