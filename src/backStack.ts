import { useEffect, useRef } from "react";

// Back-button layers. Each open layer (a tab other than Radio, a drilled-in
// page, a sheet) pushes one history entry, so the Android back key, the
// browser's back button and the iOS back swipe close the topmost layer
// instead of leaving the site. Closing a layer from the UI pops its entry.

interface Layer {
  close: () => void;
}

const stack: Layer[] = [];
let ignorePops = 0;
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("popstate", () => {
    if (ignorePops > 0) {
      ignorePops -= 1;
      return;
    }
    stack.pop()?.close();
  });
}

/** While `open`, a back navigation calls `onBack` (which should make `open` false). */
export function useBackLayer(open: boolean, onBack: () => void) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!open) return;
    listen();
    const layer: Layer = { close: () => onBackRef.current() };
    stack.push(layer);
    window.history.pushState({ golperLayer: stack.length }, "");
    return () => {
      const index = stack.indexOf(layer);
      if (index < 0) return; // already popped by a back navigation
      stack.splice(index, 1);
      ignorePops += 1;
      window.history.back();
    };
  }, [open]);
}
