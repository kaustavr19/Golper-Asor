# Story catalogue

The catalogue lists every story on both channels, each with its genres,
writers and running time. It is built in three steps:

1. **Harvest** (`npm run catalogue:harvest`) pulls every upload and playlist
   from the channels into `data/raw/`. This folder is regenerable and not
   committed.
2. **Classify** turns raw videos into story records in `data/stories.json`.
   It groups multi-part stories and sets the writer, genre and duration
   bucket, then drops promos and trailers. Claude does this in a session, in
   batches, using the hand-curated collections in `src/catalogue.ts` as
   known labels. No Claude API key is needed.
3. **Review** confirms or corrects entries. A reviewed entry
   (`curation.status: "reviewed"`) is never overwritten by a later run.

The schema is in [`src/storyCatalogue.ts`](../src/storyCatalogue.ts).

## Running a refresh

```
npm run catalogue:harvest    # pull new uploads (needs YOUTUBE_API_KEY)
npm run catalogue:classify   # rebuild data/stories.json from rules + curation
```

The classifier prints coverage (stories, confidence, programmes, genres,
missing writers). Stories the rules were unsure about, and recurring title
prefixes no rule covers yet, are listed in `data/curation/review.json`
(generated, not committed).

## What the app reads

`npm run catalogue:classify` also writes `public/catalogue.json`, a compact copy
of the catalogue (about 110 KB gzipped) that the app fetches once on load. It
holds every story with its parts, real durations, writers and genres, plus the
stories of each curated collection in `src/catalogue.ts`, in playlist order.
Commit it with the curation files: the deployed site has no other data source.

## Curation files

Every manual decision lives in `data/curation/`, so a re-run never loses one.

| File | What it decides |
|---|---|
| `series.json` | How each recurring title prefix is handled. `anthology`: every upload is its own story (Sunday Suspense, Haar Heem Horror). `serial`: every upload is a part of one story (Golpo Goldmine novels, Originals dramas). `exclude`: not a story (talk shows, compilations). Also sets the programme, writers and genres. |
| `writer-genres.json` | Fallback genres for a writer, used only when the title, playlists and description name none. |
| `overrides.json` | Per-video corrections keyed by YouTube id: exclude, title, writer, genres, part number. These always win. Also `writers` (extra writers and spelling aliases) and `notWriters` (names that must never be read as a writer). |

Genres come from, in order: a series rule, the title, the hand-curated
collections in `src/catalogue.ts`, focused channel playlists, the
description, the writer's fallback genres, and finally tags. Writers come from
a series rule, the title, the curated collections, a "Written by" credit, or
the description. Goppo Mir-er Thek titles are teaser questions, so their real
title and writer are read from the description's credit line.

Duration buckets use a story's total running time across all parts:
quick (< 30 min), sitting (30–75 min), long (75 min–3 h) and serial
(> 3 h or 6+ parts).

## Getting a YouTube Data API key

The harvest needs a free key. A full run uses a few hundred of the 10,000
daily quota units.

1. Open <https://console.cloud.google.com/> and sign in with a Google account.
2. Use the project picker at the top to choose **New project**. Name it
   (for example *golper-asor*) and select it once it is created.
3. Go to **APIs & Services → Library**, search for **YouTube Data API v3**
   and select **Enable**.
4. Go to **APIs & Services → Credentials**, then select **Create credentials →
   API key**.
5. In the key's settings, under **API restrictions**, choose
   **Restrict key** and tick only **YouTube Data API v3**. Save.
6. Add the key to `.env.local` in the project root:

   ```
   YOUTUBE_API_KEY=your_key_here
   ```

   Do not prefix it with `VITE_`. Vite ships `VITE_` variables to the browser,
   and this key must stay on your machine. `.env.local` is git-ignored.

7. Run:

   ```
   npm run catalogue:harvest
   ```
