# YT Note Generator

Generate Obsidian-ready notes from YouTube videos and Wikipedia articles by combining transcript/article extraction + OpenAI cleanup/summarization.

---

## What the project does

The app has three tabs:

### YouTube Notes

For each video, the app:

- Collects transcript text + basic metadata (title, channel, URL, publish date).
- Cleans transcript text (punctuation/capitalization, removes noisy tags, translates non-English transcript text to English).
- Generates a structured summary.
- Selects topic tags from your EXISTING vault tag pool (scanned server-side from the
  Obsidian vault; settings exclude-list filters workflow tags). Selection is LLM-picked
  from the summary but validated in code against the pool — invented tags are dropped,
  zero matches is valid.
- At most 10 tags per note, `#VN` included: the model ranks them most relevant first and the
  rest are dropped. A reply that lists a large share of the whole pool (the list echoed back)
  is treated as a failed call and the note is saved without topic tags.
- Tag definitions: a vault note (default `Tag Definitions.md` at the vault root, `/vault` in
  Docker; see Settings) with one `Tag: what it means` per line, e.g.
  `Entertainment: video games, plays, musicals, leisure media`. Definitions of tags in the
  pool are sent to the tagger, so a defined tag is applied only when its meaning fits. Edits
  apply on the next page load; a missing note just means no definitions.
- Generated text never creates tags: a `#word` in a summary, transcript or Wikipedia text is
  written as `#word` (looks the same in Obsidian, is not a tag). Headings, the footer tag
  line, `C#`, URL fragments, code and HTML such as highlight colours are left alone.
- Builds a Markdown note in this format:
  - Note creation date/time
  - Channel
  - Video publish date, with the video's age at note time ("~3 years before this note")
  - Summary
  - Cleaned transcript
  - Source video link
  - `#VN` tag + the selected topic tags

### Wikipedia Notes

