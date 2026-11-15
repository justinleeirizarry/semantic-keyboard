// Whether the window is phone-width (the charts draw a narrower, simpler version there).
import { useEffect, useState } from "react";

const QUERY = "(max-width: 640px)";

export function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(QUERY).matches);
  useEffect(() => {
    const m = window.matchMedia(QUERY), on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}
