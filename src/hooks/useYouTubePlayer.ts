import { useCallback, useEffect, useRef, useState } from "react";
import type { QueueEpisode } from "../episodes";

// v2: queue items are catalogue story parts. Older saved queues are ignored.
const QUEUE_STORAGE_KEY = "golper-asor-listening-queue-v2";
let apiPromise: Promise<void> | null = null;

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
  currentTime: number;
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
  const queueRef = useRef<QueueEpisode[]>(savedQueueRef.current.queue);
  const queueIndexRef = useRef(savedQueueRef.current.queueIndex);

  const [state, setState] = useState<PlayerState>({
    ready: false,
    queue: savedQueueRef.current.queue,
    queueIndex: savedQueueRef.current.queueIndex,
    isPlaying: false,
    isBuffering: false,
    currentTime: 0,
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
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const tick = useCallback(() => {
    const player = playbackPlayerRef.current;
    if (player?.getCurrentTime) {
      patch({ currentTime: player.getCurrentTime() || 0, duration: player.getDuration() || 0 });
    }
    rafRef.current = requestAnimationFrame(tick);
  }, [patch]);

  const startTicking = useCallback(() => {
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(tick);
  }, [tick]);

  const playQueueIndex = useCallback((index: number, autoStart = true) => {
    const queue = queueRef.current;
    if (!queue.length) return;
    const nextIndex = Math.max(0, Math.min(index, queue.length - 1));
    queueIndexRef.current = nextIndex;
    patch({ queueIndex: nextIndex, currentTime: 0, duration: 0, isBuffering: autoStart, hasPlaybackStarted: true });
    const player = playbackPlayerRef.current;
    if (autoStart) player?.loadVideoById?.(queue[nextIndex].id);
    else player?.cueVideoById?.(queue[nextIndex].id);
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
            if (event.data === YTState.ENDED) next();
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
  }, [containerId, next, patch, startTicking, stopTicking]);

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
    patch({ currentTime: seconds });
  }, [patch]);

  const seekRelative = useCallback((delta: number) => {
    const player = playbackPlayerRef.current;
    if (!player) return;
    seekTo(Math.max(0, Math.min(player.getDuration?.() || 0, (player.getCurrentTime?.() || 0) + delta)));
  }, [seekTo]);

  const setVolume = useCallback((value: number) => {
    const volume = Math.max(0, Math.min(100, value));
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
    removeQueueItem,
    moveQueueItem,
    clearUpNext,
  };
}
