import { useCallback, useEffect, useState } from "react";

/**
 * Visual quality tier. "full" keeps the drifting backdrop, colour wash, grain
 * and frosted glass; "lite" drops everything a weak GPU struggles with.
 * "auto" starts from device hints, then watches the first seconds of frames
 * and steps down to lite if the device cannot keep up.
 */
export type QualitySetting = "auto" | "full" | "lite";
export type Quality = "full" | "lite";

const SETTING_KEY = "golper-asor-quality";
const DETECTED_KEY = "golper-asor-quality-detected";

const readSetting = (): QualitySetting => {
  const saved = localStorage.getItem(SETTING_KEY);
  return saved === "full" || saved === "lite" ? saved : "auto";
};

function deviceHintsLite() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return true;
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) return true;
  if (nav.hardwareConcurrency !== undefined && nav.hardwareConcurrency <= 2) return true;
  return matchMedia("(prefers-reduced-transparency: reduce)").matches;
}

/** Median frame time over a short window, in milliseconds. */
function sampleFrames(durationMs: number) {
  return new Promise<number>((resolve) => {
    const frames: number[] = [];
    let last = performance.now();
    const end = last + durationMs;
    const step = (now: number) => {
      frames.push(now - last);
      last = now;
      if (now < end) requestAnimationFrame(step);
      else resolve(frames.sort((a, b) => a - b)[Math.floor(frames.length / 2)] ?? 0);
    };
    requestAnimationFrame(step);
  });
}

/**
 * @param active true while something is on air: the probe only means anything
 * while the screen is actually animating, so it waits for playback.
 */
export function useQuality(active: boolean) {
  const [setting, setSetting] = useState<QualitySetting>(readSetting);
  const [detected, setDetected] = useState<Quality>(() =>
    localStorage.getItem(DETECTED_KEY) === "lite" || deviceHintsLite() ? "lite" : "full",
  );
  const quality: Quality = setting === "auto" ? detected : setting;

  useEffect(() => {
    document.documentElement.classList.toggle("quality-lite", quality === "lite");
  }, [quality]);

  // Probe once per visit, a few seconds into playback, while at full quality.
  const [probed, setProbed] = useState(false);
  useEffect(() => {
    if (!active || probed || setting !== "auto" || detected !== "full") return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (document.visibilityState !== "visible") return; // hidden tabs are throttled
      const median = await sampleFrames(2500);
      if (cancelled || document.visibilityState !== "visible") return;
      setProbed(true);
      if (median > 24) {
        localStorage.setItem(DETECTED_KEY, "lite");
        setDetected("lite");
      }
    }, 4000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, detected, probed, setting]);

  const choose = useCallback((next: QualitySetting) => {
    if (next === "auto") {
      localStorage.removeItem(SETTING_KEY);
      localStorage.removeItem(DETECTED_KEY);
      setDetected(deviceHintsLite() ? "lite" : "full");
    } else {
      localStorage.setItem(SETTING_KEY, next);
    }
    setSetting(next);
  }, []);

  /** auto → full → lite → auto */
  const cycle = useCallback(() => {
    choose(setting === "auto" ? "full" : setting === "full" ? "lite" : "auto");
  }, [choose, setting]);

  return { quality, setting, cycle, choose };
}
