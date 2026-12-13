import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CloudRain, Headphones, Info, ListMusic, Moon, Pause, Play, Radio, X } from "lucide-react";
import "./App.css";
import "./mobile.css";
import { savedPosition, useYouTubePlayer } from "./hooks/useYouTubePlayer";
import { useRoomTone } from "./hooks/useRoomTone";
import { useQuality } from "./quality";
import { formatTime, useClock } from "./playbackClock";
import { AmbientProgress, PlayerProgress } from "./components/PlaybackReadouts";
import { useSleepTimer, type SleepMode } from "./hooks/useSleepTimer";
import { TransportControls } from "./components/TransportControls";
import { NowPlayingCard } from "./components/NowPlayingCard";
import { DisclaimerModal } from "./components/DisclaimerModal";
import { ShortcutSheet } from "./components/ShortcutSheet";
import { KolkataClock } from "./components/KolkataClock";
import { YouTubeMark } from "./components/YouTubeMark";
import { useListenerPresence } from "./hooks/useListenerPresence";
import { CHANNELS, getChannel, getCollection, type ChannelId } from "./catalogue";
import { ProgrammeGuide, type StoryGroup } from "./components/ProgrammeGuide";
import { leadTitle, loadCatalogue, type CatalogueStory, type LoadedCatalogue } from "./storyCatalogue";
import { storiesToEpisodes, storyEpisodes, type EpisodeSource } from "./episodes";
import { QueueDrawer } from "./components/QueueDrawer";
import { Backdrop } from "./components/Backdrop";
import { StoryTitleCard } from "./components/StoryTitleCard";
import { useIdle } from "./hooks/useIdle";
import { useMediaQuery, SHELL_QUERY, SINGLE_PANE_QUERY } from "./hooks/useMediaQuery";
import { useBackLayer } from "./backStack";
import { haptic } from "./haptics";
import { useMediaSession } from "./hooks/useMediaSession";
import { MiniPlayer, TabBar, type ShellTab } from "./components/AppShell";
import { MorePage } from "./components/MorePage";

const PLAYER_CONTAINER_ID = "yt-hidden-player";
const TUNING_DURATION_MS = 1800;
const LIGHTS_DOWN_AFTER_MS = 12000;

