import { useCallback, useEffect, useRef, useState } from "react";
import { playbackClock } from "../playbackClock";
import type { QueueEpisode } from "../episodes";

// v2: queue items are catalogue story parts. Older saved queues are ignored.
const QUEUE_STORAGE_KEY = "golper-asor-listening-queue-v2";
let apiPromise: Promise<void> | null = null;

// Where you stopped in each video, so a three-hour story resumes in place.
const POSITIONS_STORAGE_KEY = "golper-asor-positions-v1";
const MAX_SAVED_POSITIONS = 300;
const MIN_RESUME_SECONDS = 30;

function readPositions(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem(POSITIONS_STORAGE_KEY) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function writePosition(videoId: string, seconds: number | null) {
  const positions = readPositions();
  delete positions[videoId];
  if (seconds !== null) positions[videoId] = Math.floor(seconds);
  // Insertion order is recency order; keep only the newest entries.
  const entries = Object.entries(positions).slice(-MAX_SAVED_POSITIONS);
  localStorage.setItem(POSITIONS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
}

/** Seconds to resume this video from, or 0 to start at the top. */
export function savedPosition(videoId: string) {
  const seconds = readPositions()[videoId] ?? 0;
  return seconds >= MIN_RESUME_SECONDS ? seconds : 0;
}

function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve();
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(script);
  });
  return apiPromise;
}

function readSavedQueue(): { queue: QueueEpisode[]; queueIndex: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(QUEUE_STORAGE_KEY) ?? "null");
    if (!saved || !Array.isArray(saved.queue)) return { queue: [], queueIndex: 0 };
    const queue = saved.queue.filter((item: QueueEpisode) => item?.id && item?.storyId && item?.source);
    const queueIndex = Math.max(0, Math.min(Number(saved.queueIndex) || 0, Math.max(0, queue.length - 1)));
    return { queue, queueIndex };
  } catch {
    return { queue: [], queueIndex: 0 };
  }
}

// Shuffles whole stories: the parts of a serial stay together and in order.
const shuffleStories = (items: QueueEpisode[]) => {
  const groups: QueueEpisode[][] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last[0].storyId === item.storyId) last.push(item);
    else groups.push([item]);
  }
  return shuffleItems(groups).flat();
};

const shuffleItems = <T,>(items: T[]) => {
  const next = [...items];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const target = Math.floor(Math.random() * (index + 1));
    [next[index], next[target]] = [next[target], next[index]];
  }
  return next;
};

export interface PlayerState {
  ready: boolean;
  queue: QueueEpisode[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  /** Length of the current video once known (the position lives in playbackClock). */
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  hasPlaybackStarted: boolean;
}

export function useYouTubePlayer(containerId: string) {
  const savedQueueRef = useRef(readSavedQueue());
  const playbackPlayerRef = useRef<any>(null);
  const rafRef = useRef<number | null>(null);
  const durationRef = useRef(0);
  const lastSavedAtRef = useRef(0);
  const volumeRef = useRef(80);
  const fadeTimerRef = useRef<number | null>(null);
  // Set by the sleep timer: called instead of moving on when the current story ends.
  const stopAfterStoryRef = useRef<(() => void) | null>(null);
  const queueRef = useRef<QueueEpisode[]>(savedQueueRef.current.queue);
  const queueIndexRef = useRef(savedQueueRef.current.queueIndex);

  const [state, setState] = useState<PlayerState>({
    ready: false,
    queue: savedQueueRef.current.queue,
    queueIndex: savedQueueRef.current.queueIndex,
    isPlaying: false,
    isBuffering: false,
    duration: 0,
    volume: 80,
    muted: false,
    shuffle: false,
    hasPlaybackStarted: false,
  });

  const patch = useCallback((next: Partial<PlayerState>) => {
    setState((current) => ({ ...current, ...next }));
  }, []);

  const setQueueState = useCallback((queue: QueueEpisode[], queueIndex: number) => {
    queueRef.current = queue;
    queueIndexRef.current = queueIndex;
    patch({ queue, queueIndex });
  }, [patch]);

  const stopTicking = useCallback(() => {
    if (rafRef.current !== null) window.clearInterval(rafRef.current);
    rafRef.current = null;
  }, []);

  const tick = useCallback(() => {
    const player = playbackPlayerRef.current;
    if (player?.getCurrentTime) {
      const currentTime = player.getCurrentTime() || 0;
      const duration = player.getDuration() || 0;
      playbackClock.set({ currentTime, duration });
      if (duration && Math.abs(duration - durationRef.current) >= 1) {
        durationRef.current = duration;
        patch({ duration });
      }
      const now = Date.now();
      const videoId = queueRef.current[queueIndexRef.current]?.id;
      if (videoId && duration && now - lastSavedAtRef.current > 5000) {
        lastSavedAtRef.current = now;
        // Near the end counts as finished.
        writePosition(videoId, currentTime >= MIN_RESUME_SECONDS && duration - currentTime > 45 ? currentTime : null);
      }
    }
  }, [patch]);

  const startTicking = useCallback(() => {
    if (rafRef.current === null) {
      tick();
      rafRef.current = window.setInterval(tick, 250);
    }
  }, [tick]);

  const playQueueIndex = useCallback((index: number, autoStart = true) => {
    const queue = queueRef.current;
    if (!queue.length) return;
    const nextIndex = Math.max(0, Math.min(index, queue.length - 1));
    queueIndexRef.current = nextIndex;
    durationRef.current = 0;
    playbackClock.set({ currentTime: 0, duration: 0 });
    patch({ queueIndex: nextIndex, duration: 0, isBuffering: autoStart, hasPlaybackStarted: true });
    const player = playbackPlayerRef.current;
    const request = { videoId: queue[nextIndex].id, startSeconds: savedPosition(queue[nextIndex].id) };
    if (autoStart) player?.loadVideoById?.(request);
    else player?.cueVideoById?.(request);
  }, [patch]);

  const next = useCallback(() => {
    const nextIndex = queueIndexRef.current + 1;
    if (nextIndex >= queueRef.current.length) {
      stopTicking();
      patch({ isPlaying: false, isBuffering: false });
      return;
    }
    playQueueIndex(nextIndex, true);
  }, [patch, playQueueIndex, stopTicking]);

  const prev = useCallback(() => {
    if (!queueRef.current.length) return;
    playQueueIndex(Math.max(0, queueIndexRef.current - 1), true);
  }, [playQueueIndex]);

  useEffect(() => {
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify({ queue: state.queue, queueIndex: state.queueIndex }));
  }, [state.queue, state.queueIndex]);

