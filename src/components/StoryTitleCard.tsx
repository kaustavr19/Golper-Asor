import { useEffect, useRef, useState } from "react";
import type { Episode } from "../episodes";
import { leadTitle } from "../storyCatalogue";

interface StoryTitleCardProps {
  episode?: Episode;
  isPlaying: boolean;
  suppressed: boolean; // an overlay is open
}

const HOLD_MS = 5200;

/** An opening title, letterboxed, the first time each story (or part) goes on air. */
export function StoryTitleCard({ episode, isPlaying, suppressed }: StoryTitleCardProps) {
  const shownRef = useRef<string | null>(null);
  const [card, setCard] = useState<Episode | null>(null);
  const [leaving, setLeaving] = useState(false);
  const key = episode ? `${episode.storyId}:${episode.part}` : null;

  useEffect(() => {
    if (!episode || !key || !isPlaying || suppressed || shownRef.current === key) return;
    shownRef.current = key;
    setLeaving(false);
    setCard(episode);
  }, [episode, isPlaying, key, suppressed]);

  // Timers belong to the card on screen, so playback state flickering
  // (buffering, playing) cannot cancel them.
  useEffect(() => {
    if (!card) return;
    const leave = window.setTimeout(() => setLeaving(true), HOLD_MS);
    return () => window.clearTimeout(leave);
  }, [card]);

  useEffect(() => {
    if (!leaving) return;
    const clear = window.setTimeout(() => setCard(null), 1400);
    return () => window.clearTimeout(clear);
  }, [leaving]);

  useEffect(() => {
    if (suppressed) setCard(null);
  }, [suppressed]);

  if (!card) return null;
  const { main, sub, bengaliLeads } = leadTitle(card);

  return (
    <div className={`title-card${leaving ? " leaving" : ""}`} role="status" onClick={() => setLeaving(true)}>
      <div className="letterbox top" />
      <div className="title-card-body">
        <span className="title-card-eyebrow">{card.programme} <i /> নিবেদন</span>
        <h2 className={`title-card-main ${bengaliLeads ? "bn" : "en"}${main.length > 18 ? " long" : ""}`}>{main}</h2>
        {sub && <p className={`title-card-sub ${bengaliLeads ? "en" : "bn"}`}>{sub}</p>}
        <p className="title-card-credits">
          {card.writer && <span>রচনা · {card.writer}</span>}
          {card.adapter && <span>নাট্যরূপ · {card.adapter}</span>}
          {card.partCount > 1 && <span>Part {card.part} of {card.partCount}</span>}
        </p>
      </div>
      <div className="letterbox bottom" />
    </div>
  );
}
