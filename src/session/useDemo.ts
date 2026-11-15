// Demo: the idea in nine notes, a note per beat at the current tempo (Down / Up change the tempo).
import { useCallback, useRef } from "react";

// Small steps stay close, a leap jumps away, a falling run darkens, a leap down lands somewhere new. White-key indices.
const DEMO = [4, 4, 5, 4, 12, 11, 10, 9, 1];
export const TEMPO = { min: 60, max: 180, step: 10, start: 100 };   // beats per minute

export function useDemo() {
  const run = useRef(0);   // bumping this cancels a playing demo
  const tempo = useRef(TEMPO.start);

  const cancel = useCallback(() => { run.current++; }, []);

  /** Start over and play the phrase; stops as soon as anything else cancels it. */
  const play = useCallback(async (clear: () => void, press: (key: number) => void) => {
    const mine = ++run.current;
    clear();
    for (const [i, k] of DEMO.entries()) {
      if (i > 0) {
        const t0 = performance.now();
        while (performance.now() - t0 < 60000 / tempo.current) {
          await new Promise((r) => setTimeout(r, 20));
          if (run.current !== mine) return;
        }
      }
      if (run.current !== mine) return;
      press(k);
    }
  }, []);

  /** Change the tempo by `by` beats per minute, within limits; returns the new tempo. */
  const changeTempo = useCallback((by: number) => {
    tempo.current = Math.min(TEMPO.max, Math.max(TEMPO.min, tempo.current + by));
    return tempo.current;
  }, []);

  return { cancel, play, changeTempo };
}
