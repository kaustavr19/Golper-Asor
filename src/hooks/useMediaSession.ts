import { useEffect } from "react";
import type { Episode } from "../episodes";
import { leadTitle } from "../storyCatalogue";
import { ytThumb } from "../utils/thumbnail";

// Lock-screen and notification controls (Media Session API). The browser
// shows them for the page's own audio; while only the YouTube player is
// sounding, some browsers attribute playback to that frame instead.

interface MediaSessionOptions {
  episode?: Episode;
  isPlaying: boolean;
  onToggle: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekBy: (seconds: number) => void;
}

export function useMediaSession({ episode, isPlaying, onToggle, onNext, onPrev, onSeekBy }: MediaSessionOptions) {
  const supported = typeof navigator !== "undefined" && "mediaSession" in navigator;

  useEffect(() => {
    if (!supported || !episode) return;
    const title = leadTitle(episode);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title.main + (episode.partCount > 1 ? ` · Part ${episode.part}` : ""),
      artist: episode.writer ?? episode.programme,
      album: `${episode.programme} · গল্পের আসর`,
      artwork: [
        { src: ytThumb(episode.id), sizes: "480x360", type: "image/jpeg" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    });
  }, [episode, supported]);

  useEffect(() => {
    if (!supported) return;
    navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
  }, [isPlaying, supported]);

  useEffect(() => {
    if (!supported) return;
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => { if (!isPlaying) onToggle(); }],
      ["pause", () => { if (isPlaying) onToggle(); }],
      ["nexttrack", onNext],
      ["previoustrack", onPrev],
      ["seekforward", (details) => onSeekBy(details.seekOffset ?? 15)],
      ["seekbackward", (details) => onSeekBy(-(details.seekOffset ?? 15))],
    ];
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Unsupported action on this browser.
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {
          // ignore
        }
      }
    };
  }, [isPlaying, onNext, onPrev, onSeekBy, onToggle, supported]);
}
