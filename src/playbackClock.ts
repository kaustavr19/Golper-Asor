import { useSyncExternalStore } from "react";

/**
 * The playback position lives outside React state so it can update a few
 * times a second without re-rendering the whole app. Components read only
 * the slice they need with useClock(selector); a component re-renders only
 * when that slice changes.
 */
export interface ClockState {
  currentTime: number;
  duration: number;
}

let clock: ClockState = { currentTime: 0, duration: 0 };
const listeners = new Set<() => void>();

export const playbackClock = {
  get: () => clock,
  set(next: Partial<ClockState>) {
    const merged = { ...clock, ...next };
    if (merged.currentTime === clock.currentTime && merged.duration === clock.duration) return;
    clock = merged;
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Subscribe to a primitive slice of the clock (a number, string or boolean). */
export function useClock<T extends number | string | boolean>(selector: (state: ClockState) => T): T {
  return useSyncExternalStore(playbackClock.subscribe, () => selector(clock));
}

export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60).toString().padStart(2, "0");
  return hours ? `${hours}:${String(mins).padStart(2, "0")}:${secs}` : `${mins}:${secs}`;
}
