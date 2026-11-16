// Demo: nine notes, one per beat at the current tempo.
import { useCallback, useRef } from "react";

// White-key indices: small steps, a leap, a falling run, a leap down.
const DEMO = [7, 7, 8, 7, 15, 14, 13, 12, 4];
export const TEMPO = { min: 60, max: 180, step: 10, start: 100 };   // beats per minute

export function useDemo() {
  const run = useRef(0);   // bumping this cancels a playing demo
  const tempo = useRef(TEMPO.start);

  const cancel = useCallback(() => { run.current++; }, []);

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

  const changeTempo = useCallback((by: number) => {
    tempo.current = Math.min(TEMPO.max, Math.max(TEMPO.min, tempo.current + by));
    return tempo.current;
  }, []);

  return { cancel, play, changeTempo };
}