const sleepLabel = (mode: SleepMode, remainingMs: number) => {
  if (mode === "off") return "Sleep";
  if (mode === "story") return "Sleep · story end";
  const seconds = Math.ceil(remainingMs / 1000);
  return `Sleep · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

function App() {
  const [activeChannelId, setActiveChannelId] = useState<ChannelId>("sunday-suspense");
  const activeChannel = getChannel(activeChannelId);
  const [activeCollectionId, setActiveCollectionId] = useState(activeChannel.defaultCollectionId);
  const activeCollection = getCollection(activeChannel, activeCollectionId);

  const [catalogue, setCatalogue] = useState<LoadedCatalogue | null>(null);
  const [catalogueFailed, setCatalogueFailed] = useState(false);
  useEffect(() => {
    loadCatalogue().then(setCatalogue).catch(() => setCatalogueFailed(true));
  }, []);

  const {
    state,
    toggle: togglePlayback,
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
  } = useYouTubePlayer(PLAYER_CONTAINER_ID);
  const roomTone = useRoomTone();
  const effects = useQuality(state.isPlaying);
  const { cycle: cycleEffects } = effects;
  const sleep = useSleepTimer({
    fadeOutAndPause,
    setStopAfterStory,
    onSleep: (fadeMs) => {
      if (roomTone.on) roomTone.stop(fadeMs / 1000);
    },
  });
  const { toggle: toggleRain } = roomTone;
  const { cycle: cycleSleep } = sleep;

  // With an empty queue the receiver stands by on the selected collection;
  // pressing play starts it from the top.
  const standbyEpisodes = useMemo(() => storiesToEpisodes(catalogue?.collections.get(activeCollection.id) ?? [], {
    channelId: activeChannel.id,
    label: activeCollection.label,
    artwork: activeCollection.artwork,
  }), [activeChannel.id, activeCollection, catalogue]);
  const toggle = useCallback(() => {
    if (state.queue.length) togglePlayback();
    else playEpisodes(standbyEpisodes);
  }, [playEpisodes, standbyEpisodes, state.queue.length, togglePlayback]);

  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showEpisodes, setShowEpisodes] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [tuningAnim, setTuningAnim] = useState(true);
  const [stationTuning, setStationTuning] = useState(false);
  const [pendingChannelId, setPendingChannelId] = useState<ChannelId | null>(null);
  const stationTimerRef = useRef<number | null>(null);
  const [lightsForced, setLightsForced] = useState(false);

  // Phones and tablets get the touch app shell: a tab bar (Radio, Browse,
  // Queue, More) and a mini player. The Radio tab is the full-screen player.
  const shell = useMediaQuery(SHELL_QUERY);
  const splitBrowse = !useMediaQuery(SINGLE_PANE_QUERY);
  const [tab, setTab] = useState<ShellTab>("radio");
  const [browseVisited, setBrowseVisited] = useState(false);
  const shellTab: ShellTab = shell ? tab : "radio";
  useBackLayer(shell && tab !== "radio", () => setTab("radio"));
  useEffect(() => {
    if (shellTab === "browse") setBrowseVisited(true);
  }, [shellTab]);
  useEffect(() => {
    // Moving between layouts (rotating a tablet, resizing a window) closes the other layout's overlays.
    if (shell) {
      setShowGuide(false);
      setShowEpisodes(false);
    } else {
      setTab("radio");
    }
  }, [shell]);
  const openGuide = () => (shell ? setTab("browse") : setShowGuide(true));
  const openQueue = () => (shell ? setTab("queue") : setShowEpisodes(true));

  const overlayOpen = showDisclaimer || showShortcuts || showGuide || showEpisodes || shellTab !== "radio";
  const idle = useIdle(state.isPlaying && !overlayOpen, LIGHTS_DOWN_AFTER_MS);
  const lightsDown = !overlayOpen && (lightsForced || idle);

  // "L" dims the room on demand; moving the pointer or touching brings it back.
  useEffect(() => {
    if (!lightsForced) return;
    const wake = () => setLightsForced(false);
    const events = ["pointermove", "pointerdown", "touchstart"] as const;
    events.forEach((name) => window.addEventListener(name, wake, { passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, wake));
  }, [lightsForced]);

  useEffect(() => {
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setTuningAnim(false), prefersReduced ? 0 : TUNING_DURATION_MS);
    if (prefersReduced) setTuningAnim(false);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => () => {
    if (stationTimerRef.current !== null) window.clearTimeout(stationTimerRef.current);
  }, []);

  useEffect(() => {
    if (showDisclaimer || showShortcuts || showGuide || showEpisodes) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;

      switch (e.key) {
        case " ":
          e.preventDefault();
          toggle();
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (e.shiftKey) prev();
          else seekRelative(-5);
          break;
        case "ArrowRight":
          e.preventDefault();
          if (e.shiftKey) next();
          else seekRelative(5);
          break;
        case "ArrowUp":
          e.preventDefault();
          setVolume(state.volume + 5);
          break;
        case "ArrowDown":
          e.preventDefault();
          setVolume(state.volume - 5);
          break;
        case "m":
        case "M":
          toggleMute();
          break;
        case "s":
        case "S":
          toggleShuffle();
          break;
        case "?":
          setShowShortcuts(true);
          break;
        case "q":
        case "Q":
          cycleEffects();
          break;
        case "r":
        case "R":
          toggleRain();
          break;
        case "t":
        case "T":
          cycleSleep();
          break;
        case "l":
        case "L":
          setLightsForced((value) => !value);
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showDisclaimer, showShortcuts, showGuide, showEpisodes, toggle, prev, next, seekRelative, setVolume, toggleMute, toggleShuffle, state.volume, toggleRain, cycleSleep, cycleEffects]);

  useEffect(() => {
    if (!showGuide && !showEpisodes) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setShowGuide(false);
      setShowEpisodes(false);
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [showGuide, showEpisodes]);

  const handleDisclaimerConfirm = () => {
    setShowDisclaimer(false);
  };

  const selectChannel = (channelId: ChannelId) => {
    if (channelId === activeChannelId || stationTuning) return;
    haptic("medium");
    const channel = getChannel(channelId);
    setPendingChannelId(channelId);
    setStationTuning(true);
    stationTimerRef.current = window.setTimeout(() => {
      setActiveChannelId(channelId);
      setActiveCollectionId(channel.defaultCollectionId);
      setPendingChannelId(null);
      setStationTuning(false);
    }, 800);
  };

  const indicatedChannelId = pendingChannelId ?? activeChannelId;
  const stationCode = activeChannelId === "sunday-suspense" ? "SS" : "GMT";

  const queuedEpisode = state.queue[state.queueIndex];
  const currentEpisode = queuedEpisode ?? standbyEpisodes[0];
  const playbackChannel = queuedEpisode
    ? getChannel(queuedEpisode.source.channelId as ChannelId)
    : activeChannel;
  const sceneArtwork = (queuedEpisode ? queuedEpisode.source.artwork : activeCollection.artwork) || playbackChannel.defaultArtwork;
  const queuedIds = useMemo(() => new Set(state.queue.map((episode) => episode.id)), [state.queue]);
  const isQueued = useCallback((story: CatalogueStory) => story.parts.every((part) => queuedIds.has(part.videoId)), [queuedIds]);
  const sourceFor = (group: StoryGroup): EpisodeSource => ({ channelId: activeChannel.id, label: group.label, artwork: group.artwork });
  const channelStoryCount = catalogue ? catalogue.stories.filter((story) => story.channelId === activeChannel.id).length : activeChannel.collections.length;
  const upNextCount = state.queue.length ? Math.max(0, state.queue.length - state.queueIndex - 1) : 0;
  const youtubeUrl = currentEpisode
    ? `https://www.youtube.com/watch?v=${currentEpisode.id}`
    : `https://www.youtube.com/playlist?list=${activeCollection.playlistId}`;
  const displayDuration = state.duration || currentEpisode?.durationSec || 0;
  const atStart = useClock((clock) => clock.currentTime < 1);
  const ambientTitle = currentEpisode ? leadTitle(currentEpisode) : null;
  useMediaSession({ episode: currentEpisode, isPlaying: state.isPlaying, onToggle: toggle, onNext: next, onPrev: prev, onSeekBy: seekRelative });
  const { listenerCount, status: presenceStatus } = useListenerPresence(
    (queuedEpisode?.source.channelId as ChannelId | undefined) ?? activeChannelId,
    currentEpisode?.id,
  );
  return (
    <div
      className={`app channel-${activeChannel.id}${shell ? ` shell tab-${shellTab}` : ""}${stationTuning ? " station-tuning" : ""}${state.isPlaying ? " on-air" : ""}${lightsDown ? " lights-down" : ""}`}
      style={{ "--channel-accent": activeChannel.accent } as CSSProperties}
    >
      <div id={`${PLAYER_CONTAINER_ID}-mount`} className="hidden-player-slot" />

      <Backdrop artwork={sceneArtwork} videoId={queuedEpisode?.id} onAir={state.isPlaying} />
      <StoryTitleCard episode={queuedEpisode} isPlaying={state.isPlaying} suppressed={overlayOpen} />
      {currentEpisode && (
        <div className="ambient-caption" aria-hidden={!lightsDown}>
          <span className="ambient-on-air"><i /> {state.isPlaying ? "On air" : "Standing by"} · {currentEpisode.programme}</span>
          <strong className={ambientTitle?.bengaliLeads ? "bengali" : ""}>{ambientTitle?.main}</strong>
          <span className="ambient-meta">
            {[ambientTitle?.sub, currentEpisode.writer, currentEpisode.partCount > 1 ? `Part ${currentEpisode.part} of ${currentEpisode.partCount}` : null].filter(Boolean).join("  ·  ")}
          </span>
          <AmbientProgress fallbackDuration={displayDuration} />
        </div>
      )}

      <header className="topbar">
        <div className="topbar-cluster">
          <img className="brand-logo" src="/brand/wordmark.png" width={539} height={168} alt="গল্পের আসর" />
          <span className="topbar-rule" />
          <KolkataClock />
          <span className="topbar-rule" />
          <span className="station-label"><Radio size={14} /> {activeChannel.frequency}</span>
        </div>
        <div className="topbar-actions">
          <span className={`listener-pill presence-${presenceStatus}`} title="People currently visiting this channel">
            <span className="live-dot" /> {presenceStatus === "unavailable" ? "story radio" : `${listenerCount} online now`}
          </span>
          <button type="button" className="round-action topbar-guide" onClick={openGuide} aria-label="Open programme guide">
            <ListMusic size={18} />
          </button>
          <button type="button" className="round-action" onClick={() => setShowDisclaimer(true)} aria-label="About this website">
            <Info size={18} />
          </button>
        </div>
      </header>

      <main className="hero">
        <div className="station-tuner" role="group" aria-label="Tune radio station">
          <div className="station-tuner-status">
            <span>FM / archive receiver</span>
            <strong>{stationTuning ? "Searching signal…" : `${activeChannel.frequency} · signal locked`}</strong>
          </div>
          <div className="station-scale" aria-hidden="true">
            {Array.from({ length: 21 }).map((_, index) => <i key={index} className={index % 5 === 0 ? "major" : ""} />)}
            <span className="scale-label scale-start">88</span>
            <span className="scale-label scale-end">108</span>
            <span className={`station-needle needle-${indicatedChannelId}`} />
          </div>
          {CHANNELS.map((channel) => (
            <button
              key={channel.id}
              type="button"
              className={`station-marker marker-${channel.id}${channel.id === indicatedChannelId ? " active" : ""}`}
              onClick={() => selectChannel(channel.id)}
              aria-pressed={channel.id === activeChannel.id}
              disabled={stationTuning}
            >
              <span>{channel.frequency}</span>
              <strong>{channel.shortLabel}</strong>
            </button>
          ))}
        </div>
        <div className="hero-kicker"><span /> {activeChannel.kicker} <span /></div>
        <h1 className="site-title-bn">{activeChannel.bengaliTitle}</h1>
        <p className="site-title-en">{activeChannel.titleLead} {activeChannel.titleMain} · {activeChannel.frequency}</p>
        <p className="hero-copy">{activeChannel.tagline}</p>
        <button type="button" className="active-collection" onClick={openGuide}>
          {activeCollection.kind} · {activeCollection.label}
        </button>
      </main>

      <section className="player-dock" aria-label="Audio player">
        <div className="broadcast-console">
          <div className="console-header">
            <span className="console-name">
              <Radio size={13} /> Night broadcast console
              <span className="mobile-listener-count">· {listenerCount} online</span>
            </span>
            <div className={`signal-meter${state.isBuffering || stationTuning ? " searching" : ""}`} aria-label={stationTuning ? "Searching for signal" : "Signal locked"}>
              {[1, 2, 3, 4].map((bar) => <i key={bar} />)}
            </div>
            <div className="night-controls" role="group" aria-label="Night listening">
              <button type="button" className={`night-btn${roomTone.on ? " active" : ""}`} onClick={roomTone.toggle} aria-pressed={roomTone.on} title="Rain under the story (r)">
                <CloudRain size={11} /> Rain
              </button>
              <button type="button" className={`night-btn${sleep.mode !== "off" ? " active" : ""}`} onClick={sleep.cycle} title="Sleep timer: 15, 30, 60 min or end of story (t)" aria-label={`Sleep timer: ${sleep.mode === "off" ? "off" : sleep.mode === "story" ? "end of story" : `${sleep.mode} minutes`}`}>
                <Moon size={11} /> {sleepLabel(sleep.mode, sleep.remainingMs)}
              </button>
            </div>
          </div>
          <div className="player-content">
          <NowPlayingCard episode={currentEpisode} isPlaying={state.isPlaying} contextLabel={queuedEpisode?.source.label ?? activeCollection.label} frequency={activeChannel.frequency} resumeAt={!state.isPlaying && atStart && currentEpisode ? savedPosition(currentEpisode.id) : 0} formatTime={formatTime} />
          <PlayerProgress
            fallbackDuration={displayDuration}
            isPlaying={state.isPlaying}
            isSearching={tuningAnim || state.isBuffering || stationTuning}
            tuning={tuningAnim}
            onSeek={seekTo}
          />

          <TransportControls
            isPlaying={state.isPlaying}
            shuffle={state.shuffle}
            muted={state.muted}
            volume={state.volume}
            disabled={!state.ready || showDisclaimer}
            youtubeUrl={youtubeUrl}
            onToggle={toggle}
            onNext={next}
            onPrev={prev}
            onShuffle={toggleShuffle}
            onMute={toggleMute}
            onVolume={setVolume}
          />
          <button
            type="button"
            className="mobile-play"
            onClick={() => { haptic("medium"); toggle(); }}
            disabled={!state.ready || showDisclaimer}
            aria-label={state.isPlaying ? "Pause" : "Play"}
          >
            {state.isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </button>
          <a
            className="mobile-youtube"
            href={youtubeUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Open the current story on YouTube"
            title="Open in YouTube"
          >
            <YouTubeMark size={20} />
          </a>
          </div>
        </div>
        <div className="archive-actions">
          <button type="button" className="library-trigger" onClick={openGuide}>
            <Headphones size={15} /> Explore programme guide <span>{channelStoryCount}</span>
          </button>
          <button type="button" className="queue-trigger" onClick={openQueue}>
            <ListMusic size={14} /> Current queue <span>{String(upNextCount).padStart(2, "0")}</span>
          </button>
        </div>
      </section>

      {shell && (
        <>
          {browseVisited && (
            <div className={`shell-page${splitBrowse ? " split-browse" : ""}`} hidden={shellTab !== "browse"}>
              <ProgrammeGuide
                layout="page"
                channel={activeChannel}
                collection={activeCollection}
                catalogue={catalogue}
                catalogueFailed={catalogueFailed}
                currentStoryId={queuedEpisode?.storyId}
                stationCode={stationCode}
                onClose={() => setTab("radio")}
                onSelectChannel={selectChannel}
                onSelectCollection={setActiveCollectionId}
                onPlayStory={(story, group) => { haptic("medium"); playNow(storyEpisodes(story, sourceFor(group))); }}
                onAddStory={(story, group) => { haptic(); addEpisodes(storyEpisodes(story, sourceFor(group))); }}
                onPlayGroup={(group, shuffle) => { haptic("medium"); playEpisodes(storiesToEpisodes(group.stories, sourceFor(group)), shuffle); }}
                onAddGroup={(group) => { haptic(); addEpisodes(storiesToEpisodes(group.stories, sourceFor(group))); }}
                isQueued={isQueued}
              />
            </div>
          )}
          {shellTab === "queue" && (
            <div className="shell-page queue-page">
              <header className="page-header"><h1>Queue</h1></header>
              <QueueDrawer
                queue={state.queue}
                currentIndex={state.queueIndex}
                hasPlaybackStarted={state.hasPlaybackStarted}
                onPlay={(index) => { haptic("medium"); playQueueIndex(index, true); }}
                onRemove={(index) => { haptic(); removeQueueItem(index); }}
                onMove={moveQueueItem}
                onClear={clearUpNext}
                onExplore={() => setTab("browse")}
              />
            </div>
          )}
          {shellTab === "more" && (
            <div className="shell-page">
              <MorePage
                channelId={activeChannelId}
                onSelectChannel={selectChannel}
                rainOn={roomTone.on}
                onToggleRain={roomTone.toggle}
                sleepMode={sleep.mode}
                sleepRemaining={sleepLabel(sleep.mode, sleep.remainingMs).replace("Sleep · ", "Stops in ")}
                onSleep={sleep.set}
                effectsSetting={effects.setting}
                effectsQuality={effects.quality}
                onEffects={effects.choose}
                onAbout={() => setShowDisclaimer(true)}
              />
            </div>
          )}
          {shellTab !== "radio" && (
            <MiniPlayer
              episode={currentEpisode}
              isPlaying={state.isPlaying}
              disabled={!state.ready}
              fallbackDuration={displayDuration}
              onOpen={() => setTab("radio")}
              onToggle={toggle}
              onNext={next}
              onPrev={prev}
            />
          )}
          <TabBar tab={shellTab} queueCount={upNextCount} onSelect={setTab} />
        </>
      )}

      {!shell && <aside className={`episode-drawer${showEpisodes ? " open" : ""}`} aria-hidden={!showEpisodes}>
        <div className="drawer-head">
          <div><span className="drawer-eyebrow">Personal listening queue</span><h2>Current queue</h2></div>
          <button type="button" className="round-action" onClick={() => setShowEpisodes(false)} aria-label="Close episode library"><X size={20} /></button>
        </div>
        <QueueDrawer
          queue={state.queue}
          currentIndex={state.queueIndex}
          hasPlaybackStarted={state.hasPlaybackStarted}
          onPlay={(index) => { playQueueIndex(index, true); setShowEpisodes(false); }}
          onRemove={removeQueueItem}
          onMove={moveQueueItem}
          onClear={clearUpNext}
          onExplore={() => { setShowEpisodes(false); setShowGuide(true); }}
        />
      </aside>}
      {showEpisodes && <button className="drawer-scrim" aria-label="Close episode library" onClick={() => setShowEpisodes(false)} />}

      {showGuide && !shell && (
        <ProgrammeGuide
          channel={activeChannel}
          collection={activeCollection}
          catalogue={catalogue}
          catalogueFailed={catalogueFailed}
          currentStoryId={queuedEpisode?.storyId}
          stationCode={stationCode}
          onClose={() => setShowGuide(false)}
          onSelectChannel={selectChannel}
          onSelectCollection={setActiveCollectionId}
          onPlayStory={(story, group) => { playNow(storyEpisodes(story, sourceFor(group))); setShowGuide(false); }}
          onAddStory={(story, group) => addEpisodes(storyEpisodes(story, sourceFor(group)))}
          onPlayGroup={(group, shuffle) => { playEpisodes(storiesToEpisodes(group.stories, sourceFor(group)), shuffle); setShowGuide(false); }}
          onAddGroup={(group) => addEpisodes(storiesToEpisodes(group.stories, sourceFor(group)))}
          isQueued={isQueued}
        />
      )}

      <footer className="footer">
        <span>Unofficial fan tribute · Audio streams from YouTube</span>
        <button type="button" className="footer-quality" onClick={effects.cycle} title="Visual effects: auto, full or lite (q)">
          Effects · {effects.setting === "auto" ? `Auto (${effects.quality})` : effects.setting === "full" ? "Full" : "Lite"}
        </button>
        <button type="button" className="shortcut-hint" onClick={() => setShowShortcuts(true)}>
          Keyboard controls&nbsp; ?
        </button>
      </footer>

      {showDisclaimer && <DisclaimerModal onConfirm={handleDisclaimerConfirm} />}
      {showShortcuts && <ShortcutSheet onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}

export default App;
