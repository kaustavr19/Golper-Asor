import { sizedArtwork } from "../artwork";
import { Check, ChevronLeft, ChevronRight, Headphones, ListPlus, Play, Radio, Search, Shuffle, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import {
  CHANNELS,
  type ChannelId,
  type CollectionKind,
  type StoryChannel,
  type StoryCollection,
  type WriterProfile,
} from "../catalogue";
import {
  BUCKET_LABELS,
  GENRE_LABELS,
  formatRuntime,
  type CatalogueStory,
  type CharacterKind,
  type DurationBucket,
  type Genre,
  type LoadedCatalogue,
} from "../storyCatalogue";
import { GuideDirectory, type DirectoryFilter, type DirectoryRow } from "./GuideDirectory";
import { StoryList } from "./StoryList";
import { BottomSheet } from "./BottomSheet";
import { useMediaQuery, SINGLE_PANE_QUERY } from "../hooks/useMediaQuery";
import { useBackLayer } from "../backStack";
import { haptic } from "../haptics";

type GuideKind = "stories" | "all" | CollectionKind;

const WRITER_FILTERS: DirectoryFilter[] = [
  { value: "all", label: "All", title: "Every credited writer" },
  { value: "literary", label: "Authors", title: "Literary authors: the published stories behind the broadcasts" },
  { value: "studio", label: "Studio", title: "Studio writers: originals, scripts and adaptations written for radio" },
];
const CHARACTER_KIND_LABELS: Record<CharacterKind, { one: string; many: string }> = {
  detective: { one: "Detective", many: "Detectives" },
  adventurer: { one: "Adventurer", many: "Adventurers" },
  storyteller: { one: "Storyteller", many: "Storytellers" },
  occult: { one: "Occult", many: "Occult" },
  comic: { one: "Comic", many: "Comic" },
};
const CHARACTER_FILTERS: DirectoryFilter[] = [
  { value: "all", label: "All" },
  ...(Object.keys(CHARACTER_KIND_LABELS) as CharacterKind[]).map((value) => ({ value, label: CHARACTER_KIND_LABELS[value].many })),
];
const latestOf = (stories: CatalogueStory[]) => stories.reduce((max, story) => story.publishedAt > max ? story.publishedAt : max, "");

export interface StoryGroup {
  stories: CatalogueStory[];
  label: string;
  artwork?: string;
}

interface ProgrammeGuideProps {
  channel: StoryChannel;
  collection: StoryCollection;
  catalogue: LoadedCatalogue | null;
  catalogueFailed: boolean;
  currentStoryId?: string;
  stationCode: string;
  onClose: () => void;
  onSelectChannel: (channelId: ChannelId) => void;
  onSelectCollection: (collectionId: string) => void;
  onPlayStory: (story: CatalogueStory, group: StoryGroup) => void;
  onAddStory: (story: CatalogueStory, group: StoryGroup) => void;
  onPlayGroup: (group: StoryGroup, shuffle: boolean) => void;
  onAddGroup: (group: StoryGroup) => void;
  isQueued: (story: CatalogueStory) => boolean;
  // "overlay": the desktop pop-up guide. "page": the Browse tab of the touch
  // app shell, which drills from a list into a detail page on phones.
  layout?: "overlay" | "page";
}

const FILTER_LABELS: Record<GuideKind, string> = {
  stories: "Find a story",
  all: "All programmes",
  character: "Characters",
  writer: "Writers",
  genre: "Genres",
  original: "Originals",
};

const GENRE_ORDER = Object.keys(GENRE_LABELS) as Genre[];
const BUCKET_ORDER = Object.keys(BUCKET_LABELS) as DurationBucket[];

const collectionSearchText = (entry: StoryCollection) => [
  entry.label,
  entry.bengaliLabel,
  entry.entityLabel,
  entry.sourceWriter,
  entry.kind,
].filter(Boolean).join(" ").toLocaleLowerCase();

// Built once per story, not on every keystroke.
const searchTextCache = new WeakMap<CatalogueStory, string>();
const storySearchText = (story: CatalogueStory) => {
  let text = searchTextCache.get(story);
  if (text === undefined) {
    text = [story.titleEn, story.titleBn, story.programme, ...story.writerNames, ...story.adapterNames, ...story.characters].filter(Boolean).join(" ").toLocaleLowerCase();
    searchTextCache.set(story, text);
  }
  return text;
};

const storyMatches = (story: CatalogueStory, needle: string) => !needle || storySearchText(story).includes(needle);

const totalHours = (stories: CatalogueStory[]) => Math.round(stories.reduce((sum, story) => sum + story.totalDurationSec, 0) / 3600);

export function ProgrammeGuide({
  channel,
  collection,
  catalogue,
  catalogueFailed,
  currentStoryId,
  stationCode,
  onClose,
  onSelectChannel,
  onSelectCollection,
  onPlayStory,
  onAddStory,
  onPlayGroup,
  onAddGroup,
  isQueued,
  layout = "overlay",
}: ProgrammeGuideProps) {
  const asPage = layout === "page";
  const singlePane = useMediaQuery(SINGLE_PANE_QUERY) && asPage;
  const [detailOpen, setDetailOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const listScrollRef = useRef(0);
  const [kind, setKind] = useState<GuideKind>("stories");
  const [query, setQuery] = useState("");
  const [selectedWriterId, setSelectedWriterId] = useState<string | null>(null);
  const [writerScope, setWriterScope] = useState<"all" | "series">("all");
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
  const [programme, setProgramme] = useState<string | null>(null);
  const [genre, setGenre] = useState<Genre | null>(null);
  const [bucket, setBucket] = useState<DurationBucket | null>(null);
  const [seriesScroll, setSeriesScroll] = useState({ left: false, right: false });
  const selectionRef = useRef<HTMLElement>(null);
  const seriesTabsRef = useRef<HTMLDivElement>(null);
  const deferredQuery = useDeferredValue(query);
  const needle = deferredQuery.trim().toLocaleLowerCase();

  useEffect(() => {
    setKind("stories");
    setQuery("");
    setSelectedWriterId(null);
    setSelectedCharacterId(null);
    setProgramme(null);
    setGenre(null);
    setBucket(null);
  }, [channel.id]);

  const channelStories = useMemo(
    () => (catalogue?.stories ?? []).filter((story) => story.channelId === channel.id).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    [catalogue, channel.id],
  );
  const storiesFor = useCallback((entry: StoryCollection) => catalogue?.collections.get(entry.id) ?? [], [catalogue]);
  // Until the catalogue arrives every collection is shown; afterwards empty ones are hidden.
  const collections = useMemo(
    () => channel.collections.filter((entry) => !catalogue || storiesFor(entry).length > 0),
    [catalogue, channel.collections, storiesFor],
  );

  // Every writer credited on this channel: the hand-curated profiles (with
  // artwork) first, then everyone else the catalogue names, as author or adapter.
  const writerProfiles = useMemo<WriterProfile[]>(() => {
    const curated: WriterProfile[] = channel.writers?.length
      ? channel.writers
      : channel.collections
        .filter((entry) => entry.kind === "writer")
        .map((entry) => ({
          id: entry.writerId ?? entry.id,
          label: entry.sourceWriter ?? entry.label,
          bengaliLabel: entry.sourceWriter ? undefined : entry.bengaliLabel,
          artwork: entry.artwork,
        }));
    const profiles = new Map(curated.map((writer) => [writer.id, { ...writer, curated: true }]));
    for (const story of channelStories) {
      for (const id of [...story.writerIds, ...story.adapterIds]) {
        const known = catalogue?.writers.get(id);
        if (!known || profiles.has(id)) continue;
        profiles.set(id, { id, label: known.nameEn, bengaliLabel: known.nameBn, artwork: channel.defaultArtwork, curated: false });
      }
    }
    return [...profiles.values()].map((writer) => ({
      ...writer,
      group: catalogue?.writers.get(writer.id)?.kind ?? "literary",
      bengaliLabel: writer.bengaliLabel ?? catalogue?.writers.get(writer.id)?.nameBn,
    }));
  }, [catalogue, channel, channelStories]);

  const collectionsForWriter = useCallback((writerId: string) => collections.filter((entry) => (entry.writerId ?? (channel.writers?.length ? undefined : entry.id)) === writerId), [channel.writers, collections]);

  // A writer's stories: everything credited to them on this channel, plus their curated series.
  const storiesForWriter = useCallback((writerId: string) => {
    const seen = new Set<string>();
    const result: CatalogueStory[] = [];
    const add = (story: CatalogueStory) => {
      if (seen.has(story.id)) return;
      seen.add(story.id);
      result.push(story);
    };
    channelStories.filter((story) => story.writerIds.includes(writerId)).forEach(add);
    collectionsForWriter(writerId).forEach((entry) => storiesFor(entry).forEach(add));
    channelStories.filter((story) => story.adapterIds.includes(writerId)).forEach(add);
    return result;
  }, [channelStories, collectionsForWriter, storiesFor]);

  const writers = useMemo(
    () => writerProfiles
      .map((writer) => ({ writer, stories: storiesForWriter(writer.id) }))
      .filter(({ stories }) => !catalogue || stories.length > 0)
      .sort((a, b) => b.stories.length - a.stories.length || a.writer.label.localeCompare(b.writer.label)),
    [catalogue, storiesForWriter, writerProfiles],
  );

  // Recurring characters on this channel, from the catalogue's character tags.
  const characters = useMemo(() => {
    if (!catalogue) return [];
    const prefix = channel.id === "goppo-mirer-thek" ? "gmt" : "ss";
    return [...catalogue.characters.values()].map((character) => {
      const curated = channel.collections.find((entry) => entry.id === `${prefix}-${character.id}`);
      return {
        character,
        curated,
        artwork: curated?.artwork ?? channel.defaultArtwork,
        creators: character.creatorIds.map((id) => catalogue.writers.get(id)?.nameEn).filter((name): name is string => Boolean(name)),
        stories: channelStories.filter((story) => story.characters.includes(character.id)),
      };
    }).filter(({ stories }) => stories.length > 0);
  }, [catalogue, channel, channelStories]);
  const availableKinds = useMemo(
    () => (["stories", "all", "character", "writer", "genre", "original"] as const).filter((item) => {
      if (item === "stories") return Boolean(catalogue);
      if (item === "all") return true;
      if (item === "writer") return writers.length > 0;
      if (item === "character") return characters.length > 0 || collections.some((entry) => entry.kind === item);
      return collections.some((entry) => entry.kind === item);
    }),
    [catalogue, characters.length, collections, writers.length],
  );
  const activeKind: GuideKind = availableKinds.includes(kind) ? kind : "all";

  const visibleCollections = useMemo(
    () => collections.filter((entry) => (activeKind === "all" || entry.kind === activeKind) && (!needle || collectionSearchText(entry).includes(needle))),
    [activeKind, collections, needle],
  );
  const visibleWriters = useMemo(
    () => writers.filter(({ writer, stories }) => !needle || [writer.label, writer.bengaliLabel].filter(Boolean).join(" ").toLocaleLowerCase().includes(needle) || stories.some((story) => storyMatches(story, needle))),
    [needle, writers],
  );
  const writerRows = useMemo<DirectoryRow[]>(() => visibleWriters.map(({ writer, stories }) => ({
    id: writer.id,
    label: writer.label,
    bengaliLabel: writer.bengaliLabel,
    filter: writer.group ?? "literary",
    tag: writer.group === "studio" ? "Studio" : "Author",
    count: stories.length,
    latest: latestOf(stories),
  })), [visibleWriters]);

  const characterRows = useMemo<DirectoryRow[]>(() => characters
    .filter(({ character, creators, stories }) => !needle
      || [character.nameEn, character.nameBn, ...creators].filter(Boolean).join(" ").toLocaleLowerCase().includes(needle)
      || stories.some((story) => storyMatches(story, needle)))
    .map(({ character, creators, stories }) => ({
      id: character.id,
      label: character.nameEn,
      bengaliLabel: character.nameBn,
      sub: creators.join(" & "),
      filter: character.kind,
      tag: CHARACTER_KIND_LABELS[character.kind].one,
      count: stories.length,
      latest: latestOf(stories),
    })), [characters, needle]);

  // Story finder: each facet's counts reflect the other active filters.
  const finderMatches = useCallback((story: CatalogueStory, skip?: "programme" | "genre" | "bucket") => (
    (skip === "programme" || !programme || story.programme === programme)
    && (skip === "genre" || !genre || story.genres.includes(genre))
    && (skip === "bucket" || !bucket || story.bucket === bucket)
    && storyMatches(story, needle)
  ), [bucket, genre, needle, programme]);
  const finderStories = useMemo(() => channelStories.filter((story) => finderMatches(story)), [channelStories, finderMatches]);
  const facetCounts = useMemo(() => {
    const programmes = new Map<string, number>();
    const genres = new Map<Genre, number>();
    const buckets = new Map<DurationBucket, number>();
    for (const story of channelStories) {
      if (finderMatches(story, "programme")) programmes.set(story.programme, (programmes.get(story.programme) ?? 0) + 1);
      if (finderMatches(story, "genre")) story.genres.forEach((entry) => genres.set(entry, (genres.get(entry) ?? 0) + 1));
      if (finderMatches(story, "bucket")) buckets.set(story.bucket, (buckets.get(story.bucket) ?? 0) + 1);
    }
    return { programmes, genres, buckets };
  }, [channelStories, finderMatches]);
  const programmeOrder = useMemo(() => {
    const counts = new Map<string, number>();
    channelStories.forEach((story) => counts.set(story.programme, (counts.get(story.programme) ?? 0) + 1));
    return [...counts.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  }, [channelStories]);

  const collectionWriter = writers.find(({ writer }) => collectionsForWriter(writer.id).some((entry) => entry.id === collection.id))?.writer;
  const activeWriter = writers.find(({ writer }) => writer.id === selectedWriterId)?.writer ?? collectionWriter ?? writers[0]?.writer;
  const writerSeries = activeWriter ? collectionsForWriter(activeWriter.id) : [];
  const writerStories = useMemo(() => activeWriter ? storiesForWriter(activeWriter.id) : [], [activeWriter, storiesForWriter]);
  const writerMode = activeKind === "writer" && Boolean(activeWriter);
  const collectionCharacter = characters.find(({ curated }) => curated?.id === collection.id);
  const activeCharacter = characters.find(({ character }) => character.id === selectedCharacterId) ?? collectionCharacter ?? characters[0];
  const characterMode = activeKind === "character" && Boolean(activeCharacter);
  const finderMode = activeKind === "stories";
  const collectionStories = storiesFor(collection);

  const listStories = finderMode
    ? finderStories
    : writerMode && writerScope === "all"
    ? writerStories.filter((story) => storyMatches(story, needle))
    : characterMode && activeCharacter
    ? activeCharacter.stories.filter((story) => storyMatches(story, needle))
    : collectionStories.filter((story) => storyMatches(story, writerMode ? "" : needle));

  const finderLabel = [
    programme,
    genre ? GENRE_LABELS[genre].en : null,
    bucket ? BUCKET_LABELS[bucket].en : null,
  ].filter(Boolean).join(" · ") || `All ${channel.shortLabel} stories`;
  const group: StoryGroup = finderMode
    ? { stories: listStories, label: finderLabel, artwork: channel.defaultArtwork }
    : writerMode && writerScope === "all" && activeWriter
    ? { stories: listStories, label: activeWriter.label, artwork: activeWriter.artwork }
    : characterMode && activeCharacter
    ? { stories: listStories, label: activeCharacter.character.nameEn, artwork: activeCharacter.artwork }
    : { stories: listStories, label: collection.label, artwork: collection.artwork };
  const groupQueued = group.stories.length > 0 && group.stories.every(isQueued);
  const groupReady = group.stories.length > 0;

  const updateSeriesScroll = useCallback(() => {
    const tabs = seriesTabsRef.current;
    if (!tabs) return;
    const edgeTolerance = 2;
    setSeriesScroll({
      left: tabs.scrollLeft > edgeTolerance,
      right: tabs.scrollLeft + tabs.clientWidth < tabs.scrollWidth - edgeTolerance,
    });
  }, []);

  useEffect(() => {
    const tabs = seriesTabsRef.current;
    if (!tabs || !writerMode) {
      setSeriesScroll({ left: false, right: false });
      return;
    }

    tabs.scrollLeft = 0;
    const frame = window.requestAnimationFrame(updateSeriesScroll);
    const observer = new ResizeObserver(updateSeriesScroll);
    observer.observe(tabs);
    tabs.addEventListener("scroll", updateSeriesScroll, { passive: true });

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      tabs.removeEventListener("scroll", updateSeriesScroll);
    };
  }, [activeWriter?.id, updateSeriesScroll, writerMode, writerSeries.length]);

  const scrollSeries = (direction: -1 | 1) => {
    const tabs = seriesTabsRef.current;
    if (!tabs) return;
    tabs.scrollBy({ left: direction * Math.max(280, tabs.clientWidth * 0.72), behavior: "smooth" });
  };

  // The page's scroll container (the shell page) or, in the overlay, the guide itself.
  const scroller = () => rootRef.current?.closest<HTMLElement>(".shell-page") ?? null;
  const scrollToSelection = () => {
    if (singlePane) {
      haptic();
      const page = scroller();
      listScrollRef.current = page?.scrollTop ?? 0;
      setDetailOpen(true);
      return;
    }
    if (asPage || !window.matchMedia("(max-width: 900px)").matches) return;
    window.setTimeout(() => selectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };
  const selectCollection = (collectionId: string) => {
    onSelectCollection(collectionId);
    scrollToSelection();
  };
  const selectSeries = (collectionId: string) => {
    onSelectCollection(collectionId);
    setWriterScope("series");
  };
  const selectWriter = (writer: WriterProfile) => {
    setSelectedWriterId(writer.id);
    setWriterScope("all");
    scrollToSelection();
  };
  const selectWriterById = (writerId: string) => {
    const entry = writers.find(({ writer }) => writer.id === writerId);
    if (entry) selectWriter(entry.writer);
  };
  const selectCharacter = (characterId: string) => {
    setSelectedCharacterId(characterId);
    scrollToSelection();
  };
  const selectKind = (nextKind: GuideKind) => {
    setKind(nextKind);
    setDetailOpen(false);
    if (nextKind === "writer" && writers.length) {
      setSelectedWriterId((collectionWriter ?? writers[0].writer).id);
      setWriterScope("all");
    }
  };
  const filterCount = (item: GuideKind) => {
    if (item === "stories") return channelStories.length;
    if (item === "all") return collections.length;
    if (item === "writer") return writers.length;
    if (item === "character" && characters.length) return characters.length;
    return collections.filter((entry) => entry.kind === item).length;
  };
  const collectionCountLabel = (entry: StoryCollection) => {
    const count = catalogue ? `${storiesFor(entry).length} stories` : "Archive series";
    return `${count}${entry.sourceWriter ? ` · ${entry.sourceWriter}` : ""}`;
  };

  const heroArtwork = finderMode ? channel.defaultArtwork : writerMode ? activeWriter?.artwork : characterMode ? activeCharacter?.artwork : collection.artwork;
  const heroKind = finderMode ? "story finder" : writerMode ? "writer archive" : characterMode && activeCharacter ? `character · ${activeCharacter.creators.join(" & ")}` : collection.kind;
  const heroBengali = finderMode ? (genre ? GENRE_LABELS[genre].bn : channel.bengaliTitle) : writerMode ? activeWriter?.bengaliLabel : characterMode ? activeCharacter?.character.nameBn : collection.bengaliLabel;
  const heroName = finderMode ? finderLabel : writerMode ? activeWriter?.label : characterMode ? activeCharacter?.character.nameEn : collection.label;
  const heroDetail = !catalogue
    ? catalogueFailed ? "The story catalogue could not be loaded." : "Loading the story catalogue…"
    : `${group.stories.length} ${group.stories.length === 1 ? "story" : "stories"} · about ${totalHours(group.stories)} hours`;

  const searchPlaceholder = finderMode ? "Search titles, writers, characters" : "Search characters, writers, series or stories";

  // Phones: back (button, gesture or Android key) returns from a writer,
  // character or collection page to the list, where you left it.
  useBackLayer(singlePane && detailOpen && !finderMode, () => setDetailOpen(false));
  useEffect(() => {
    if (!singlePane) return;
    const page = scroller();
    if (!page) return;
    page.scrollTop = detailOpen && !finderMode ? 0 : listScrollRef.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailOpen]);
  useEffect(() => {
    if (!singlePane && detailOpen) setDetailOpen(false);
  }, [detailOpen, singlePane]);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const edgeSwipe = {
    onTouchStart: (event: TouchEvent) => {
      const touch = event.touches[0];
      swipeStart.current = touch.clientX < 28 ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchEnd: (event: TouchEvent) => {
      const origin = swipeStart.current;
      swipeStart.current = null;
      const touch = event.changedTouches[0];
      if (origin && touch.clientX - origin.x > 80 && Math.abs(touch.clientY - origin.y) < 60) setDetailOpen(false);
    },
  };

  const finderPanel = (
    <div className="finder-panel">
      <FinderGroup
        title="Programme"
        options={programmeOrder.map((value) => ({ value, label: value, count: facetCounts.programmes.get(value) ?? 0 }))}
        selected={programme}
        onSelect={setProgramme}
      />
      <FinderGroup
        title="Genre"
        options={GENRE_ORDER.map((value) => ({ value, label: GENRE_LABELS[value].en, sub: GENRE_LABELS[value].bn, count: facetCounts.genres.get(value) ?? 0 }))}
        selected={genre}
        onSelect={setGenre}
      />
      <FinderGroup
        title="Length"
        options={BUCKET_ORDER.map((value) => ({ value, label: BUCKET_LABELS[value].en, sub: BUCKET_LABELS[value].hint, count: facetCounts.buckets.get(value) ?? 0 }))}
        selected={bucket}
        onSelect={setBucket}
      />
    </div>
  );
  const activeFilterCount = [programme, genre, bucket].filter(Boolean).length;
  const showDetail = singlePane && (finderMode || detailOpen);

  return (
    <div
      className={asPage ? "programme-guide-page" : "programme-guide-overlay"}
      {...(asPage ? {} : { role: "dialog", "aria-modal": true, "aria-labelledby": "programme-guide-title" })}
    >
      <section ref={rootRef} className={`programme-guide${asPage ? " as-page" : ""}${singlePane ? " single-pane" : ""}${showDetail ? " show-detail" : ""}${detailOpen && !finderMode ? " drilled-in" : ""}`}>
        {asPage ? (
          <header className="page-header"><h1 id="programme-guide-title">Browse</h1></header>
        ) : <header className="guide-header">
          <div>
            <span className="guide-eyebrow"><Radio size={13} /> Station programme guide</span>
            <h2 id="programme-guide-title">Explore the broadcast archive</h2>
            <p>Find a familiar character, tune by writer, or narrow the whole archive by genre and length.</p>
          </div>
          <button type="button" className="guide-close" onClick={onClose} aria-label="Close programme guide"><X size={22} /></button>
        </header>}

        <div className="guide-controls">
          <div className="guide-channel-switcher" role="group" aria-label="Choose story channel">
            {CHANNELS.map((entry) => (
              <button key={entry.id} type="button" className={entry.id === channel.id ? "active" : ""} onClick={() => onSelectChannel(entry.id)} aria-pressed={entry.id === channel.id}>
                <span>{entry.frequency}</span><strong>{entry.shortLabel}</strong>
              </button>
            ))}
          </div>
          <label className="guide-search">
            <Search size={18} />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={searchPlaceholder} aria-label="Search the programme guide" />
            {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={15} /></button>}
          </label>
        </div>

        <div className="guide-filters" role="tablist" aria-label="Explore programmes by">
          {availableKinds.map((item) => (
            <button key={item} type="button" role="tab" aria-selected={activeKind === item} className={activeKind === item ? "active" : ""} onClick={() => selectKind(item)}>
              {FILTER_LABELS[item]}<span>{filterCount(item)}</span>
            </button>
          ))}
        </div>

        <div className="guide-body">
          <section className="guide-browse" aria-label={finderMode ? "Story filters" : "Programme collections"}>
            {finderMode ? (singlePane ? null : finderPanel) : (
              <>
                <div className="guide-section-title">
                  <div><span>Browse by {activeKind === "all" ? "collection" : activeKind}</span><strong>{writerMode ? `${writerRows.length} writers` : characterMode ? `${characterRows.length} characters` : `${visibleCollections.length} collections`} found</strong></div>
                </div>

                {writerMode ? (
                  <GuideDirectory rows={writerRows} filters={WRITER_FILTERS} activeId={activeWriter?.id} ready={Boolean(catalogue)} label="Writer type" onSelect={selectWriterById} />
                ) : characterMode ? (
                  <GuideDirectory rows={characterRows} filters={CHARACTER_FILTERS} activeId={activeCharacter?.character.id} ready={Boolean(catalogue)} label="Character type" onSelect={selectCharacter} />
                ) : <div className="guide-collection-grid">
                  {visibleCollections.map((entry) => (
                    <button key={entry.id} type="button" className={entry.id === collection.id ? "active" : ""} onClick={() => selectCollection(entry.id)} style={{ backgroundImage: `linear-gradient(180deg, transparent 20%, rgba(5, 8, 13, .96) 100%), url(${entry.artwork})` }}>
                      <span className="guide-card-kind">{entry.entityLabel ?? entry.kind}</span>
                      <span className="guide-card-copy">{entry.bengaliLabel && <small>{entry.bengaliLabel}</small>}<strong>{entry.label}</strong><em>{collectionCountLabel(entry)}</em></span>
                    </button>
                  ))}
                </div>}
                {(writerMode ? !writerRows.length : characterMode ? !characterRows.length : !visibleCollections.length) && <div className="guide-empty">No {writerMode ? "writers" : characterMode ? "characters" : "collections"} match “{query}”. Try another name or browse all programmes.</div>}
              </>
            )}
          </section>

          <section
            ref={selectionRef}
            className={`guide-selection${writerMode ? " writer-selection" : ""}`}
            aria-label={`${heroName ?? ""} stories`}
            {...(singlePane && detailOpen && !finderMode ? edgeSwipe : {})}
          >
            {singlePane && !finderMode && (
              <button type="button" className="page-back" onClick={() => setDetailOpen(false)}>
                <ChevronLeft size={22} /> {FILTER_LABELS[activeKind]}
              </button>
            )}
            {singlePane && finderMode && (
              <div className="finder-toolbar">
                <button type="button" className={activeFilterCount ? "active" : ""} onClick={() => setFiltersOpen(true)}>
                  <SlidersHorizontal size={15} /> Filters{activeFilterCount ? <em>{activeFilterCount}</em> : null}
                </button>
                {[programme, genre ? GENRE_LABELS[genre].en : null, bucket ? BUCKET_LABELS[bucket].en : null].filter(Boolean).map((label) => <span key={label}>{label}</span>)}
                {activeFilterCount > 0 && <button type="button" className="finder-clear" onClick={() => { setProgramme(null); setGenre(null); setBucket(null); }}>Clear</button>}
              </div>
            )}
            <div className="guide-selection-hero" style={{ backgroundImage: `linear-gradient(90deg, rgba(5,8,13,.98), rgba(5,8,13,.4)), url(${sizedArtwork(heroArtwork)})` }}>
              <span className="guide-selection-kind">Now tuned · {heroKind}</span>
              {heroBengali && <h3>{heroBengali}</h3>}
              <p className="guide-selection-name">{heroName}</p>
              <p>{heroDetail}</p>
              <div className="guide-selection-actions">
                <button type="button" className="guide-play" onClick={() => onPlayGroup(group, false)} disabled={!groupReady}><Play size={15} fill="currentColor" /> Play all</button>
                <button type="button" onClick={() => onPlayGroup(group, true)} disabled={!groupReady}><Shuffle size={15} /> Shuffle</button>
                <button type="button" onClick={() => onAddGroup(group)} disabled={!groupReady || groupQueued}>{groupQueued ? <Check size={15} /> : <ListPlus size={15} />} {groupQueued ? "Queued" : "Add all"}</button>
              </div>
            </div>

            {writerMode && writerSeries.length > 0 && <div className="guide-series-panel">
              <div className="guide-series-head">
                <span>Series in this archive</span>
                <div className="guide-series-navigation">
                  <em>{writerSeries.length} available</em>
                  {(seriesScroll.left || seriesScroll.right) && <div className="guide-series-scroll-buttons" aria-label="Scroll through series">
                    <button type="button" onClick={() => scrollSeries(-1)} disabled={!seriesScroll.left} aria-label="Show previous series"><ChevronLeft size={16} /></button>
                    <button type="button" onClick={() => scrollSeries(1)} disabled={!seriesScroll.right} aria-label="Show more series"><ChevronRight size={16} /></button>
                  </div>}
                </div>
              </div>
              <div ref={seriesTabsRef} className="guide-series-tabs">
                <button type="button" className={writerScope === "all" ? "active" : ""} onClick={() => setWriterScope("all")}><small>{writerStories.length} stories</small><strong>Every story</strong></button>
                {writerSeries.map((series) => <button key={series.id} type="button" className={writerScope === "series" && series.id === collection.id ? "active" : ""} onClick={() => selectSeries(series.id)}>{series.bengaliLabel && <small>{series.bengaliLabel}</small>}<strong>{series.label}</strong></button>)}
              </div>
            </div>}

            <div className="guide-episode-head">
              <span><Headphones size={14} /> {group.label}</span>
              <em>{catalogue ? `${listStories.length} ${listStories.length === 1 ? "story" : "stories"} · ${formatRuntime(listStories.reduce((sum, story) => sum + story.totalDurationSec, 0))}` : "Tuning archive"}</em>
            </div>
            {catalogue ? (
              <StoryList
                stationCode={stationCode}
                stories={listStories}
                currentStoryId={currentStoryId}
                emptyMessage={needle ? `No stories here match “${query}”.` : "No stories match these filters."}
                onSelect={(story) => onPlayStory(story, group)}
                onAdd={(story) => onAddStory(story, group)}
                isQueued={isQueued}
              />
            ) : (
              <div className="catalogue-loading"><span /> {catalogueFailed ? "Catalogue unavailable. Try reloading the page." : "Tuning the archive…"}</div>
            )}
          </section>
        </div>
      </section>
      {singlePane && (
        <BottomSheet open={filtersOpen} title="Filter stories" onClose={() => setFiltersOpen(false)}>
          {finderPanel}
          <button type="button" className="sheet-done" onClick={() => setFiltersOpen(false)}>
            Show {finderStories.length} {finderStories.length === 1 ? "story" : "stories"}
          </button>
        </BottomSheet>
      )}
    </div>
  );
}

interface FinderGroupProps<T extends string> {
  title: string;
  options: { value: T; label: string; sub?: string; count: number }[];
  selected: T | null;
  onSelect: (value: T | null) => void;
}

function FinderGroup<T extends string>({ title, options, selected, onSelect }: FinderGroupProps<T>) {
  return (
    <div className="finder-group" role="group" aria-label={title}>
      <div className="finder-group-head">
        <span>{title}</span>
        {selected && <button type="button" onClick={() => onSelect(null)}>Clear</button>}
      </div>
      <div className="finder-chips">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={option.value === selected ? "active" : ""}
            aria-pressed={option.value === selected}
            disabled={!option.count && option.value !== selected}
            onClick={() => onSelect(option.value === selected ? null : option.value)}
          >
            <strong>{option.label}</strong>
            {option.sub && <small>{option.sub}</small>}
            <span>{option.count}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
