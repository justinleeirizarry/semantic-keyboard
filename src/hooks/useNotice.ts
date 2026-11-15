// A message beside the status (recording, replay, tempo). A passing one clears itself after NOTICE_MS.
import { useCallback, useRef, useState } from "react";

const NOTICE_MS = 2500;

export type Say = (text: string | null, passing?: boolean) => void;

export function useNotice(): [string | null, Say] {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback<Say>((text, passing = false) => {
    if (timer.current) clearTimeout(timer.current);
    setNotice(text);
    if (passing) timer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  return [notice, say];
}