- **Dictionary notes**: Search Wikipedia terms with autocomplete, then generate Obsidian dictionary entries with YAML frontmatter.
- **Business notes**: Extract business/organization info (founders, headquarters, offerings) from Wikipedia into structured notes.
- Both note types carry `aliases` frontmatter filled with the article's other names from
  its opening paragraph ("also known as Linz-Donawitz steelmaking or the oxygen converter
  process", "or Curie point", and a later "Alternatively, it is known as inox, …, or
  rustless steel"). Abbreviation lists are left out, except one: when the article
  has a single abbreviation of 3+ letters and uses it more than the full name, the note is
  titled `ICC (International Criminal Court)` and the full name becomes an alias. Section
  notes keep `aliases: []`.
- People and countries keep their page title and also get names from the article's infobox
  (read in the same Wikipedia request). A person gets their full name and birth name
  (`JD Vance` -> "James David Vance", "James Donald Bowman"). A country gets its official
  English name and every native-language name it lists (`Chile` -> "Republic of Chile",
  "República de Chile"; `Netherlands` -> "Nederland"). Any other article whose infobox
  shows a native-language name under its title gets it too, in its own script, with a
  transliteration when the infobox gives one (`Moses` -> "מֹשֶׁה", `Munich` -> "München").
- A name in its own script in a footnote on the opening sentence's bold name counts too
  (`Johny Srouji` -> "جوني سروجي", "ג'וני סרוג'י"). Pronunciations, romanisations, sources
  and prose in the footnote are not read as names.
- Names joined by a slash become separate aliases (`Larsa`, "also referred to as
  Larancha/Laranchia by Berossos" -> "Larancha", "Laranchia"); dates like 2001/02 and
  pairs like AC/DC stay whole.
- Names that start with a number count (`7.62×39mm`, "also called 7.62 Soviet, formerly
  .30 Russian Short" -> "7.62 Soviet", ".30 Russian Short"), including other names in the
  parenthesis after the title and a former name that follows a name in use. Bare numbers,
  dates and measurements ("1944", "the 1940s", "7.62 mm") are never aliases.
- An article that opens with a full name and then says it is known as the title gets the
  full name, infobox or not (`P. Buford Price`, "Paul Buford Price …, usually known as
  P. Buford Price" -> "Paul Buford Price").
- A person's note whose title starts with an initial also gets the name without it
  ("Buford Price"), when at least two names are left (`J. R. R. Tolkien` gets no "Tolkien").
- A name with initials is kept whole ("known as J. D. Vance" -> "J. D. Vance",
  "also known as E. coli" -> "E. coli"): the dot of an initial does not end it.
- Why a name is used is left out of it (`South Pole`, "It is called the True South Pole to
  distinguish from the south magnetic pole" -> "True South Pole").
- Before a note is generated, the app looks across the whole vault for one that already
  covers the article, and stops that item if it finds one, before any AI call. It matches
  the Wikipedia article a generated note came from (so a note you renamed still counts),
  then titles, then aliases; case, curly quotes, dashes and characters a file name can't
  hold make no difference. Video notes don't count. The item's card names the note it found
  and has a **Generate anyway** button for a different thing with the same name.
- Both note types are tagged like video notes: the app LLM-selects topic tags from your
  existing vault tag pool (scanned server-side; the settings exclude list is respected).
  Unlike video notes there is no mandatory `#VN` tag — a note gets tags only when pool
  tags genuinely match, and a tagging failure never blocks saving.

### Term finder

Lists the proper nouns in your unsorted video notes that have no note yet, next to the
summary they came from, so they can be generated together.

1. **Scan** the notes that haven't been scanned: the next 1, 5 or 10, A to Z by file name.
   Each takes one short AI call over its whole summary. New videos need no scan, because the
   tagging call lists their names too. A scan can be stopped and picked up again.
2. **Read** one summary at a time, A to Z. Each candidate shows its Wikipedia article
   (description and opening lines) and a suggested type, term or business. Uncheck what you
   don't want, then **Pick … & next note**. A sure match starts checked. Three kinds start
   unchecked: a search guess, a name another of your notes goes by, and a term you unchecked
   in an earlier note. Every name that is listed is highlighted wherever the summary has it.
   Each term has its own color, and the lists beside the summary show it in the same one.
   Point at a term on either side to see only its places.
3. **Generate** everything you picked at once. Terms that fail stay on the list.

The note gets Wikipedia's title, and the words your summaries use for it become aliases, so
AutoBacklink can link them: "Galaxie 500 XL" on the note `Ford Galaxie`. If several summaries
mention a term you picked, the wording of each one is added.

- A wording is left out when Wikipedia uses it for something else, because an alias links in
  every note: "Johnson" for `Lyndon B. Johnson` (a list of people).
- When such a wording is a part of the title, and the summary never uses the full name, it goes
  in the title instead: `Colonia (Colonia del Sacramento)`, `Damen (Damen Group)`,
  `Mustang (Ford Mustang)`, with the full name as an alias. AutoBacklink then links the short
  name after checking the context. "Port of Colonia" and the like count as "Colonia".
  These keep Wikipedia's title: people, articles whose title has parentheses already, short
  names that can only mean this article (they become an alias), and notes you already have.
- A name that AutoBacklink reads from the title is left out as well: it matches
  `UK (United Kingdom)` on "UK", so only "United Kingdom" needs an alias. The same goes for
  plurals, and for the names that new notes get from their Wikipedia article.
- A note you already have can get the wording too. The finder lists those under **Add as an
  alias to a note you have**, and the button adds the checked ones when you finish the video.
  A wording is offered only for a note about the same Wikipedia article. It starts checked
  when the note's References link to that article. When the note has no such link and only
  its title matches, it starts unchecked.
- Only the note's `aliases` property changes. A note that was edited in the last 10 seconds is
  left until it is quiet, and one whose properties can't be read for certain is left alone.
  The page says what was added and what wasn't.

- A to Z is the order of Obsidian's file list ("File name (A to Z)"): numbers sort by value,
  and case doesn't count. You can work through the folder and the finder side by side.
- Unsorted is the **Video Notes Path** itself, not its subfolders. Once a note is moved out
  it leaves the finder; its picked terms stay on the list.
- Nothing is generated from a note you haven't gone through. Apart from the aliases above,
  the finder never edits a note, and it never moves or files one.
- Names that already have a note anywhere in the vault are left out: they are neither listed
  nor highlighted, unless the note can get an alias. A note counts by the Wikipedia article in
  its References (also when Wikipedia has renamed it since), its title, the name in its
  title's parentheses, or an alias. Names without a Wikipedia article are listed under the
  candidates.
- An empty or unreadable AI reply is retried once, then reported by note title. That note
  stays unscanned. Five failures in a row stop the scan.
- **Reset scans** puts every note in the folder back to not scanned and not read, for running
  the finder on the same notes again. It asks first, and it can't be used while a scan runs.
  Picked terms stay in the list, terms you unchecked stay unchecked, and no note is changed.
  The scans as they were are kept as `term-finder.json.before-reset`, until the next reset.
- Results are kept in `term-finder.json` next to the settings file (in Docker, the mounted
  `/app/config`). A note is recognized by its video link, so renaming, moving, linking or
  editing it doesn't lose the scan. Two notes on the same video count as one.
- Scans saved by 1.13.0 or earlier are moved to this the first time the finder opens. The
  file as it was stays beside it as `term-finder.json.v1`.

#### Business notes without a Wikipedia link

Dictionary and business notes end with their Wikipedia link, under **References**. That is how
the finder knows that the note "Dodge (automobile brand)" is the Dodge in a video. For older or
hand-made business notes without it, a script adds the link:

```bash
docker exec ytnotegenerator node scripts/link-business-notes.js --folder "Companies"  # looks, changes nothing
docker exec ytnotegenerator node scripts/link-business-notes.js --apply               # adds what it found
docker exec ytnotegenerator node scripts/link-business-notes.js --undo                # takes it out again
```

The first run lists every business note: linked already, would get a link (with the article), or
left alone with the reason. An article counts only when the note's own names, numbers, founder,
year and headquarters are in it. Without `--folder` it takes the notes that have this app's
business layout. `--apply` keeps a copy of each note in `business-links` next to the settings file.

---

## Architecture

- `server.js`: Serves `webapp/` static files and API routes (transcript fetching, note saving, Wikipedia proxy, settings management). Zero npm dependencies — uses only Node.js built-in modules.
- `webapp/app.js`: Handles multi-video and Wikipedia batch processing, OpenAI calls (Chat Completions + Responses API), progress cards, retry logic, and copy UX.
- `webapp/index.html` + `webapp/styles.css`: Tabbed UI for YouTube and Wikipedia workflows.

---

## Requirements

- Node.js 18+ (built-in `fetch` is used — no npm dependencies).
- OpenAI API key (can be set via settings panel or provided at runtime).
- Bright Data dataset API credentials for YouTube transcripts:
  - `BRIGHT_DATA_API_TOKEN`
  - `BRIGHT_DATA_YT_DATASET_ID`

Wikipedia article text, suggestions and coordinates are fetched from the official
MediaWiki API and need no credentials.

### Notes for terms that have no article of their own

Many terms have no Wikipedia article — they redirect into a section of a larger one
(`Private branch exchange` → `Business telephone system#Private branch exchange`). The
lookup follows the redirect and builds the note from **that section and its subsections
only**, titled with the term you searched for and sourced to the anchored URL. The parent
article is not fetched for the note.

If a redirect points at a section that no longer exists — Wikipedia has stale ones, e.g.
`spunbond` → `Nonwoven fabric#Spunlaid nonwovens` where the article's headings are
`Spunbond nonwovens` and `Spunlace nonwovens` — the note falls back to the whole parent
article with a plain source URL, and the run log says why.

If a term is a disambiguation page (`PBX` lists six unrelated topics), the run stops
for that term and lists its topics as pickable suggestions instead of writing a note
built from the bare list.

Optional Python helper dependency (legacy/utility script):

- `yt-transcript-api` (listed in `requirements.txt` for `scripts/fetch_transcript.py`).

---

## Setup

### 1) Configure environment

Copy and edit env file:

```bash
cp .env.example .env
```

Set required values:

```env
OPENAI_API_KEY=your-openai-api-key
BRIGHT_DATA_API_TOKEN=...
BRIGHT_DATA_YT_DATASET_ID=...
```

Optional overrides supported by the server:

- `WIKI_API_TIMEOUT_MS` (default `20000`) — abort budget for the Wikipedia lookup; raise it
  if a very long article times out.
- `OPENAI_MODEL` (default `deepseek/deepseek-v4-flash-0731` — pinned to the July 2026 retrain;
  OpenRouter's bare `deepseek/deepseek-v4-flash` alias resolves to an older April 2026 snapshot)
- `OPENAI_BASE_URL` (default `https://openrouter.ai/api`) — point at any OpenAI-compatible API.
  When the base URL is OpenRouter, requests are routed with a price ceiling ($0.22/M prompt
  tokens, $0.66/M completion tokens) sorted by throughput among the providers under that
  ceiling — the same policy used by this project's Hermes agent config and CI code-review
  workflow (see `OPENROUTER_PROVIDER_ROUTING` in `webapp/app.js`).
  **To use DeepSeek direct instead:** set `OPENAI_BASE_URL=https://api.deepseek.com`,
  `OPENAI_MODEL=deepseek-v4-flash` (`deepseek-chat` is NOT a valid model name on some DeepSeek
  accounts/endpoints — use `deepseek-v4-flash` explicitly), and `OPENAI_API_KEY=<your DeepSeek
  key>`. **To use OpenAI instead:** set `OPENAI_BASE_URL=https://api.openai.com`,
  `OPENAI_MODEL=gpt-4o-mini` (or another OpenAI model), and `OPENAI_API_KEY=<your OpenAI key>`
  (in `.env` or the in-app Settings panel).
- `PORT` (default `5173`)
- `BRIGHT_DATA_API_BASE` (default `https://api.brightdata.com`)
- `BRIGHT_DATA_TIMEOUT_MS` (default `120000`)
- `BRIGHT_DATA_POLL_INTERVAL_MS` (default `2000`)
- `OBSIDIAN_NOTE_DIR` — directory for saved video notes
- `OBSIDIAN_DICTIONARY_DIR` — directory for saved dictionary notes
- `OBSIDIAN_BUSINESS_DIR` — directory for saved business notes
- `YTNG_ENV_FILE` — path of the settings file the app reads/writes (default `<repo>/.env`).
  The in-app settings panel persists changes to this file. Point it outside the repo, or
  keep it inside a host directory bind-mounted into the container, to keep settings
  across reinstalls (see Docker below — mount the DIRECTORY, not the file: the app saves
  atomically via tmp+rename, which fails over a single-file bind mount). Launch-environment
  variables (shell export, `docker -e`, systemd) always take precedence over file values.

Most of these can also be changed at runtime through the in-app settings panel; a save
writes the panel values to the settings file (`YTNG_ENV_FILE`), which survives app updates
(`.env` is gitignored) and, in Docker, container recreation when the file is mounted.

### 2) (Important) Adjust note-save locations

Set `OBSIDIAN_NOTE_DIR`, `OBSIDIAN_DICTIONARY_DIR`, and `OBSIDIAN_BUSINESS_DIR` in your `.env` file to valid directories on your machine, or configure them through the in-app settings panel (gear icon).

---

## Run

### Local

Start server:

```bash
node server.js
```

Open `http://localhost:5173/`. The server listens on `0.0.0.0`, so it is accessible from other machines on the network.

### Docker

The image is published as `ghcr.io/vegarg77/ytnote-generator:latest` on every push to
`main`. It runs as the non-root `node` user (uid/gid 1000), so the note and settings
directories you mount must be writable by uid 1000 (or pass `--user`).

#### Docker Compose (whole vault)

`docker-compose.yml` mounts the whole Obsidian vault at `/vault`, so the tag pool sees every
note and notes can go to any vault folder:

```bash
mkdir -p config && cp .env.example config/.env   # then edit config/.env
YTNG_VAULT_DIR=/path/to/vault docker compose up -d
```

In `config/.env` set `OBSIDIAN_VAULT_DIR=/vault` and point `OBSIDIAN_NOTE_DIR`,
`OBSIDIAN_DICTIONARY_DIR` and `OBSIDIAN_BUSINESS_DIR` at folders under `/vault`. Create
`config/` before the first start: a bind-mount directory Docker creates itself is owned by
root, and the app can't save settings into it.

#### docker run (separate note folders)

Build the image:

```bash
docker build -t ytnotegenerator .
```

Run the container (a ready-to-edit version is in `docker-run.sh`):

```bash
docker run -d \
    -p 5173:5173 \
    --name=ytnotegenerator \
    -v /path/to/notes:/data/notes \
    -v /path/to/dictionary:/data/dictionary \
    -v /path/to/business:/data/business \
    -v /path/to/ytnotegenerator-config:/app/config \
    -e YTNG_ENV_FILE=/app/config/.env \
    -v /etc/localtime:/etc/localtime:ro \
    ytnotegenerator
```

Replace the `/path/to/...` volume mounts with directories on your host where you want
notes saved. Create `/path/to/ytnotegenerator-config/.env` from `.env.example` and put
your API keys, model, and `OBSIDIAN_NOTE_DIR=/data/notes`,
`OBSIDIAN_DICTIONARY_DIR=/data/dictionary`, `OBSIDIAN_BUSINESS_DIR=/data/business` in it
(the `/data/*` paths match the mounts above).

**Settings survive reinstalls.** The container's settings file lives in the mounted
`/app/config` directory (a host directory — mount a directory, not the single file:
the app writes settings atomically via tmp+rename, and rename over a single-file bind
mount fails, breaking panel saves). Every change made in the in-app settings panel is
written to the host file and persists across image rebuilds and container recreation.
Avoid passing these settings with `docker -e` if you want the panel to control them —
launch-environment variables take precedence over the settings file, so a `-e` value
would silently override panel edits.

### YouTube tab

1. Paste one or more YouTube URLs (spaces/newlines/comma separated).
2. Enter your OpenAI API key (or set it in settings).
3. Choose model + API Base URL (default OpenRouter `deepseek/deepseek-v4-flash-0731` at `https://openrouter.ai/api`; for DeepSeek direct use base `https://api.deepseek.com` + model `deepseek-v4-flash`; for OpenAI use base `https://api.openai.com` + a model like `gpt-4o-mini`). GPT-5 family routes through OpenAI's Responses API; all other models (incl. OpenRouter/DeepSeek) use Chat Completions.
4. Click **Generate Obsidian Note**.
5. Copy combined markdown output and/or use saved files from the configured note directory.
6. Use **Retry Failed** to re-process any videos that failed.

### Wikipedia tab

1. Search for a term using the autocomplete search box.
2. Select one or more terms or businesses from suggestions.
3. Click **Generate** to create dictionary or business notes.
4. Copy or save the generated markdown.

---

## API endpoints

### `GET /api/transcript?url=<youtube_url>`

- Resolves video id from URL.
- Calls Bright Data dataset API (trigger → poll → snapshot).
- Returns transcript + metadata.

### `POST /api/save-note`

Request JSON:

```json
{
  "markdown": "# ...",
  "videoTitle": "Video title"
}
```

- Sanitizes filename from title.
- Writes `.md` file into configured `OBSIDIAN_NOTE_DIR` with collision detection.
- Dictionary and business notes (`noteType`) are checked against the vault first: if one
  exists the reply is `{"saved": false, "existing": {...}}` and nothing is written.
  `"allowDuplicate": true` skips the check. An existing file is never overwritten.

### `/api/term-finder`

- `GET /api/term-finder` – unsorted video notes with their state, the picked terms and the
  terms unchecked before.
- `GET /api/term-finder/summary?id=` – one note's summary, for the scan.
- `POST /api/term-finder/names` `{id, names}` – save a scan.
- `GET /api/term-finder/note?id=` – summary, candidates with their articles, names that have
  notes, names without an article.
- `POST /api/term-finder/done` `{id, add, also, skip}` – mark a note read and pick its terms;
  `also` adds wordings to terms picked earlier.
- `POST /api/term-finder/wordings` `{id, names}` or `{terms: [{url, aliases}]}` – add wordings
  to notes that exist. The server works out the notes and aliases again and writes only what
  it would offer itself. Returns `{added, failed}`.
- `POST /api/term-finder/aliases` `{pairs: [{name, title, url}]}` – the alias each wording
  would give a note, or `""` and the reason. `url` is the Wikipedia link in the note. Nothing
  is written.
- `POST /api/term-finder/queue-remove` `{keys}` – take terms off the list.

### `POST /api/existing-note`

- Body `{"names": ["Boeing"], "url": "https://en.wikipedia.org/wiki/Boeing"}`; returns
  `{"existing": {"title", "folder", "via", "alias"}}` or `{"existing": null}`.
- "The whole vault" is the Obsidian vault (the folder with `.obsidian`) that holds the
  configured note folders, or `/vault` in Docker, so Vault Root can stay a subfolder.

### `GET /api/wikipedia-suggest?q=<query>`

- Returns autocomplete suggestions from the Wikipedia opensearch API (kept direct to keep typeahead fast).

### `GET /api/wikipedia-page?title=<title>`

- Fetches the full content of a Wikipedia article via the Bright Data Wikipedia dataset.

### `GET /api/settings`

- Reloads the settings file (`YTNG_ENV_FILE`, default `<repo>/.env`) and returns current application configuration.

### `POST /api/settings`

- Updates application settings and persists them to the settings file.
- Launch-environment variables (shell export, `docker -e`) take precedence over file
  values, so a key pinned that way keeps its pinned value after a save.

---

## Privacy & data handling

- OpenAI key is provided at runtime and not persisted.
- Web app keeps model preference in browser `localStorage`.
- Transcript retrieval depends on Bright Data API credentials from `.env`.

---

## Troubleshooting

- **`Transcript fetch failed`**
  - Confirm Bright Data env vars are set and valid.
  - Check dataset id/token permissions.
  - Retry with a different video (some videos do not expose usable captions).

- **`Save API error`**
  - Update `OBSIDIAN_NOTE_DIR` to a writable path for your system.

- **OpenAI timeout/rate-limit issues**
  - The app retries cleanup/summary calls once.
  - Very large transcripts are chunked for cleanup.

---

## Repository map

- `server.js` – local server + API (zero npm dependencies)
- `webapp/index.html` – tabbed web UI structure
- `webapp/app.js` – frontend logic (YouTube + Wikipedia processing, OpenAI integration)
- `webapp/styles.css` – UI styles
- `lib/alias-writer.js` – adds aliases to an existing note; the only code that writes to one
- `lib/business-links.js` – finds the Wikipedia article of a business note that has no link to it
- `webapp/link-names.js` – which names AutoBacklink links to a note by itself (browser and server)
- `lib/vault-index.js` – index of the vault's notes, for the existing-note check (read-only)
- `lib/term-finder.js` – term finder: saved scans, matching names to notes and articles
- `lib/video-note.js` – reads the video notes this app writes
- `webapp/finder.js` – term finder tab
- `webapp/terms.js` – proper-noun prompt and reply parsing (browser and server)
- `scripts/link-business-notes.js` – adds that link to the business notes you already have
- `scripts/fetch_transcript.py` – optional Python transcript utility (legacy)
- `.env.example` – environment variable template
- `Dockerfile` – container image definition (Node.js + Python)
- `docker-run.sh` – ready-to-edit `docker run` command
- `.dockerignore` – files excluded from the Docker build context

---

## Project status

The core YouTube-to-Obsidian note pipeline is fully functional. Recent additions include:

- **Wikipedia integration** — dictionary and business note generation from Wikipedia articles.
- **Settings panel** — in-app gear icon to configure API keys, model, and save directories without editing `.env` manually.
- **Network accessibility** — server binds to `0.0.0.0` so it can be accessed from other devices on the LAN.
- **Retry failed** — re-process any videos/terms that failed during a batch run.
- **GPT-5 support** — routes GPT-5 family models through the OpenAI Responses API.
- **Docker support** — run the app as a container with environment variables and volume mounts for note storage.

---

## License

MIT (if a LICENSE file is present).
