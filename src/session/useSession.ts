// React binding for Session: one per page, plus the state the page renders.
import { useEffect, useState } from "react";
import type { Mapping } from "../engine/brain";
import type { Explanation } from "../components/HowItWorks";
import type { MapPoint } from "../components/WordMap";
import type { Sliders } from "../components/Keyboard";
import { Session, type PlayedNote } from "./session";

const MODEL_BASE = import.meta.env.VITE_MODEL_BASE ?? "/model/";

export function useSession() {
  const [status, setStatus] = useState({ lexicon: false, model: false, error: "" });
  const [dims, setDims] = useState<string[] | null>(null);
  const [history, setHistory] = useState<PlayedNote[]>([]);
  const [contour, setContour] = useState<MapPoint[]>([]);
  const [lastKey, setLastKey] = useState<number | null>(null);
  const [explain, setExplain] = useState<Explanation | null>(null);
  const [showChoices, setShowChoices] = useState(false);
  const [modeJustChanged, setModeJustChanged] = useState(false);   // until the next note

  const [session] = useState(() => new Session({
    ready: (part, d) => { setStatus((s) => ({ ...s, [part]: true })); if (d) setDims(d); },
    error: (message) => setStatus((s) => ({ ...s, error: message })),
    history: setHistory,
    contour: setContour,
    lastKey: setLastKey,
    explain: setExplain,
    showChoices: setShowChoices,
    modeChanged: setModeJustChanged,
  }));
  const [sliders, setSlidersState] = useState<Sliders>(session.sliders);
  const [mapping, setMappingState] = useState<Mapping>(session.mapping);

  useEffect(() => session.attach(new Worker(new URL("../engine/engine.worker.ts", import.meta.url), { type: "module" }), MODEL_BASE),
            [session]);

  const setSliders = (s: Sliders) => { setSlidersState(s); session.setSliders(s); };
  const setMapping = (m: Mapping) => { session.setMapping(m); setMappingState(m); };

  return { session, status, dims, history, contour, lastKey, explain, showChoices, modeJustChanged,
           sliders, setSliders, mapping, setMapping };
}