  useEffect(() => {
    let cancelled = false;
    loadYouTubeApi().then(() => {
      if (cancelled) return;
      const mount = document.getElementById(`${containerId}-mount`);
      if (!mount) return;
      const slot = document.createElement("div");
      slot.id = containerId;
      mount.replaceChildren(slot);
      playbackPlayerRef.current = new window.YT.Player(containerId, {
        height: "1",
        width: "1",
        playerVars: { controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1 },
        events: {
          onReady: () => {
            playbackPlayerRef.current.setVolume(80);
            patch({ ready: true });
          },
          onStateChange: (event: any) => {
            const YTState = window.YT.PlayerState;
            const playing = event.data === YTState.PLAYING;
            const buffering = event.data === YTState.BUFFERING;
            patch({ isPlaying: playing, isBuffering: buffering });
            if (playing) startTicking();
            else if (!buffering) stopTicking();
            if (event.data === YTState.PAUSED) {
              const player = playbackPlayerRef.current;
              const paused = queueRef.current[queueIndexRef.current];
              const at = player?.getCurrentTime?.() || 0;
              const length = player?.getDuration?.() || 0;
              if (paused && length) writePosition(paused.id, at >= MIN_RESUME_SECONDS && length - at > 45 ? at : null);
            }
            if (event.data === YTState.ENDED) {
              const finished = queueRef.current[queueIndexRef.current];
              if (finished) writePosition(finished.id, null);
              const upcoming = queueRef.current[queueIndexRef.current + 1];
              const onStop = stopAfterStoryRef.current;
              if (onStop && (!upcoming || upcoming.storyId !== finished?.storyId)) {
                stopAfterStoryRef.current = null;
                if (upcoming) playQueueIndex(queueIndexRef.current + 1, false);
                onStop();
                return;
              }
              next();
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
      stopTicking();
      playbackPlayerRef.current?.destroy?.();
      playbackPlayerRef.current = null;
    };
  }, [containerId, next, patch, playQueueIndex, startTicking, stopTicking]);

  /** Replace the queue with these episodes and start playing. */
  const playEpisodes = useCallback((episodes: QueueEpisode[], shuffle = false) => {
    if (!episodes.length) return;
    setQueueState(shuffle ? shuffleStories(episodes) : episodes, 0);
    patch({ shuffle });
    playQueueIndex(0, true);
  }, [patch, playQueueIndex, setQueueState]);

  /** Play these episodes now, keeping whatever was already up next after them. */
  const playNow = useCallback((episodes: QueueEpisode[]) => {
    if (!episodes.length) return;
    const ids = new Set(episodes.map((episode) => episode.id));
    const remaining = queueRef.current.slice(queueIndexRef.current + 1).filter((item) => !ids.has(item.id));
    setQueueState([...episodes, ...remaining], 0);
    playQueueIndex(0, true);
  }, [playQueueIndex, setQueueState]);

  /** Append episodes that are not already queued. */
  const addEpisodes = useCallback((episodes: QueueEpisode[]) => {
    const existingIds = new Set(queueRef.current.map((item) => item.id));
    const additions = episodes.filter((episode) => !existingIds.has(episode.id));
    if (!additions.length) return;
    setQueueState([...queueRef.current, ...additions], queueRef.current.length ? queueIndexRef.current : 0);
  }, [setQueueState]);

  const removeQueueItem = useCallback((index: number) => {
    if (index === queueIndexRef.current || index < 0 || index >= queueRef.current.length) return;
    const nextQueue = queueRef.current.filter((_, itemIndex) => itemIndex !== index);
    const nextIndex = index < queueIndexRef.current ? queueIndexRef.current - 1 : queueIndexRef.current;
    setQueueState(nextQueue, Math.max(0, nextIndex));
  }, [setQueueState]);

  const moveQueueItem = useCallback((index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (index <= queueIndexRef.current || target <= queueIndexRef.current || target >= queueRef.current.length) return;
    const nextQueue = [...queueRef.current];
    [nextQueue[index], nextQueue[target]] = [nextQueue[target], nextQueue[index]];
    setQueueState(nextQueue, queueIndexRef.current);
  }, [setQueueState]);

  const clearUpNext = useCallback(() => {
    if (!queueRef.current.length) return;
    const current = queueRef.current[queueIndexRef.current];
    setQueueState(current ? [current] : [], 0);
  }, [setQueueState]);

  const play = useCallback(() => {
    if (!queueRef.current.length) return;
    const currentId = playbackPlayerRef.current?.getVideoData?.()?.video_id;
    const queuedId = queueRef.current[queueIndexRef.current]?.id;
    if (currentId !== queuedId) playQueueIndex(queueIndexRef.current, true);
    else playbackPlayerRef.current?.playVideo?.();
  }, [playQueueIndex]);

  const pause = useCallback(() => playbackPlayerRef.current?.pauseVideo?.(), []);
  const toggle = useCallback(() => state.isPlaying ? pause() : play(), [pause, play, state.isPlaying]);

  const seekTo = useCallback((seconds: number) => {
    playbackPlayerRef.current?.seekTo?.(seconds, true);
    playbackClock.set({ currentTime: seconds });
  }, []);

  const seekRelative = useCallback((delta: number) => {
    const player = playbackPlayerRef.current;
    if (!player) return;
    seekTo(Math.max(0, Math.min(player.getDuration?.() || 0, (player.getCurrentTime?.() || 0) + delta)));
  }, [seekTo]);

  /** Lower the volume to silence over `ms`, pause, then restore the volume. */
  const fadeOutAndPause = useCallback((ms: number) => new Promise<void>((resolve) => {
    const player = playbackPlayerRef.current;
    if (fadeTimerRef.current !== null) window.clearInterval(fadeTimerRef.current);
    if (!player) {
      resolve();
      return;
    }
    const startVolume = volumeRef.current;
    const steps = 40;
    let step = 0;
    fadeTimerRef.current = window.setInterval(() => {
      step += 1;
      player.setVolume?.(Math.round(startVolume * (1 - step / steps)));
      if (step < steps) return;
      window.clearInterval(fadeTimerRef.current!);
      fadeTimerRef.current = null;
      player.pauseVideo?.();
      player.setVolume?.(startVolume);
      resolve();
    }, ms / steps);
  }), []);

  const setStopAfterStory = useCallback((onStop: (() => void) | null) => {
    stopAfterStoryRef.current = onStop;
  }, []);

  const setVolume = useCallback((value: number) => {
    const volume = Math.max(0, Math.min(100, value));
    volumeRef.current = volume;
    playbackPlayerRef.current?.setVolume?.(volume);
    if (volume > 0 && state.muted) playbackPlayerRef.current?.unMute?.();
    patch({ volume, muted: volume > 0 ? false : state.muted });
  }, [patch, state.muted]);

  const toggleMute = useCallback(() => {
    if (state.muted) playbackPlayerRef.current?.unMute?.();
    else playbackPlayerRef.current?.mute?.();
    patch({ muted: !state.muted });
  }, [patch, state.muted]);

  const toggleShuffle = useCallback(() => {
    const shuffle = !state.shuffle;
    if (shuffle && queueRef.current.length > queueIndexRef.current + 2) {
      const played = queueRef.current.slice(0, queueIndexRef.current + 1);
      const upNext = shuffleStories(queueRef.current.slice(queueIndexRef.current + 1));
      setQueueState([...played, ...upNext], queueIndexRef.current);
    }
    patch({ shuffle });
  }, [patch, setQueueState, state.shuffle]);

  return {
    state,
    play,
    pause,
    toggle,
    next,
    prev,
    seekTo,
    seekRelative,
    setVolume,
    toggleMute,
    toggleShuffle,
    playQueueIndex,
    playEpisodes,
    playNow,
    addEpisodes,
    fadeOutAndPause,
    setStopAfterStory,
    removeQueueItem,
    moveQueueItem,
    clearUpNext,
  };
}
