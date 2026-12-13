import { useCallback, useSyncExternalStore } from "react";

/** Live result of a CSS media query, e.g. useMediaQuery("(max-width: 1023px)"). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

// The touch "app shell" (tab bar, mini player) is used below this width;
// wider screens keep the desktop layout.
export const SHELL_QUERY = "(max-width: 1023px)";
// Below this width Browse shows one pane at a time; above it, list and detail sit side by side.
export const SINGLE_PANE_QUERY = "(max-width: 699px)";
