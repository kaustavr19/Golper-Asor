// Harvests every upload and playlist from the channels behind the catalogue.
//
//   npm run catalogue:harvest
//
// Needs YOUTUBE_API_KEY in .env.local (never prefix it with VITE_, or Vite
// would ship it to the browser). Writes regenerable raw data to data/raw/.
// A full run costs a few hundred of the 10,000 free daily quota units.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAW_DIR = path.join(ROOT, "data", "raw");
const API = "https://www.googleapis.com/youtube/v3";
const KEY = process.env.YOUTUBE_API_KEY?.trim();

if (!KEY) {
  console.error("YOUTUBE_API_KEY is missing. Add it to .env.local (see docs/catalogue.md).");
  process.exit(1);
}

let quotaUsed = 0;

async function api(endpoint, params, attempt = 0) {
  const url = new URL(`${API}/${endpoint}`);
  for (const [name, value] of Object.entries({ ...params, key: KEY })) url.searchParams.set(name, value);
  const response = await fetch(url);
  quotaUsed += 1;
  if (response.ok) return response.json();

  const body = await response.json().catch(() => ({}));
  const reason = body.error?.errors?.[0]?.reason ?? response.statusText;
  if (response.status >= 500 && attempt < 3) {
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    return api(endpoint, params, attempt + 1);
  }
  if (response.status === 404 && endpoint === "playlistItems") return { items: [] };
  throw new Error(`${endpoint} failed (${response.status}): ${reason}`);
}

async function paginate(endpoint, params) {
  const items = [];
  let pageToken;
  do {
    const page = await api(endpoint, { ...params, maxResults: "50", ...(pageToken ? { pageToken } : {}) });
    items.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

const chunk = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

// PT1H2M3S -> 3723
function isoDurationToSeconds(iso = "") {
  const match = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const [, days = 0, hours = 0, minutes = 0, seconds = 0] = match.map((part) => Number(part ?? 0));
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

// The hand-curated collections in src/catalogue.ts are strong labels for the
// classifier, so keep a record of which curated collection each playlist is.
async function readCuratedCollections() {
  const source = await readFile(path.join(ROOT, "src", "catalogue.ts"), "utf8");
  const field = (line, name) => line.match(new RegExp(`\\b${name}: "([^"]*)"`))?.[1];
  return source
    .split("\n")
    .filter((line) => line.includes("playlistId:"))
    .map((line) => ({
      collectionId: field(line, "id"),
      label: field(line, "label"),
      kind: field(line, "kind"),
      sourceWriter: field(line, "sourceWriter"),
      playlistId: field(line, "playlistId"),
    }))
    .filter((entry) => entry.collectionId && entry.playlistId);
}

async function main() {
  const curated = await readCuratedCollections();
  console.log(`Read ${curated.length} curated collections from src/catalogue.ts`);

  const curatedPlaylists = [];
  for (const ids of chunk([...new Set(curated.map((entry) => entry.playlistId))], 50)) {
    const page = await api("playlists", { part: "snippet", id: ids.join(",") });
    curatedPlaylists.push(...page.items);
  }
  const channelIds = [...new Set(curatedPlaylists.map((playlist) => playlist.snippet.channelId))];

  const channels = [];
  for (const ids of chunk(channelIds, 50)) {
    const page = await api("channels", { part: "snippet,contentDetails,statistics", id: ids.join(",") });
    channels.push(...page.items.map((channel) => ({
      id: channel.id,
      title: channel.snippet.title,
      handle: channel.snippet.customUrl,
      uploadsPlaylistId: channel.contentDetails.relatedPlaylists.uploads,
      videoCount: Number(channel.statistics.videoCount),
    })));
  }
  channels.forEach((channel) => console.log(`Channel ${channel.title} (${channel.handle}): ${channel.videoCount} videos`));

  // Every playlist on each channel, plus curated playlists owned elsewhere.
  const playlistMap = new Map();
  const addPlaylist = (playlist) => playlistMap.set(playlist.id, {
    id: playlist.id,
    channelId: playlist.snippet.channelId,
    title: playlist.snippet.title,
    description: playlist.snippet.description,
    itemCount: playlist.contentDetails?.itemCount,
    curated: curated.filter((entry) => entry.playlistId === playlist.id).map(({ playlistId: _playlistId, ...entry }) => entry),
  });
  for (const channel of channels) {
    (await paginate("playlists", { part: "snippet,contentDetails", channelId: channel.id })).forEach(addPlaylist);
  }
  curatedPlaylists.filter((playlist) => !playlistMap.has(playlist.id)).forEach(addPlaylist);
  console.log(`Found ${playlistMap.size} playlists`);

  const memberships = new Map();
  const addMembership = (videoId, playlistId) => {
    if (!memberships.has(videoId)) memberships.set(videoId, new Set());
    if (playlistId) memberships.get(videoId).add(playlistId);
  };

  for (const channel of channels) {
    const uploads = await paginate("playlistItems", { part: "contentDetails", playlistId: channel.uploadsPlaylistId });
    uploads.forEach((item) => addMembership(item.contentDetails.videoId));
    console.log(`${channel.title}: ${uploads.length} uploads`);
  }

  let done = 0;
  for (const playlist of playlistMap.values()) {
    const items = await paginate("playlistItems", { part: "contentDetails", playlistId: playlist.id });
    playlist.videoIds = items.map((item) => item.contentDetails.videoId);
    playlist.videoIds.forEach((videoId) => addMembership(videoId, playlist.id));
    done += 1;
    if (done % 25 === 0) console.log(`Read ${done}/${playlistMap.size} playlists`);
  }

  const videos = [];
  for (const ids of chunk([...memberships.keys()], 50)) {
    const page = await api("videos", { part: "snippet,contentDetails,status", id: ids.join(",") });
    videos.push(...page.items.map((video) => ({
      id: video.id,
      channelId: video.snippet.channelId,
      channelTitle: video.snippet.channelTitle,
      title: video.snippet.title,
      description: video.snippet.description,
      tags: video.snippet.tags ?? [],
      publishedAt: video.snippet.publishedAt,
      durationSec: isoDurationToSeconds(video.contentDetails.duration),
      embeddable: video.status.embeddable,
      privacyStatus: video.status.privacyStatus,
      playlistIds: [...memberships.get(video.id)],
    })));
  }
  videos.sort((left, right) => left.publishedAt.localeCompare(right.publishedAt));

  const harvestedAt = new Date().toISOString();
  await mkdir(RAW_DIR, { recursive: true });
  const write = (name, data) => writeFile(path.join(RAW_DIR, name), `${JSON.stringify({ harvestedAt, ...data }, null, 2)}\n`);
  await write("channels.json", { channels });
  await write("playlists.json", { playlists: [...playlistMap.values()] });
  await write("videos.json", { videos });

  const unavailable = memberships.size - videos.length;
  console.log(`\nSaved ${videos.length} videos and ${playlistMap.size} playlists to data/raw/`);
  if (unavailable) console.log(`${unavailable} listed videos are private or deleted and were skipped`);
  console.log(`Used about ${quotaUsed} quota units`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
