import { useCallback, useEffect, useState } from "react";

// "Add to home screen": Chromium browsers hand us a prompt event to trigger
// later; iOS Safari has no prompt, so we explain the Share-menu route instead.

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallState = "installed" | "available" | "ios" | "unsupported";

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    listeners.forEach((notify) => notify());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((notify) => notify());
  });
}

const currentState = (): InstallState => {
  if (isStandalone()) return "installed";
  if (deferred) return "available";
  if (isIos()) return "ios";
  return "unsupported";
};

export function useInstallPrompt() {
  const [state, setState] = useState<InstallState>(currentState);
  useEffect(() => {
    const update = () => setState(currentState());
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    setState(currentState());
  }, []);

  return { state, install };
}

/** True when running as an installed app (home-screen icon). */
export const runningStandalone = isStandalone;
