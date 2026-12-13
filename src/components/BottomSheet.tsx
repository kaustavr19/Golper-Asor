import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBackLayer } from "../backStack";

// A native-style bottom sheet: slides up over a dimmed scrim, closes on a tap
// outside, the back button, or a downward drag on its handle or header.

interface BottomSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

const DISMISS_PX = 90;

export function BottomSheet({ open, title, onClose, children }: BottomSheetProps) {
  useBackLayer(open, onClose);
  const [dragY, setDragY] = useState(0);
  const start = useRef<number | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    start.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current === null) return;
    setDragY(Math.max(0, event.clientY - start.current));
  };
  const onPointerUp = () => {
    if (start.current === null) return;
    start.current = null;
    if (dragY > DISMISS_PX) onClose();
    setDragY(0);
  };

  if (!open) return null;
  // Rendered at the app root so it sits above the mini player and tab bar
  // (and still inherits the channel accent colour).
  return createPortal(
    <div className="sheet-layer" role="presentation">
      <button type="button" className="sheet-scrim" aria-label={`Close ${title}`} onClick={onClose} />
      <section
        className={`bottom-sheet${dragY ? " dragging" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        <div
          className="sheet-grab"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span className="sheet-handle" />
          <h2>{title}</h2>
        </div>
        <div className="sheet-body">{children}</div>
      </section>
    </div>,
    document.querySelector(".app") ?? document.body,
  );
}
