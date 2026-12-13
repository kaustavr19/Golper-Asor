// Turns the raw harvest into story records.
//
//   npm run catalogue:classify
//
// Inputs:  data/raw/*.json                 (from catalogue:harvest)
//          src/catalogue.ts                (hand-curated collections and writers)
//          data/curation/series.json       (how each recurring series is handled)
//          data/curation/overrides.json    (hand corrections; always win)
// Outputs: data/stories.json               (the catalogue the app reads)
//          data/curation/review.json       (stories the rules were unsure about)
//
// The script is deterministic: every manual decision lives in data/curation/,
// so re-running after a new harvest never loses a correction.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIN_STORY_SECONDS = 300;

const readJson = async (file, fallback) => existsSync(path.join(ROOT, file))
  ? JSON.parse(await readFile(path.join(ROOT, file), "utf8"))
  : fallback;

// ---------- text helpers ----------

const clean = (text = "") => text.normalize("NFKC").replace(/[​-‍﻿]/g, "").replace(/\s+/g, " ").trim();
const BENGALI = /[ঀ-৿]/;
const slug = (text) => clean(text).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const SURNAME_VARIANTS = [
  [/\b(?:bandopadhyay|bandopadhyaya|bandyopadhyaya|bandhopadhyay|banerjee|banerji)\b/g, "bandyopadhyay"],
  [/\b(?:chatterjee|chatterji|chattopadhyaya|chattopadhay)\b/g, "chattopadhyay"],
  [/\b(?:mukherjee|mukherji|mukhopadhay|mukhopadhyaya|mukhoapdhyay)\b/g, "mukhopadhyay"],
  [/\b(?:ganguly|ganguli|gangopadhay|gangopadhyaya|gangyopadhyay)\b/g, "gangopadhyay"],
  [/\b(?:roy)\b/g, "ray"],
  [/\b(?:thakur)\b/g, "tagore"],
  [/\bsharadindu\b/g, "saradindu"],
  [/\bsharat\b/g, "sarat"],
  [/\bsirshendu\b/g, "shirshendu"],
  [/\b(?:sharatchandra|saratchandra)\b/g, "sarat chandra"],
  [/\bbankimchandra\b/g, "bankim chandra"],
  [/\bbuddhadev\b/g, "buddhadeb"],
  [/\brabindra\s+nath\b/g, "rabindranath"],
  [/\bbibhuti\s*bhusan\b|\bbibhutibhusan\b/g, "bibhutibhushan"],
  [/\bhemendrakumar\b/g, "hemendra kumar"],
  [/\bbibhuti\s+bhushan\b/g, "bibhutibhushan"],
  [/\b(?:bibhutibhuson|bhibhutibhusan)\b/g, "bibhutibhushan"],
  [/\bniharranjan\b/g, "nihar ranjan"],
  [/\bhimadrikishore\b/g, "himadri kishore"],
  [/\bnarendra\s+nath\b/g, "narendranath"],
  [/\bshailajananda\b/g, "sailajananda"],
  [/\bbaishali\b/g, "baisali"],
  [/\balan\s+poe\b/g, "allan poe"],
  [/\bnasker\b/g, "naskar"],
];
const fold = (text = "") => {
  let value = clean(text).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[’'`.]/g, "").replace(/[^a-z0-9ঀ-৿]+/g, " ").trim();
  for (const [pattern, replacement] of SURNAME_VARIANTS) value = value.replace(pattern, replacement);
  return value;
};

// A spelling-proof key for people's names: honorifics dropped, surname
// variants folded (Banerjee = Bandyopadhyay, Mandal = Mondal, Chakrabarti =
// Chakraborty), then vowels and h removed so "Suddhasatwa" = "Shuddhasattwa".
const NAME_KEY_VARIANTS = [
  [/\b(?:late|dr|sri|shri|sree|smt|mirchi|rj|sir)\b/g, " "],
  [/\b(?:badyopadhyay|bandhyopadhyay|bandyopadhay|banerje)\b/g, "bandyopadhyay"],
  [/\bmukhopahdyay\b/g, "mukhopadhyay"],
  [/\b(?:gangapadhyay|gangopadhyay)\b/g, "gangopadhyay"],
  [/\b(?:mandal|mondol|mandol)\b/g, "mondal"],
  [/\b(?:chakrabarti|chakraborti|chakravarty|chakrabarty|chakroborty)\b/g, "chakraborty"],
  [/\b(?:chowdhury|choudhury|chaudhuri|chaudhury|roychowdhury)\b/g, "chowdhury"],
  [/\b(?:parasharuram|parasuram|parushuram|rajsekhar basu|rajeshekhar basu|rajshekhar basu)\b/g, "parashuram"],
  [/\brabindranatha\b/g, "rabindranath"],
  [/\bniharanjan\b/g, "nihar ranjan"],
];
const nameKey = (name = "") => {
  let value = fold(name.replace(/\(.*?\)/g, " "));
  for (const [pattern, replacement] of NAME_KEY_VARIANTS) value = value.replace(pattern, replacement);
  return value.split(/\s+/).filter(Boolean).map((word) => word.replace(/[aeiouyhw]+/g, "").replace(/(.)\1+/g, "$1")).join(" ");
};

const splitTitle = (title) => clean(title)
  .split(/\s*[|।]\s*|\s+[–—-]\s+/)
  .map((segment) => segment.replace(/^#/, "").trim())
  .filter(Boolean);

// ---------- programmes ----------

const PROGRAMMES = [
  ["GMT Shorts", /gmt\s*shorts/i],
  ["GMT Onstage", /gmt\s*onstage|onstage/i],
  ["Golpo Mancho", /golpo\s*mancho|গল্পমঞ্চ/i],
  ["Goppo Mir-er Thek", /goppo\s*mir|গপ্পো\s*মীর|গপ্পোমীর/i],
  ["Friday Classics", /friday\s*classics?/i],
  ["Golpo Goldmine", /golpo\s*goldmine|audio\s*serial/i],
  ["Haar Heem Horror", /haar\s*heem|হাড়\s*হিম/i],
  ["Times of Puraan", /times\s*of\s*puraan/i],
  ["Sunday Suspense", /sunday\s*suspense|sundaysuspense|সানডে\s*সাসপেন্স/i],
  ["Mirchi Bangla Originals", /mirchi\s*bangla\s*originals?|mirchi\s*original/i],
];

function detectProgramme(video, playlistTitles) {
  const text = `${video.title} ${playlistTitles.join(" ")}`;
  const titleHit = PROGRAMMES.find(([, pattern]) => pattern.test(video.title));
  if (titleHit) return titleHit[0];
  const listHit = PROGRAMMES.find(([, pattern]) => pattern.test(text));
  if (listHit) return listHit[0];
  return video.channelTitle === "Mir Afsar Ali" ? "Goppo Mir-er Thek" : "Mirchi Bangla Originals";
}

// ---------- genres ----------

const GENRE_PATTERNS = [
  ["detective", /detective|goyenda|goenda|গোয়েন্দা|whodunn?it|feluda|byomkesh|sherlock|poirot|kiriti|eken\s*babu|kakababu/i],
  ["horror", /horror|ghost|bhoot|bhooter|bhuter|ভূত|ভৌতিক|অলৌকিক|supernatural|haunted|tantrik|ডাইনি|dracula|vampire/i],
  ["thriller", /thriller|crime|murder|খুন|রহস্য|mystery|psychological/i],
  ["adventure", /adventure|অভিযান|abhijan|treasure|গুপ্তধন|guptodhon|guptadhan/i],
  ["historical", /historical|history|ঐতিহাসিক|itihas|epic/i],
  ["comedy", /comedy|comic|funny|হাসির|hasir|humou?r|nonsense/i],
  ["romance", /romantic|romance|love\s*stor|\bprem\b|premer|প্রেমের|ভালোবাসা/i],
  ["drama", /(?<!audio\s)(?<!radio\s)\bdrama\b|social\s*stor|family\s*stor/i],
  ["science-fiction", /sci-?fi|science\s*fiction|কল্পবিজ্ঞান|shonku|শঙ্কু/i],
  ["fantasy", /fairy|রূপকথা|fantasy|arabian\s*nights|আরব্য\s*রজনী|children|ছোটদের/i],
  ["mythology", /puraan|mytholog|mahabharat|মহাভারত|ramayan|devotional|krishna\s*katha|কৃষ্ণ|kali\s*katha|mahakali/i],
];

// Programme names contain genre-like words ("Suspense", "Horror", "Originals").
const stripProgrammeWords = (text) => text.replace(/sunday\s*suspense|haar\s*heem\s*horror|times\s*of\s*puraan|golpo\s*goldmine|friday\s*classics?/gi, " ");

function genresIn(text) {
  const value = stripProgrammeWords(text);
  return GENRE_PATTERNS.filter(([, pattern]) => pattern.test(value)).map(([genre]) => genre);
}

// ---------- writers ----------

async function readCatalogueSource() {
  const source = await readFile(path.join(ROOT, "src", "catalogue.ts"), "utf8");
  const field = (line, name) => line.match(new RegExp(`\\b${name}: "([^"]*)"`))?.[1];
  const writers = source.split("\n")
    .filter((line) => /^\s*\{ id: "[^"]+", label: "[^"]+", bengaliLabel: "[^"]+", artwork/.test(line))
    .map((line) => ({ id: field(line, "id"), nameEn: field(line, "label"), nameBn: field(line, "bengaliLabel") }));
  const collections = source.split("\n")
    .filter((line) => /\bplaylistId: "/.test(line))
    .map((line) => ({
      id: field(line, "id"),
      label: field(line, "label"),
      kind: field(line, "kind"),
      sourceWriter: field(line, "sourceWriter"),
      writerId: field(line, "writerId"),
      playlistId: field(line, "playlistId"),
    }));
  return { writers, collections };
}

class WriterIndex {
  constructor(writers) {
    this.byId = new Map();
    this.matchers = [];
    writers.forEach((writer) => this.add(writer));
  }

  rejected = new Set();
  byKey = new Map();

  add(writer, aliases = []) {
    if (!this.byId.has(writer.id)) this.byId.set(writer.id, { ...writer });
    for (const name of [writer.nameEn, ...aliases, ...(writer.aliases ?? [])].filter(Boolean)) {
      const key = nameKey(name);
      if (key && !this.byKey.has(key)) this.byKey.set(key, writer.id);
      const words = key.split(" ");
      if (words.length > 2 && !this.byKey.has(`${words[0]} ${words.at(-1)}`)) this.byKey.set(`${words[0]} ${words.at(-1)}`, writer.id);
    }
    for (const name of [writer.nameEn, writer.nameBn, ...aliases, ...(writer.aliases ?? [])].filter(Boolean)) {
      const key = fold(name.replace(/\(.*?\)/g, ""));
      if (key.length >= 5) this.matchers.push({ key, id: writer.id });
    }
    this.matchers.sort((left, right) => right.key.length - left.key.length);
  }

  // Exact match of a whole title segment.
  matchSegment(segment) {
    const key = fold(segment.replace(/\(.*?\)/g, ""));
    return this.matchers.find((matcher) => matcher.key === key)?.id;
  }

  // Any known writer named somewhere in free text.
  findIn(text) {
    const haystack = ` ${fold(text)} `;
    return this.matchers.find((matcher) => haystack.includes(` ${matcher.key} `))?.id;
  }

  // A name the catalogue has not met yet, e.g. the writer of an original drama.
  resolveName(name) {
    const trimmed = clean(name).replace(/[’']s\b.*$/, "").replace(/[.,;:]+$/, "").replace(/^(?:late|dr\.?|sri|shri)\s+/i, "").replace(/\b([A-Z])\.(?=[A-Z])/g, "$1. ");
    if (trimmed.length < 4 || trimmed.split(" ").length > 5 || NOT_A_WRITER.test(trimmed) || this.rejected.has(fold(trimmed))) return undefined;
    const key = nameKey(trimmed);
    const words = key.split(" ");
    const known = this.matchSegment(trimmed) ?? this.findIn(trimmed) ?? this.byKey.get(key)
      ?? (words.length > 2 ? this.byKey.get(`${words[0]} ${words.at(-1)}`) : undefined);
    if (known) return known;
    const id = slug(trimmed);
    if (!id) return undefined;
    this.add({ id, nameEn: trimmed, discovered: true });
    return id;
  }

  list() {
    return [...this.byId.values()].map(({ id, nameEn, nameBn, kind }) => ({ id, nameEn, ...(nameBn ? { nameBn } : {}), ...(kind ? { kind } : {}) }));
  }
}

const TITLE_BY = /^(.+?)\s+by\s+(.+)$/i;

// ---------- description credits ----------
// Audio dramas credit two different people: who wrote the original story and
// who wrote the audio script. The catalogue files a story under the original
// author and keeps the scriptwriter as its adapter.
// "Original story by X", "Story by X", "Based on a story by X", "মূল গল্প – X".
const ORIGINAL_EXPLICIT = /^\s*(?:original\s+stor(?:y|ies)\s*(?:by\b)?|stor(?:y|ies)\s+(?:written\s+)?by\b|based\s+on\s+(?:a\s+|the\s+)?(?:short\s+)?(?:story|novel|work)s?\s+(?:written\s+)?by\b|from\s+the\s+(?:story|novel)\s+by\b|মূল\s*(?:গল্প|কাহিনি|কাহিনী))\s*[-–—:]*\s*(.+)$/i;
// "Mirchi Bangla presents D.H. Lawrence’s provocative masterpiece …"
const PRESENTS_AUTHOR = /\bpresents\s+((?:[A-Z][A-Za-z.]*\.?\s*){1,4}?)[’']s\s/;
// "Story – X" / "কাহিনি: X" also introduces story titles, so X must be a known writer.
const ORIGINAL_BARE = /^\s*(?:stor(?:y|ies)|কাহিনি|কাহিনী|গল্প)\s*[-–—:]+\s*(.+)$/i;
// People who wrote the piece itself (in-house originals): can stand as the writer.
const AUTHOR_CREDIT = /^\s*(?:written|penned|writer|story\s*(?:&|and)\s*(?:script|screenplay)|script(?:ed)?|script\s*writer|screenplay|লেখা|লেখক|কলমে|চিত্রনাট্য)\s*(?:by\b)?\s*[-–—:]*\s*(?:by\b)?\s*[-–—:]*\s*(.+)$/i;
// People who adapted, translated or dramatised someone else's story: adapter only.
const ADAPTER_CREDIT = /^\s*(?:(?:radio|audio)\s+)?(?:adapt(?:ed|ation)|translat(?:ed|ion)|dramati[sz](?:ed|ation)|নাট্যরূপ|রূপান্তর|অনুবাদ)(?:\s*(?:&|and)\s*(?:adapt(?:ed|ation)|translat(?:ed|ion)|script|screenplay|dramati[sz]ation))?\s*(?:by\b)?\s*[-–—:]*\s*(?:by\b)?\s*[-–—:]*\s*(.+)$/i;
// Credit words that are roles, not names ("Story Supervision", "Plot", "Narration").
const ROLE_WORD = /^(?:plot|supervision|introduction|oversight|adapted|adaptation|narration|narrator|direction|director|presenter|presentation|mentoring|mentor|team|word\s*doc|concept|idea|research|design|script|screenplay|music|sound|voice|cast|production|producer|editing|editor|translation|translator)\b/i;

// Lines that name performers and crew, never the writer.
const CAST_LINE = /^\s*(?:narrat|voice|cast|sound|music|mix|edit|record|produc|direct|host|present|concept|special\s+thanks|thanks|feat|ft\b|featuring|starring|guest|artwork|illustrat|poster|camera|video|singer|song|lyrics|creative|rupai|character)/i;
const ROLE_LINE = /^\s*[^:\-–—]{2,40}\s*[-–—:]\s*(?:mirchi\s+)?[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?\s*$/;

function cleanCreditName(raw) {
  let name = raw
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^[\s"“'‘(@]+|[\s"”'’).,;!]+$/g, "")
    .replace(/^(?:mirchi|rj|dr\.?|sri|shri)\s+/i, "")
    .split(/\s*(?:,|&|\band\b|\||\/|\s-\s|\(|।)\s*/)[0]
    .trim();
  name = name.replace(/[’']s\b.*$/, "").trim();
  return name;
}

/**
 * Credit names read from the description: original (who wrote the story),
 * bare (a "Story – X" line, trusted only for known writers), author (who wrote
 * this piece) and adapter (who adapted or translated it).
 */
// Consonant skeleton: "Ek Ratri" and "Ek Raatri" compare equal.
const skeleton = (text) => fold(text).replace(/[aeiouyh\s]+/g, "");

function parseDescriptionCredits(description = "", titles = [], fullTitle = "") {
  const titleKeys = new Set(titles.filter(Boolean).map(fold));
  const titleSkeletons = titles.filter(Boolean).map(skeleton).filter(Boolean);
  // Explicit credits only need to differ from the story title; a bare "Story – X"
  // must not appear in the YouTube title at all (which often holds the story name).
  const isTitle = (name, bare) => titleKeys.has(fold(name))
    || titleSkeletons.some((title) => skeleton(name).length >= 3 && title === skeleton(name))
    || (bare && skeleton(name).length >= 3 && skeleton(fullTitle).includes(skeleton(name)));
  const credits = {};
  for (const line of description.split("\n").slice(0, 40)) {
    if (CAST_LINE.test(line)) continue;
    for (const [role, pattern] of [["original", ORIGINAL_EXPLICIT], ["adapter", ADAPTER_CREDIT], ["author", AUTHOR_CREDIT], ["bare", ORIGINAL_BARE]]) {
      if (credits[role]) continue;
      const match = line.match(pattern);
      if (!match) continue;
      const name = cleanCreditName(match[1]);
      if (!name || ROLE_WORD.test(name) || isTitle(name, role === "bare") || !NAME_LIKE.test(name) || name.split(/\s+/).length > 4 || /\d/.test(name)) continue;
      credits[role] = name;
      break; // one role per line
    }
  }
  if (!credits.original) {
    const presented = description.slice(0, 300).match(PRESENTS_AUTHOR)?.[1]?.trim();
    // …unless that person is the narrator or a performer ("Narration – X").
    const performer = presented && description.split("\n").some((line) => (CAST_LINE.test(line) || ROLE_LINE.test(line)) && fold(line).includes(fold(presented)));
    if (presented && !performer && !/^(?:Mirchi|Sunday|Friday|Golpo|Haar|Times|Goppo|Bengali|Bangla|A|An|The)\b/.test(presented) && !isTitle(presented, false)) credits.original = presented;
  }
  return credits;
}

/** The description with performer and crew lines removed, for name spotting. */
const descriptionWithoutCast = (description = "") =>
  description.split("\n").filter((line) => !CAST_LINE.test(line) && !ROLE_LINE.test(line)).join("\n");

// ---------- segment roles ----------

const GENERIC_SEGMENT = /^(?:mirchi\s*bangla(?:\s+(?:audio\s+stor(?:y|ies)|originals?|serial|archives|podcasts?))?|mirchi\s*golpo\s*goldmine|radio\s*mirchi|bengali|bangla|full\s*story|full\s*episode|audio\s*(?:story|stories|drama|serial)|(?:bengali|bangla)\s+(?:audio\s+)?(?:story|stories|drama|serial|golpo|galpo|audio\s+story|audio\s+drama|audio\s+serial)|maha\s*episode|best\s+of.*|back\s*(?:2|to)\s*back|world\s+classics.*|classics?|special|new\s+episode|season\s*\w+|s[o0]?\d{1,2}|(?:ep|episode|part)\s*[-.:]?\s*\d+|mon\s*-\s*fri.*|wed\s*-\s*fri.*|mirvana|mir|mir\s+afsar\s+ali)$/i;
const GENRE_SEGMENT = /\b(?:story|stories|drama|thriller|golpo|galpo|katha|series)\b$/i;
// Episode numbers, with seasons and books folded in so "Season 2 | EP 1" or
// "Part 2 | Episode 1" sorts after every episode of season or book one.
function partNumberOf(rawTitle) {
  const title = rawTitle.replace(/[০-৯]/g, (digit) => String("০১২৩৪৫৬৭৮৯".indexOf(digit)));
  const episode = title.match(/\b(?:ep|episode)\.?\s*[-:]?\s*(\d{1,3})\b|পর্ব\s*[-:]?\s*(\d{1,3})/i);
  const book = title.match(/\bseason\s*(\d{1,2})\b|\bpart\s*(\d{1,2})\b/i);
  if (episode && book && /season/i.test(book[0]) || episode && book && book.index < episode.index) {
    return Number(book[1] ?? book[2]) * 1000 + Number(episode[1] ?? episode[2]);
  }
  const any = title.match(PART_NUMBER);
  return any ? Number(any[1] ?? any[2]) : undefined;
}

const PART_NUMBER = /\b(?:ep|episode|part|pt)\.?\s*[-:]?\s*(\d{1,3})\b|পর্ব\s*[-:]?\s*(\d{1,3})/i;
const COMPILATION = /full\s*story|back\s*(?:2|to)\s*back|marathon|maha\s*episode|best\s+of|all\s+episodes|compilation/i;
const MULTI_STORY = /best\s+of|back\s*(?:2|to)\s*back|marathon|\band\s+more\b|&\s*more/i;
const TRAILING_CREDIT = /^(.+?)\s*\(([^)]+)\)\s*$/;
const NAME_LIKE = /^(?:[A-Z][A-Za-z.’'-]*\.?\s+){0,3}[A-Z][A-Za-z.’'-]+(?:\s*\([A-Za-z .]+\))?$|^[ঀ-৿\s.]+$/;
const NOT_A_WRITER = /^(?:finale|sunday|suspense|golpo|goldmine|friday|haar|times|goppo|gmt|premdotcom|mirchi|mir|radio|bangla|bengali|kolkata|india|season|episode|part|special|classics?|originals?|world|new|best|story|audio)\b|\bmirchi\b|\bbangla\b/i;
// Programmes written in-house rather than adapted from published stories.
const IN_HOUSE_PROGRAMMES = new Set(["Haar Heem Horror", "PremDotCom", "Mirchi Bangla Originals", "GMT Shorts", "GMT Onstage"]);
// Curated character playlists that also hold other stories.
const MIXED_CHARACTER_LISTS = new Set(["ss-kiriti"]);
const NAMED_WRITER_PROGRAMMES = new Set(["Sunday Suspense", "Friday Classics", "Golpo Goldmine", "Golpo Bari", "Golpo Mancho"]);
const CHARACTER_GENRES = {
  "ss-feluda": ["detective"], "ss-byomkesh": ["detective"], "ss-kiriti": ["detective", "horror"], "ss-eken": ["detective", "comedy"],
  "ss-sherlock": ["detective"], "ss-kakababu": ["adventure", "detective"], "ss-shonku": ["science-fiction", "adventure"],
  "ss-taranath": ["horror"], "ss-tenida": ["comedy"],
};
const NOT_A_STORY = /pujabarshiki|vlogs?\b|back\s*(?:2|to)\s*back|adda\b|through\s+the\s+eyes|স্মৃতিচারণ|roundtable|lookback|cast\s*&\s*crew|first\s*broadcast|secret\s*stories|cazz\s*talks|talk\s*(?:jhal|ঝাল)|নিজের\s*গপ্পো|mirchi\s*bangla\s*archives|at\s+radio\s+mirchi|radio\s*mirchi\s*98\.3\s*fm\s*its\s*hot|job\s*swap|gyan\s*puppy|cholo\s*bosa\s*ja+k|puj[oa]\s*kotha|pujokotha|parar\s*pujo|extraordinary\s*women|unpaused|grand\s*finale|behind[-\s]the[-\s]scenes|reveals\s+big|\bvs\b|thank\s*you\s*বলতে|কথা\s*বল(?:ছেন|েছেন)|তথ্য\s*জানালেন|releasing|iti\s*ayantika|jokhon\s*geyechile|him\s*noy\s*heem|koitase|ব্লকবাস্টার|শুভেচ্ছা|সম্ভাষণ|comedy\s*show|in\s+conversation|folk\s*studio|jukebox|\bmusic\b|\bsongs?\b|পুজোকথা|stand-?up|danran\s*haschi|deep['’]?\s*thoughts|podcast|interview|talk\s*jhaal|choloboshajaak|chalo\s*bosa\s*jaak|unpopular\s*opinion|what\s*the\s*comment|babu\s*ki\s*kotha|\bbts\b|behind\s*the\s*scenes|trailer|teaser|promo|#shorts|\blive\b|লাইভ|ঘোষণা|announcement|unboxing|collectible|reaction|bookshelf/i;
const CAST_SEGMENT = /^(?:ft\.?|feat\.?|featuring)\b|^(?:[A-Z][a-z]+(?:\s*[,&]\s*|\s+and\s+)){1,}[A-Z][a-z]+$|^mirchi\s+[a-z]+(?:\s*[,&]\s*mirchi\s+[a-z]+)*$/i;

// Credit lines such as "Goppo Mir er Thek Episode 17 – Sarat Chandra Chattopadhyay’s ‘Ramer Sumati’",
// "Episode 12– Rajshekhar Basu’s (Parashuram) story “Kashinath-er Janmantor”" or
// "Episode 18 – ‘Rajarshi (Part 1)’ based on Rabindranath Tagore’s novel".
const OPEN_QUOTE = /[‘'"“]/;
const QUOTED_TEXT = /[‘'"“]([^’"”]+?)[’'"”](?=\s|$|[,.(–—-])/;

function parseGmtCredit(description = "") {
  const line = description.split("\n").find((text) => /(?:Thek|Shorts|Onstage)?\s*(?:Special\s+)?(?:Episode|EP)\b[^–—\n]{0,12}[–—-]/i.test(text) && !/^\s*EPISODE\s*\d+\s*$/.test(text));
  if (!line) return undefined;
  let rest = clean(line.replace(/^.*?(?:Episode|EP)\b[^–—-]{0,12}[–—-]\s*/i, "")).replace(/\s+Directed by.*$/i, "");
  let part;
  const takePart = (text) => text.replace(/\s*(?:\(\s*Part\s*(\d+)\s*\)|[–—-]\s*Part\s*(\d+))/i, (_, a, b) => { part = Number(a ?? b); return ""; });
  rest = rest.replace(/^based on\s+/i, "");
  let writer;
  let title;
  if (OPEN_QUOTE.test(rest[0])) {
    title = rest.match(QUOTED_TEXT)?.[1];
    writer = rest.match(/based on\s+(.+?)[’']s?\b/i)?.[1];
  } else {
    const possessive = rest.match(/^(.+?)[’']s?\s+(.*)$/);
    if (!possessive) return undefined;
    writer = possessive[1];
    const after = possessive[2].replace(/^\([^)]*\)\s*/, "").replace(/^(?:short\s+)?(?:story|novel|classic|tale)\s*/i, "");
    title = after.match(QUOTED_TEXT)?.[1] ?? after.split(/\s+[–—]\s+|\s{2,}/)[0];
  }
  if (!title || !writer || writer.length > 60) return undefined;
  title = takePart(clean(title))
    .replace(/\s*[–—-]\s*(?:Episode\s*(\d+)|(\d+)(?:st|nd|rd|th)\s*&\s*Final\s*(?:Episode|Part)|(?:Prothom|Dwitiyo|Tritiyo|Choturtho)(?:\s+o\s+Shesh)?\s+Porbo)$/i, (match, a, b) => {
      part = Number(a ?? b) || ({ prothom: 1, dwitiyo: 2, tritiyo: 3, choturtho: 4 })[match.match(/prothom|dwitiyo|tritiyo|choturtho/i)?.[0].toLowerCase()] || part;
      return "";
    }).replace(/\s*[–—-]\s*(?:The\s+)?(?:Complete Story|Second\s*&\s*Final Part|Final Part)$/i, "").trim();
  writer = clean(writer.replace(/^(?:Pandit|Sir)\s+/, "").replace(/\s*\([^)]*\)/, ""));
  if (!title || title.length > 80) return undefined;
  return { writer, title, part };
}

// A segment that is only a recurring character's name ("Feluda", "ফেলুদা") is a series tag, not the title.
const CHARACTER_SEGMENT = /^(?:feluda|ফেলুদা|byomkesh(?:\s+bakshi)?|ব্যোমকেশ(?:\s+বক্সী)?|(?:professor\s+)?shonku|(?:প্রফেসর\s+)?শঙ্কু|taranath(?:\s+tantrik)?|তারানাথ(?:\s+তান্ত্রিক)?|kakababu|কাকাবাবু|tenida|টেনিদা|eken\s*babu|একেন\s*বাবু|kiriti(?:\s+roy)?|কিরীটী(?:\s+রায়)?|sherlock\s+holmes|শার্লক\s+হোমস|mitin\s*mashi|মিতিন\s*মাসি|tarini\s*khuro|তারিণীখুড়ো|father\s+brown|colonel|কর্নেল|daroga\s+priyonath|দারোগা\s+প্রিয়নাথ|prokhor\s+rudra|প্রখর\s+রুদ্র|ghanada|ঘনাদা|prof\.?\s*shonku|pagla\s*dashu|পাগলা\s*দাশু)$/i;

function pickTitle(segments, ctx) {
  let titleEn;
  let titleBn;
  let fallback; // a character tag or "Duti Bhooter Galpo"-style segment, used only if nothing better turns up
  for (const raw of segments) {
    const segment = raw.replace(/\s*(?:feat\.?|ft\.?|featuring)\s.*$/i, "").replace(PART_NUMBER, "").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").replace(/[\s:–-]+$/, "").trim();
    if (!segment || GENERIC_SEGMENT.test(segment)) continue;
    if (PROGRAMMES.some(([, pattern]) => pattern.test(segment)) && fold(segment).split(" ").length <= 4) continue;
    if (ctx.seriesKeys.has(fold(segment))) continue;
    if (ctx.writers.matchSegment(segment)) continue;
    if (GENRE_SEGMENT.test(segment) && genresIn(segment).length) {
      if (fold(segment).split(" ").some((word) => !GENERIC_WORDS.has(word))) fallback ??= segment;
      continue;
    }
    if (CAST_SEGMENT.test(segment)) continue;
    if (CHARACTER_SEGMENT.test(segment)) {
      fallback ??= segment;
      continue;
    }
    if (BENGALI.test(segment)) {
      titleBn ??= segment;
      continue;
    }
    titleEn ??= segment;
    if (titleEn && titleBn) break;
  }
  if (fallback && !titleEn && !titleBn) {
    if (BENGALI.test(fallback)) titleBn = fallback;
    else titleEn = fallback;
  }
  return { titleEn, titleBn };
}

const GENERIC_WORDS = new Set("bangla bengali audio horror thriller romantic romance comedy drama story stories golpo galpo goppo series mirchi detective mystery crime true love ghost bhoot bhooter bhuter premer rohosyo rahasya psychological historical classic classics".split(" "));

// ---------- main ----------

async function main() {
  const { videos } = await readJson("data/raw/videos.json", { videos: [] });
  const { playlists } = await readJson("data/raw/playlists.json", { playlists: [] });
  if (!videos.length) throw new Error("No harvest found. Run npm run catalogue:harvest first.");

  const { writers: catalogueWriters, collections } = await readCatalogueSource();
  const seriesConfig = (await readJson("data/curation/series.json", { series: [] })).series;
  const overrides = await readJson("data/curation/overrides.json", { writers: [], videos: {}, stories: {} });
  // Recurring characters (data/curation/characters.json).
  const characterList = (await readJson("data/curation/characters.json", { characters: [] })).characters.map((character) => ({
    ...character,
    titleRe: new RegExp(character.title, "i"),
    castRe: character.cast ? new RegExp(character.cast, "i") : undefined,
  }));
  const charactersById = new Map(characterList.map((character) => [character.id, character]));
  const writerGenreMap = new Map(Object.entries((await readJson("data/curation/writer-genres.json", { writers: {} })).writers).map(([name, genres]) => [fold(name.replace(/\(.*?\)/g, "")), genres]));

  const writers = new WriterIndex(catalogueWriters);
  (overrides.writers ?? []).forEach((writer) => writers.add(writer, writer.aliases));
  (overrides.notWriters ?? []).forEach((name) => writers.rejected.add(fold(name)));
  collections.filter((entry) => entry.sourceWriter && !entry.writerId).forEach((entry) => writers.resolveName(entry.sourceWriter));

  const playlistById = new Map(playlists.map((playlist) => [playlist.id, playlist]));
  const collectionByPlaylist = new Map();
  collections.forEach((entry) => collectionByPlaylist.set(entry.playlistId, [...(collectionByPlaylist.get(entry.playlistId) ?? []), entry]));

  const seriesByKey = new Map();
  for (const rule of seriesConfig) for (const key of [rule.lead, ...(rule.aliases ?? [])].filter(Boolean)) seriesByKey.set(fold(key), rule);
  const patternRules = seriesConfig.filter((rule) => rule.pattern).map((rule) => ({ rule, pattern: new RegExp(rule.pattern, "i") }));
  const ctx = { writers, seriesKeys: new Set(seriesByKey.keys()) };

  const excluded = [];
  const drafts = [];
  const unmatchedLeads = new Map();

  for (const video of videos) {
    const override = overrides.videos?.[video.id] ?? {};
    if (video.durationSec < MIN_STORY_SECONDS && !override.include) continue;
    if (video.privacyStatus !== "public" || video.embeddable === false) {
      excluded.push({ videoId: video.id, reason: "unavailable", title: video.title });
      continue;
    }

    const segments = splitTitle(video.title);
    const lead = fold(segments[0] ?? "");
    const rule = override.series
      ? seriesByKey.get(fold(override.series))
      : patternRules.find(({ pattern }) => pattern.test(video.title))?.rule ?? seriesByKey.get(lead);
    const exclusion = override.exclude ?? (rule?.mode === "exclude" ? rule.reason ?? "not-a-story" : undefined)
      ?? (!override.include && NOT_A_STORY.test(video.title) ? "talk-show" : undefined);
    if (exclusion) {
      excluded.push({ videoId: video.id, reason: exclusion, title: video.title });
      continue;
    }

    const memberLists = video.playlistIds.map((id) => playlistById.get(id)).filter(Boolean);
    const curated = video.playlistIds.flatMap((id) => collectionByPlaylist.get(id) ?? []);
    const programme = override.programme ?? rule?.programme ?? detectProgramme(video, memberLists.map((list) => list.title));
    const channelId = video.channelTitle === "Mir Afsar Ali" ? "goppo-mirer-thek" : "sunday-suspense";
    const number = partNumberOf(video.title);
    const compilation = COMPILATION.test(video.title);

    // Several stories in one upload ("Best of …", "Back to Back"): the stories
    // themselves are catalogued from their own uploads.
    if (!override.include && MULTI_STORY.test(video.title) && video.durationSec > 150 * 60) {
      excluded.push({ videoId: video.id, reason: "duplicate", title: video.title });
      continue;
    }

    // Goppo Mir-er Thek titles are teaser questions; the description credits
    // the real story: "Goppo Mir er Thek Episode 17 – Sarat Chandra's 'Ramer Sumati'".
    const gmt = channelId === "goppo-mirer-thek" ? parseGmtCredit(video.description) : undefined;

    // Title and writer from the title itself ("Story By Writer" or segments).
    const ruleIsLead = rule && [rule.lead, ...(rule.aliases ?? [])].some((key) => key && lead.startsWith(fold(key)));
    let titleSegments = rule && rule.mode !== "serial" && ruleIsLead ? segments.slice(1) : segments;
    let titleWriter = gmt?.writer ? writers.matchSegment(gmt.writer) ?? writers.findIn(gmt.writer) ?? writers.resolveName(gmt.writer) : undefined;
    titleSegments = titleSegments.map((segment) => {
      const credit = segment.match(TRAILING_CREDIT);
      if (credit) {
        const writerId = writers.matchSegment(credit[2]) ?? writers.findIn(credit[2]) ?? (NAME_LIKE.test(credit[2]) ? writers.resolveName(credit[2]) : undefined);
        if (writerId) {
          titleWriter ??= writerId;
          return credit[1];
        }
      }
      const byline = segment.match(TITLE_BY);
      if (!byline) return segment;
      const writerId = writers.matchSegment(byline[2]) ?? writers.findIn(byline[2])
        ?? (NAME_LIKE.test(byline[2]) && byline[2].trim().split(/\s+/).length >= 2 ? writers.resolveName(byline[2]) : undefined);
      if (!writerId) return segment;
      titleWriter ??= writerId;
      return byline[1];
    });
    const picked = pickTitle(titleSegments, ctx);

    // Writers: hand rule > original-story credit > title byline > curated
    // collection > writer named in the title (programmes that name writers
    // there) > script credit > a known writer mentioned in the description.
    const writerIds = new Set(override.writerIds ?? (override.writer ? [writers.resolveName(override.writer)].filter(Boolean) : undefined) ?? rule?.writerIds ?? []);
    // A rule with writerIds: [] means "no single writer" (folk tales, epics).
    let writerSource = writerIds.size || Array.isArray(rule?.writerIds) ? "rule" : undefined;
    const credits = parseDescriptionCredits(video.description, [picked.titleEn, picked.titleBn], video.title);
    const resolveCredit = (name) => name ? writers.matchSegment(name) ?? writers.findIn(name) ?? writers.resolveName(name) : undefined;
    const knownWriter = (name) => {
      const id = name ? writers.matchSegment(name) ?? writers.findIn(name) : undefined;
      return id && !writers.byId.get(id)?.discovered ? id : undefined;
    };
    const fromAdapter = resolveCredit(credits.adapter);
    const fromAuthor = resolveCredit(credits.author);
    if (!writerSource) {
      const fromOriginal = resolveCredit(credits.original) ?? knownWriter(credits.bare)
        ?? (credits.bare && credits.bare.trim().split(/\s+/).length >= 2 ? resolveCredit(credits.bare) : undefined);
      const namesWriters = NAMED_WRITER_PROGRAMMES.has(programme);
      // Anthology titles read "Programme | Story | গল্প | Writer | Mirchi Bangla":
      // a name-shaped segment after the title is the writer.
      const usedAsTitle = new Set([picked.titleEn, picked.titleBn].filter(Boolean).map(fold));
      const nameSegment = namesWriters
        ? titleSegments.find((segment) => !usedAsTitle.has(fold(segment)) && NAME_LIKE.test(segment) && !GENERIC_SEGMENT.test(segment) && !NOT_A_WRITER.test(segment) && !genresIn(segment).length)
        : undefined;
      const fromByline = titleWriter;
      const fromCollection = curated.find((entry) => entry.writerId)?.writerId
        ?? curated.map((entry) => entry.sourceWriter && writers.resolveName(entry.sourceWriter)).find(Boolean);
      // Elsewhere title segments list the cast ("Deep | Mir | Ayantika").
      const fromSegment = namesWriters
        ? segments.map((segment) => writers.matchSegment(segment)).find(Boolean)
          ?? writers.findIn(segments.slice(1).join(" | "))
          ?? (nameSegment ? writers.resolveName(nameSegment) : undefined)
        : undefined;
      const fromDescription = writers.findIn(descriptionWithoutCast(video.description).slice(0, 400));
      // An adaptation credit with no author named means the author is unknown,
      // not that the adapter wrote it.
      const mentioned = fromDescription && fromDescription !== fromAdapter ? fromDescription : undefined;
      const found = fromOriginal ?? fromByline ?? fromSegment ?? fromCollection ?? fromAuthor ?? mentioned;
      if (found) writerIds.add(found);
      writerSource = fromOriginal || (found === fromAuthor && fromAuthor) ? "credit" : fromByline || fromSegment ? "title" : fromCollection ? "collection" : fromDescription ? "description" : undefined;
    }
    // Who adapted or scripted it, when someone else wrote the original story.
    const adapterIds = [fromAdapter, fromAuthor].filter((id) => id && !writerIds.has(id)).slice(0, 1);

    // Genres: hand rule > title > curated collection > channel playlists > description > tags.
    const characterGenres = curated.flatMap((entry) => CHARACTER_GENRES[entry.id] ?? []);
    const curatedText = curated.filter((entry) => !CHARACTER_GENRES[entry.id]).map((entry) => entry.label).join(" | ");
    // Broad playlists ("Sunday Suspense All Episodes | Byomkesh, Feluda & Horror…")
    // name several genres at once and say nothing about one story.
    const focusedLists = memberLists.filter((list) => list.videoIds?.length <= 400 && genresIn(list.title).length <= 2);
    const genreSources = [
      ["rule", override.genres ?? rule?.genres ?? []],
      ["title", genresIn(video.title)],
      ["collection", [...new Set([...characterGenres, ...genresIn(curatedText)])]],
      ["playlist", genresIn(focusedLists.map((list) => list.title).join(" | "))],
      ["description", genresIn(video.description.slice(0, 300))],
      ["writer", [...new Set([...writerIds].flatMap((id) => {
        const writer = writers.byId.get(id);
        return writer ? writerGenreMap.get(fold(writer.nameEn.replace(/\(.*?\)/g, ""))) ?? writerGenreMap.get(fold(writer.nameEn)) ?? [] : [];
      }))]],
      ["tags", genresIn(video.tags.slice(0, 8).join(" | "))],
    ];
    const [genreSource, genres] = genreSources.find(([, found]) => found.length) ?? [undefined, []];

    // Characters. Hints carry whether they stand alone ("title": the title names
    // them) or need the story to be by the character's creator ("creator").
    // Mixed playlists such as "Kiriti Roy & Horror" don't tag every member.
    const characterHints = [];
    for (const entry of curated.filter((entry) => entry.kind === "character" && !MIXED_CHARACTER_LISTS.has(entry.id))) {
      characterHints.push({ id: entry.id.replace(/^(?:ss|gmt)-/, ""), needsCreator: false });
    }
    const titleText = [video.title, picked.titleEn, picked.titleBn].filter(Boolean).join(" | ");
    const descriptionLines = (video.description ?? "").split("\n").slice(0, 60);
    const castRoles = descriptionLines
      .map((line) => line.match(/^\s*([^:\-–—]{2,48}?)(?:\s+[-–—]\s+|\s*[–—:]\s*)\S/)?.[1])
      .filter(Boolean)
      .join("\n");
    // "Dracula-র সৃষ্টিকর্তা Bram Stoker…", "the creator of Feluda" describe the writer.
    const prose = descriptionWithoutCast(video.description).slice(0, 600)
      .replace(/\b(?:creator|author|writer|father)\s+of\s+[^,.।;]+/gi, " ")
      .replace(/\S+\s*(?:সৃষ্টিকর্তা|স্রষ্টা|জনক)/g, " ");
    const proseMentions = characterList.filter((character) => character.titleRe.test(prose));
    for (const character of characterList) {
      if (character.titleRe.test(titleText)) characterHints.push({ id: character.id, needsCreator: Boolean(character.strict) });
      else if (character.castRe && castRoles.split("\n").some((role) => character.castRe.test(role))) characterHints.push({ id: character.id, needsCreator: true });
      // A description that names several of one creator's characters ("the
      // creator of Feluda and Shonku…") is talking about the writer, not this story.
      else if (proseMentions.includes(character) && proseMentions.filter((other) => other.creators.some((id) => character.creators.includes(id))).length === 1) {
        characterHints.push({ id: character.id, needsCreator: true });
      }
    }

    let storyKey;
    let titleEn = override.titleEn;
    let titleBn = override.titleBn;
    if (rule?.mode === "serial") {
      storyKey = `serial:${rule.storyId ?? slug(rule.titleEn ?? rule.lead)}`;
      titleEn ??= rule.titleEn ?? clean(segments[0]);
      titleBn ??= rule.titleBn ?? picked.titleBn;
    } else {
      titleEn ??= gmt?.title ?? picked.titleEn ?? (picked.titleBn ? undefined : clean(segments[0]));
      if (gmt?.title && picked.titleBn?.includes("?")) picked.titleBn = undefined;
      titleBn ??= picked.titleBn;
      storyKey = slug(titleEn ?? "") ? `story:${slug(titleEn)}` : titleBn ? `story:bn:${fold(titleBn)}` : `story:${video.id}`;
    }
    if (override.storyId) storyKey = `story:${override.storyId}`;

    if (!rule && segments.length > 1) {
      const entry = unmatchedLeads.get(lead) ?? { lead: segments[0], count: 0, example: video.title };
      entry.count += 1;
      unmatchedLeads.set(lead, entry);
    }

    drafts.push({
      video,
      storyKey,
      storyId: override.storyId ?? rule?.storyId,
      channelId,
      programme,
      titleEn,
      titleBn,
      writerIds: [...writerIds],
      adapterIds,
      writerSource,
      genres: genres.slice(0, 3),
      genreSource,
      characterHints,
      characterOverride: override.characters,
      part: override.part ?? gmt?.part ?? number,
      compilation: override.compilation ?? compilation,
      reviewed: Boolean(override.reviewed),
    });
  }

  // ---------- group drafts into stories ----------

  const byKey = new Map();
  for (const draft of drafts) byKey.set(draft.storyKey, [...(byKey.get(draft.storyKey) ?? []), draft]);
  // Uploads sharing a title but credited to different writers are different
  // stories ("Duti Bhooter Galpo" by Hemendra Kumar Roy and by Harinarayan
  // Chattopadhyay). Uncredited uploads join the largest credited group.
  const groups = new Map();
  for (const [key, group] of byKey) {
    const byWriter = new Map();
    for (const draft of group) {
      const writerKey = [...draft.writerIds].sort().join("+");
      byWriter.set(writerKey, [...(byWriter.get(writerKey) ?? []), draft]);
    }
    const credited = [...byWriter.entries()].filter(([writerKey]) => writerKey);
    const disjoint = credited.length > 1 && credited.every(([a], index) => credited.every(([b], other) => other === index || !a.split("+").some((id) => b.split("+").includes(id))));
    if (!disjoint || key.startsWith("serial:")) {
      groups.set(key, group);
      continue;
    }
    credited.sort((left, right) => right[1].length - left[1].length);
    credited.forEach(([writerKey, members], index) => groups.set(`${key}#${writerKey}`, index === 0 ? [...members, ...(byWriter.get("") ?? [])] : members));
  }

  const stories = [];
  const usedIds = new Set();
  const bucketFor = (seconds, parts) => parts >= 6 || seconds > 3 * 3600 ? "serial" : seconds >= 75 * 60 ? "long" : seconds >= 30 * 60 ? "sitting" : "quick";

  for (const [key, group] of groups) {
    const ordered = [...group].sort((left, right) => (left.part ?? 0) - (right.part ?? 0) || left.video.publishedAt.localeCompare(right.video.publishedAt));
    const regular = ordered.filter((draft) => !draft.compilation);
    const primary = regular.length ? regular : ordered;

    // One video per part number; later re-uploads become alternates.
    const parts = [];
    const alternates = [];
    const seenParts = new Set();
    for (const draft of primary) {
      const partNumber = draft.part ?? 1;
      const asPart = { videoId: draft.video.id, part: partNumber, durationSec: draft.video.durationSec, publishedAt: draft.video.publishedAt.slice(0, 10) };
      if (seenParts.has(partNumber)) alternates.push(asPart);
      else {
        seenParts.add(partNumber);
        parts.push(asPart);
      }
    }
    if (regular.length) {
      ordered.filter((draft) => draft.compilation).forEach((draft) => alternates.push({ videoId: draft.video.id, part: draft.part ?? 1, durationSec: draft.video.durationSec, publishedAt: draft.video.publishedAt.slice(0, 10) }));
    }
    if (parts.length === 1) parts[0].part = 1;

    const head = primary[0];
    const vote = (pick) => {
      const counts = new Map();
      group.forEach((draft) => pick(draft).forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1)));
      return [...counts.entries()].sort((left, right) => right[1] - left[1]).map(([value]) => value);
    };
    const writerIds = vote((draft) => draft.writerIds).slice(0, 2);
    const adapterIds = vote((draft) => draft.adapterIds).filter((writerId) => !writerIds.includes(writerId)).slice(0, 1);
    const genres = vote((draft) => draft.genres).slice(0, 3);
    // A character sticks when any part's title names them, or when the story is
    // by their creator and some part mentions them.
    const characters = group.find((draft) => draft.characterOverride)?.characterOverride ?? [...new Set(group.flatMap((draft) => draft.characterHints)
      .filter((hint) => !hint.needsCreator || (charactersById.get(hint.id)?.creators ?? []).some((creator) => writerIds.includes(creator)))
      .map((hint) => hint.id))];
    const titleEn = group.map((draft) => draft.titleEn).find(Boolean);
    const titleBn = group.map((draft) => draft.titleBn).find(Boolean);
    const totalDurationSec = parts.reduce((sum, part) => sum + part.durationSec, 0);

    const storyOverride = overrides.stories?.[head.storyId ?? ""] ?? {};
    let id = head.storyId ?? `${head.channelId === "goppo-mirer-thek" ? "gmt" : "mb"}-${slug(titleEn ?? "") || head.video.id.toLowerCase()}`;
    if (usedIds.has(id)) id = `${id}-${writerIds[0] ?? head.video.id.toLowerCase()}`;
    if (usedIds.has(id)) id = `${id}-${head.video.id.toLowerCase()}`;
    usedIds.add(id);

    const strongWriter = ["rule", "title", "collection", "credit"].includes(head.writerSource);
    const strongGenre = ["rule", "title", "collection", "playlist"].includes(head.genreSource);
    const confidence = writerIds.length && genres.length && titleEn && strongWriter && strongGenre
      ? "high"
      : titleEn && (writerIds.length || genres.length) ? "medium" : "low";
    const reviewed = Boolean(storyOverride.reviewed) || group.some((draft) => draft.reviewed);

    stories.push({
      id,
      channelId: head.channelId,
      programme: storyOverride.programme ?? head.programme,
      titleEn: storyOverride.titleEn ?? titleEn ?? titleBn ?? head.video.title,
      ...(storyOverride.titleBn ?? titleBn ? { titleBn: storyOverride.titleBn ?? titleBn } : {}),
      writerIds: storyOverride.writerIds ?? writerIds,
      ...((storyOverride.adapterIds ?? adapterIds).length ? { adapterIds: storyOverride.adapterIds ?? adapterIds } : {}),
      ...((storyOverride.characters ?? characters).length ? { characters: storyOverride.characters ?? characters } : {}),
      genres: storyOverride.genres ?? genres,
      parts,
      ...(alternates.length ? { alternates } : {}),
      totalDurationSec,
      durationBucket: bucketFor(totalDurationSec, parts.length),
      curation: {
        status: reviewed ? "reviewed" : "auto",
        confidence: reviewed ? "high" : confidence,
        ...(storyOverride.notes ? { notes: storyOverride.notes } : {}),
      },
      _key: key,
    });
  }

  stories.sort((left, right) => left.parts[0].publishedAt.localeCompare(right.parts[0].publishedAt));
  // "Godhuli" and "Godhuli Sharma" are one person when Godhuli is the only
  // full name with that first name among the writers actually used.
  {
    const used = new Set(stories.flatMap((story) => [...story.writerIds, ...(story.adapterIds ?? [])]));
    const entries = [...used].map((id) => writers.byId.get(id)).filter(Boolean);
    const merge = new Map();
    for (const single of entries.filter((writer) => writer.discovered && !/\s/.test(writer.nameEn.trim()))) {
      const first = nameKey(single.nameEn);
      const full = entries.filter((writer) => writer.id !== single.id && /\s/.test(writer.nameEn.trim()) && nameKey(writer.nameEn).split(" ")[0] === first);
      if (full.length === 1) merge.set(single.id, full[0].id);
    }
    const remap = (ids) => [...new Set(ids.map((id) => merge.get(id) ?? id))];
    for (const story of stories) {
      story.writerIds = remap(story.writerIds);
      if (story.adapterIds) {
        story.adapterIds = remap(story.adapterIds).filter((id) => !story.writerIds.includes(id));
        if (!story.adapterIds.length) delete story.adapterIds;
      }
    }
    if (merge.size) console.log(`Merged first-name credits: ${[...merge].map(([from, to]) => `${writers.byId.get(from).nameEn} → ${writers.byId.get(to).nameEn}`).join(", ")}`);
  }
  const usedWriterIds = new Set(stories.flatMap((story) => [...story.writerIds, ...(story.adapterIds ?? [])]));

  // Literary authors (published work the station adapts) vs studio writers
  // (Mirchi / GMT in-house writers and adapters). A writer is "studio" when
  // most of their credits are on in-house programmes or they only adapt;
  // overrides.writers[].kind settles the rest.
  {
    const credits = new Map();
    const tally = (id, key) => {
      const entry = credits.get(id) ?? { authored: 0, inHouse: 0, adapted: 0 };
      entry[key] += 1;
      credits.set(id, entry);
    };
    for (const story of stories) {
      for (const id of story.writerIds) {
        tally(id, "authored");
        if (IN_HOUSE_PROGRAMMES.has(story.programme)) tally(id, "inHouse");
      }
      for (const id of story.adapterIds ?? []) tally(id, "adapted");
    }
    for (const [id, entry] of credits) {
      const writer = writers.byId.get(id);
      if (!writer || writer.kind) continue;
      const studio = entry.authored === 0 || entry.inHouse / entry.authored >= 0.6 || (writer.discovered && entry.adapted > entry.authored);
      writer.kind = studio ? "studio" : "literary";
    }
  }
  const catalogue = {
    generatedAt: new Date().toISOString(),
    writers: writers.list().filter((writer) => usedWriterIds.has(writer.id)),
    stories: stories.map(({ _key, ...story }) => story),
    excluded,
  };

  await mkdir(path.join(ROOT, "data", "curation"), { recursive: true });
  await writeFile(path.join(ROOT, "data", "stories.json"), `${JSON.stringify(catalogue, null, 1)}\n`);

  // Compact copy the app loads at runtime (public/catalogue.json): short keys,
  // no curation metadata, plus each curated collection's stories in playlist order.
  const storyIdByVideo = new Map();
  for (const story of catalogue.stories) {
    for (const part of [...story.parts, ...(story.alternates ?? [])]) storyIdByVideo.set(part.videoId, story.id);
  }
  const collectionStories = {};
  for (const playlist of playlists) {
    for (const curated of playlist.curated ?? []) {
      const ids = [...new Set(playlist.videoIds.map((videoId) => storyIdByVideo.get(videoId)).filter(Boolean))];
      collectionStories[curated.collectionId] = [...new Set([...(collectionStories[curated.collectionId] ?? []), ...ids])];
    }
  }
  const appCatalogue = {
    generatedAt: catalogue.generatedAt,
    characters: characterList
      .map((character) => ({ ...character, count: catalogue.stories.filter((story) => story.characters?.includes(character.id)).length }))
      .filter((character) => character.count > 0)
      .map((character) => ({ id: character.id, n: character.nameEn, nb: character.nameBn, w: character.creators, k: character.kind })),
    writers: catalogue.writers.map((writer) => ({ id: writer.id, n: writer.nameEn, ...(writer.nameBn ? { nb: writer.nameBn } : {}), ...(writer.kind === "studio" ? { k: "s" } : {}) })),
    stories: catalogue.stories.map((story) => ({
      id: story.id,
      ch: story.channelId,
      pr: story.programme,
      t: story.titleEn,
      ...(story.titleBn ? { tb: story.titleBn } : {}),
      w: story.writerIds,
      ...(story.adapterIds?.length ? { a: story.adapterIds } : {}),
      g: story.genres,
      ...(story.characters?.length ? { c: story.characters } : {}),
      b: story.durationBucket,
      p: story.parts.map((part) => [part.videoId, part.durationSec]),
      d: story.parts[0].publishedAt.slice(0, 10),
    })),
    collections: collectionStories,
  };
  await mkdir(path.join(ROOT, "public"), { recursive: true });
  await writeFile(path.join(ROOT, "public", "catalogue.json"), JSON.stringify(appCatalogue));

  const review = stories
    .filter((story) => story.curation.status !== "reviewed" && story.curation.confidence !== "high")
    .map((story) => ({
      id: story.id,
      confidence: story.curation.confidence,
      programme: story.programme,
      titleEn: story.titleEn,
      writerIds: story.writerIds,
      genres: story.genres,
      parts: story.parts.length,
      firstVideo: story.parts[0].videoId,
      youtubeTitle: videos.find((video) => video.id === story.parts[0].videoId)?.title,
    }));
  const leads = [...unmatchedLeads.values()].filter((entry) => entry.count >= 3).sort((left, right) => right.count - left.count);
  await writeFile(path.join(ROOT, "data", "curation", "review.json"), `${JSON.stringify({ unmatchedSeries: leads, stories: review }, null, 1)}\n`);

  // ---------- report ----------
  const count = (items, pick) => items.reduce((map, item) => map.set(pick(item), (map.get(pick(item)) ?? 0) + 1), new Map());
  const show = (label, map) => console.log(`${label}: ${[...map.entries()].sort((a, b) => b[1] - a[1]).map(([key, value]) => `${key} ${value}`).join(", ")}`);
  console.log(`${stories.length} stories from ${drafts.length} videos; ${excluded.length} excluded`);
  show("Confidence", count(stories, (story) => story.curation.confidence));
  show("Programme", count(stories, (story) => story.programme));
  show("Duration", count(stories, (story) => story.durationBucket));
  show("Genre", count(stories.flatMap((story) => story.genres.length ? story.genres : ["(none)"]), (genre) => genre));
  console.log(`Without writer: ${stories.filter((story) => !story.writerIds.length).length}; writers known: ${catalogue.writers.length}`);
  console.log(`Unmatched recurring series: ${leads.length}; stories to review: ${review.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
