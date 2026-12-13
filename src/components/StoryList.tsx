import { Check, ListPlus } from "lucide-react";
import { useEffect, useState, memo } from "react";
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
              <div className={`episode-row-wrap${active ? " active" : ""}`}>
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
              </div>
            </li>
          );
        })}
      </ul>
      {stories.length > limit && (
        <button type="button" className="story-list-more" onClick={() => setLimit((value) => value + PAGE_SIZE)}>
          Show more · {stories.length - limit} left
        </button>
      )}
      {!stories.length && <div className="episode-search-empty">{emptyMessage}</div>}
    </section>
  );
});
