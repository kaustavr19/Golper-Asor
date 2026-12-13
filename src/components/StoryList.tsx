import { Check, ListPlus } from "lucide-react";
import { useEffect, useRef, useState, memo, type ReactNode, type TouchEvent } from "react";
import { haptic } from "../haptics";
import { GENRE_LABELS, formatRuntime, storyDisplayTitle, type CatalogueStory } from "../storyCatalogue";
import { ytThumb, handleThumbError } from "../utils/thumbnail";

interface StoryListProps {
  stationCode: string;
  stories: CatalogueStory[];
  currentStoryId?: string;
  emptyMessage: string;
  onSelect: (story: CatalogueStory) => void;
  onAdd?: (story: CatalogueStory) => void;
  isQueued?: (story: CatalogueStory) => boolean;
}

// Long lists render in pages so a 600-story programme opens instantly.
const PAGE_SIZE = 80;

export const StoryList = memo(function StoryList({ stationCode, stories, currentStoryId, emptyMessage, onSelect, onAdd, isQueued }: StoryListProps) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  useEffect(() => setLimit(PAGE_SIZE), [stories]);
  const visible = stories.slice(0, limit);
  // Scrolling near the end loads the next page, like a native list.
  const moreRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = moreRef.current;
    if (!button || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setLimit((value) => value + PAGE_SIZE);
    }, { root: scrollParent(button), rootMargin: "600px 0px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [limit, stories]);

  return (
    <section className="episode-section">
      <div className="episode-divider">stories</div>
      <ul className="episode-list">
        {visible.map((story, index) => {
          const title = storyDisplayTitle(story);
          const active = story.id === currentStoryId;
          const queued = isQueued?.(story) ?? false;
          const meta = [
            story.writerNames.join(", "),
            story.adapterNames.length ? `adapted by ${story.adapterNames.join(", ")}` : "",
            story.genres.slice(0, 2).map((genre) => GENRE_LABELS[genre].en).join(" · "),
            story.parts.length > 1 ? `${story.parts.length} parts` : "",
          ].filter(Boolean).join("  ·  ");
          return (
            <li key={story.id}>
              <SwipeToQueue enabled={Boolean(onAdd) && !queued} onQueue={() => onAdd?.(story)} className={`episode-row-wrap${active ? " active" : ""}`}>
                <button
                  type="button"
                  className={`episode-row${active ? " active" : ""}`}
                  onClick={() => onSelect(story)}
                  aria-current={active ? "true" : undefined}
                >
                  <span className="episode-index">{stationCode}-{String(index + 1).padStart(3, "0")}</span>
                  <span className="episode-thumb">
                    <img src={ytThumb(story.parts[0].videoId)} onError={(e) => handleThumbError(e, story.parts[0].videoId)} alt="" loading="lazy" />
                  </span>
                  <span className="episode-titles">
                    <span className={`episode-title-en${title.bengaliPrimary ? " bengali-primary" : ""}`}>{title.primary}</span>
                    {title.secondary && <span className="episode-title-bn">{title.secondary}</span>}
                    {meta && <span className="story-meta">{meta}</span>}
                  </span>
                  <span className="episode-duration">{formatRuntime(story.totalDurationSec)}</span>
                </button>
                {onAdd && (
                  <button
                    type="button"
                    className={`episode-queue-add${queued ? " queued" : ""}`}
                    onClick={() => onAdd(story)}
                    disabled={queued}
                    aria-label={queued ? `${title.primary} is already queued` : `Add ${title.primary} to queue`}
                    title={queued ? "Already queued" : "Add to queue"}
                  >
                    {queued ? <Check size={14} /> : <ListPlus size={14} />}
                  </button>
                )}
              </SwipeToQueue>
            </li>
          );
        })}
      </ul>
      {stories.length > limit && (
        <button ref={moreRef} type="button" className="story-list-more" onClick={() => setLimit((value) => value + PAGE_SIZE)}>
          Show more · {stories.length - limit} left
        </button>
      )}
      {!stories.length && <div className="episode-search-empty">{emptyMessage}</div>}
    </section>
  );
});

const SWIPE_QUEUE_PX = 76;

// The nearest scrolling ancestor, so "load more" triggers inside scrolling pages and panels.
function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

// Swipe a story row left to add it to the queue (touch screens).
function SwipeToQueue({ enabled, onQueue, className, children }: { enabled: boolean; onQueue: () => void; className: string; children: ReactNode }) {
  const [offset, setOffset] = useState(0);
  const start = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);

  const onTouchStart = (event: TouchEvent) => {
    if (!enabled) return;
    const touch = event.touches[0];
    start.current = { x: touch.clientX, y: touch.clientY, horizontal: null };
  };
  const onTouchMove = (event: TouchEvent) => {
    const origin = start.current;
    if (!origin) return;
    const touch = event.touches[0];
    const dx = touch.clientX - origin.x;
    const dy = touch.clientY - origin.y;
    if (origin.horizontal === null && Math.abs(dx) + Math.abs(dy) > 10) origin.horizontal = Math.abs(dx) > Math.abs(dy) * 1.3;
    if (origin.horizontal) setOffset(Math.max(-110, Math.min(0, dx)));
  };
  const onTouchEnd = () => {
    if (start.current?.horizontal && offset <= -SWIPE_QUEUE_PX) {
      haptic("medium");
      onQueue();
    }
    start.current = null;
    setOffset(0);
  };

  return (
    <div
      className={`${className}${offset ? " swiping" : ""}${offset <= -SWIPE_QUEUE_PX ? " swipe-armed" : ""}`}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      style={offset ? { transform: `translateX(${offset}px)` } : undefined}
    >
      {children}
      {offset < 0 && <span className="swipe-queue-hint" aria-hidden="true"><ListPlus size={16} /> Queue</span>}
    </div>
  );
}
