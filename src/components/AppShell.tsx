import { useRef, useState, type PointerEvent } from "react";
import { Compass, ListMusic, Menu, Pause, Play, Radio, SkipForward } from "lucide-react";
import type { Episode } from "../episodes";
import { useClock } from "../playbackClock";
import { leadTitle } from "../storyCatalogue";
import { handleThumbError, ytThumb } from "../utils/thumbnail";
import { haptic } from "../haptics";

// The touch "app shell": a bottom tab bar and a mini player that follows you
// through Browse, Queue and More. The Radio tab is the full-screen player.

export type ShellTab = "radio" | "browse" | "queue" | "more";

const TABS: { id: ShellTab; label: string; Icon: typeof Radio }[] = [
  { id: "radio", label: "Radio", Icon: Radio },
  { id: "browse", label: "Browse", Icon: Compass },
  { id: "queue", label: "Queue", Icon: ListMusic },
  { id: "more", label: "More", Icon: Menu },
];

interface TabBarProps {
  tab: ShellTab;
  queueCount: number;
  onSelect: (tab: ShellTab) => void;
}

export function TabBar({ tab, queueCount, onSelect }: TabBarProps) {
  return (
    <nav className="tab-bar" aria-label="Sections">
      {TABS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className={tab === id ? "active" : ""}
          aria-current={tab === id ? "page" : undefined}
          onClick={() => {
            if (tab !== id) haptic();
            onSelect(id);
          }}
        >
          <span className="tab-icon">
            <Icon size={21} strokeWidth={tab === id ? 2.3 : 1.8} />
            {id === "queue" && queueCount > 0 && <em>{queueCount > 99 ? "99+" : queueCount}</em>}
          </span>
          <span className="tab-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}

interface MiniPlayerProps {
  episode?: Episode;
  isPlaying: boolean;
  disabled: boolean;
  fallbackDuration: number;
  onOpen: () => void;
  onToggle: () => void;
  onNext: () => void;
  onPrev: () => void;
}

const SWIPE_PX = 64;

/** Tap to open the player; swipe left or right to skip between stories. */
export function MiniPlayer({ episode, isPlaying, disabled, fallbackDuration, onOpen, onToggle, onNext, onPrev }: MiniPlayerProps) {
  const progress = useClock((clock) => {
    const duration = clock.duration || fallbackDuration;
    return duration ? Math.min(1, clock.currentTime / duration) : 0;
  });
  const [dragX, setDragX] = useState(0);
  const start = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);
  const swiped = useRef(false);

  if (!episode) return null;
  const title = leadTitle(episode);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button.mini-control")) return;
    start.current = { x: event.clientX, y: event.clientY, horizontal: null };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const origin = start.current;
    if (!origin) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (origin.horizontal === null && Math.abs(dx) + Math.abs(dy) > 8) origin.horizontal = Math.abs(dx) > Math.abs(dy);
    if (origin.horizontal) setDragX(dx);
  };
  const onPointerUp = () => {
    const origin = start.current;
    start.current = null;
    if (!origin) return;
    swiped.current = Boolean(origin.horizontal);
    if (origin.horizontal && Math.abs(dragX) > SWIPE_PX) {
      haptic();
      if (dragX < 0) onNext();
      else onPrev();
    }
    setDragX(0);
  };

  return (
    <div
      className="mini-player"
      role="group"
      aria-label="Now playing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { start.current = null; setDragX(0); }}
      style={dragX ? { transform: `translateX(${dragX * 0.6}px)`, transition: "none" } : undefined}
    >
      <span className="mini-progress" style={{ transform: `scaleX(${progress})` }} />
      <button type="button" className="mini-copy" onClick={() => { if (swiped.current) swiped.current = false; else onOpen(); }} aria-label={`Open player: ${title.main}`}>
        <img src={ytThumb(episode.id)} onError={(event) => handleThumbError(event, episode.id)} alt="" />
        <span className="mini-text">
        <strong className={title.bengaliLeads ? "bengali" : ""}>{title.main}</strong>
        <span>{[episode.writer, episode.partCount > 1 ? `Part ${episode.part}/${episode.partCount}` : episode.programme].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
      <button
        type="button"
        className="mini-control mini-play"
        onClick={() => { haptic("medium"); onToggle(); }}
        disabled={disabled}
        aria-label={isPlaying ? "Pause" : "Play"}
      >
        {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
      </button>
      <button type="button" className="mini-control" onClick={() => { haptic(); onNext(); }} disabled={disabled} aria-label="Next story">
        <SkipForward size={19} />
      </button>
    </div>
  );
}
