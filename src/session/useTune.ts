// Memory and One Key: a recorded tune (key indices) that One Key replays a note per tap, with new words.
import { useCallback, useRef, useState } from "react";
import type { Say } from "../hooks/useNotice";

const TUNE_MAX = 32;   // notes Memory can hold

export function useTune(say: Say) {
  const tune = useRef<number[]>([]);
  const replayAt = useRef(0);              // the next note One Key will play
  const recordingNow = useRef(false);
  const [recording, setRecording] = useState(false);
  const [length, setLength] = useState(0);

  const stop = useCallback(() => {
    recordingNow.current = false;
    setRecording(false);
    replayAt.current = 0;
    const n = tune.current.length;
    say(n ? `tune saved · ${n} notes · tap One Key to play it` : "nothing recorded", !n);
  }, [say]);

  /** Add a played key to the tune if recording; false when not recording. */
  const record = useCallback((key: number) => {
    if (!recordingNow.current) return false;
    tune.current.push(key);
    setLength(tune.current.length);
    if (tune.current.length >= TUNE_MAX) stop();
    return true;
  }, [stop]);

  /** Memory: start recording a tune, or stop and keep it. */
  const toggle = useCallback(() => {
    if (recordingNow.current) return stop();
    tune.current = [];
    setLength(0);
    recordingNow.current = true;
    setRecording(true);
    say(null);
  }, [stop, say]);

  /** One Key: the tune's next note (and the one after it), or null when nothing is recorded. */
  const next = useCallback(() => {
    if (recordingNow.current) stop();
    const t = tune.current;
    if (!t.length) return null;
    const i = replayAt.current % t.length;
    replayAt.current = i + 1;
    return { key: t[i], following: t[(i + 1) % t.length], index: i, length: t.length };
  }, [stop]);

  /** Delete while recording also drops the tune's last note. */
  const dropLast = useCallback(() => {
    if (recordingNow.current && tune.current.length) { tune.current.pop(); setLength(tune.current.length); }
  }, []);

  const reset = useCallback(() => {
    tune.current = [];
    setLength(0);
    recordingNow.current = false;
    setRecording(false);
    replayAt.current = 0;
  }, []);

  return { recording, length, record, toggle, next, dropLast, reset };
}
