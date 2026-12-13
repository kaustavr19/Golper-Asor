import type { CatalogueStory } from "./storyCatalogue";

/** One playable YouTube video: a whole story, or one part of a multi-part story. */
export interface Episode {
  id: string; // YouTube video id
  storyId: string;
  titleEn: string;
  titleBn?: string;
  writer?: string;
  adapter?: string; // radio adaptation, credited apart from the original author
  programme: string;
  part: number; // 1-based
  partCount: number;
  durationSec: number;
}

/** Where a queued episode was picked from, shown under its title in the queue. */
export interface EpisodeSource {
  channelId: string;
  label: string;
  artwork?: string;
}

export interface QueueEpisode extends Episode {
  source: EpisodeSource;
}

export function storyEpisodes(story: CatalogueStory, source: EpisodeSource): QueueEpisode[] {
  return story.parts.map((part, index) => ({
    id: part.videoId,
    storyId: story.id,
    titleEn: story.titleEn,
    titleBn: story.titleBn,
    writer: story.writerNames.join(", ") || undefined,
    adapter: story.adapterNames.join(", ") || undefined,
    programme: story.programme,
    part: index + 1,
    partCount: story.parts.length,
    durationSec: part.durationSec,
    source,
  }));
}

export const storiesToEpisodes = (stories: CatalogueStory[], source: EpisodeSource) =>
  stories.flatMap((story) => storyEpisodes(story, source));
