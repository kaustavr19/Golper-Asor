import { useCallback, useEffect, useRef, useState } from "react";

export type SleepMode = "off" | "story" | 15 | 30 | 60;
const ORDER: SleepMode[] = ["off", 15, 30, 60, "story"];
const FADE_MS = 20000;

interface SleepTimerOptions {
  fadeOutAndPause: (ms: number) => Promise<void>;
  setStopAfterStory: (onStop: (() => void) | null) => void;
  onSleep: (fadeMs: number) => void; // e.g. fade the rain with the story
}

/** Stop after N minutes (fading out over 20 s) or at the end of the current story. */
export function useSleepTimer({ fadeOutAndPause, setStopAfterStory, onSleep }: SleepTimerOptions) {
  const [mode, setMode] = useState<SleepMode>("off");
  const [remainingMs, setRemainingMs] = useState(0);
  const deadlineRef = useRef(0);
  const onSleepRef = useRef(onSleep);
  onSleepRef.current = onSleep;

  useEffect(() => {
    if (mode === "story") {
      setStopAfterStory(() => {
        onSleepRef.current(4000);
        setMode("off");
      });
      return () => setStopAfterStory(null);
    }
    if (mode === "off") return;
    deadlineRef.current = Date.now() + mode * 60_000;
    setRemainingMs(mode * 60_000);
    const timer = window.setInterval(() => {
      const left = deadlineRef.current - Date.now();
      setRemainingMs(Math.max(0, left));
      if (left > 0) return;
      window.clearInterval(timer);
      onSleepRef.current(FADE_MS);
      void fadeOutAndPause(FADE_MS);
      setMode("off");
    }, 1000);
    return () => window.clearInterval(timer);
  }, [fadeOutAndPause, mode, setStopAfterStory]);

  const cycle = useCallback(() => setMode((current) => ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]), []);

  return { mode, remainingMs, cycle, set: setMode };
}
