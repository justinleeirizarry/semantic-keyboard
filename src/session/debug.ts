// Session state exposed on `window.__pt1` for the end-to-end tests.
import type { Candidate, Decision } from "../engine/brain";

export interface StepInfo { seq: number; source: string; candidates: Candidate[]; ms: number }

declare global {
  interface Window {
    __pt1?: { chain: string[]; seq: number; decisions: Record<number, Decision>; lastDecision?: Decision; step?: StepInfo;
              status: { lexicon: boolean; model: boolean } };
  }
}

export const debug = () => (window.__pt1 ??= { chain: [], seq: 0, decisions: {}, status: { lexicon: false, model: false } });
