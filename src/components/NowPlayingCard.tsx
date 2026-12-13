import type { Episode } from "../episodes";
import { storyDisplayTitle } from "../storyCatalogue";
import { ytThumb, handleThumbError } from "../utils/thumbnail";

interface NowPlayingCardProps {
  episode?: Episode;
  isPlaying: boolean;
  contextLabel?: string;
  frequency: string;
  resumeAt?: number;
  formatTime: (seconds: number) => string;
}

export function NowPlayingCard({ episode, isPlaying, contextLabel, frequency, resumeAt = 0, formatTime }: NowPlayingCardProps) {
  const title = episode ? storyDisplayTitle(episode) : null;
  const secondary = episode
    ? [episode.writer, episode.partCount > 1 ? `Part ${episode.part} of ${episode.partCount}` : null, episode.programme ?? contextLabel].filter(Boolean).join(" · ")
    : "";

  return (
    <section className="now-playing" aria-live="polite">
      <div className="now-playing-art" aria-hidden={!episode}>
        {episode ? (
          <img
            src={ytThumb(episode.id, "max")}
            onError={(e) => handleThumbError(e, episode.id)}
            alt=""
            loading="eager"
          />
        ) : (
          <div className="now-playing-art-placeholder" />
        )}
      </div>
      <div className="now-playing-body">
        <div className={`on-air-row${isPlaying ? " live" : ""}`}>
          <span className={`on-air-dot${isPlaying ? " live" : ""}`} aria-hidden />
          {isPlaying ? "On air" : "Standing by"}
        </div>
        {episode && title ? (
          <>
            <h2 className={`now-playing-title${title.bengaliPrimary ? " bengali-primary" : ""}`}>{title.primary}</h2>
            {title.secondary && <p className="now-playing-title-bn">{title.secondary}</p>}
            {secondary && <p className="now-playing-series">{secondary}</p>}
            {resumeAt > 0 && <p className="now-playing-resume">Resumes at {formatTime(resumeAt)}</p>}
          </>
        ) : (
          <h2 className="now-playing-title">Tuning to {frequency}…</h2>
        )}
      </div>
    </section>
  );
}
