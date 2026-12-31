// Term finder: the proper nouns in unsorted video notes that have no note yet, each with
// its Wikipedia article.
//
// "Unsorted" is the Video Notes folder itself, not its subfolders: new notes land there and
// leave it once they have been read. The vault is only read, with one exception: finishing a
// note adds its wordings to the notes the user left checked (addWordings). What the finder
// has to keep (names found, notes read, terms picked) is one JSON file next to the settings
// file.
const fs = require("fs");
const path = require("path");
const { getEnvPath } = require("./config");
const { splitFrontmatter, nameKey, articleKey, matchNote, getVaultNotes, rememberSavedNote } = require("./vault-index");
const { readVideoNote } = require("./video-note");
const { cleanNames, plainSummary } = require("../webapp/terms");
const { judgeWordings } = require("./wording");
const { addAliases } = require("./alias-writer");
const { answersTo, fileTitle, inParentheses, isShortTitleFor, shortForm, withoutParentheses } = require("../webapp/link-names");
const { opensWithLifeDates } = require("./aliases");
const wiki = require("./wiki");

const STORE_NAME = "term-finder.json";
const MAX_OPTIONS = 15;
const MAX_WORDINGS = 20; // per term
const STORE_VERSION = 2; // 2: notes are kept by video, not by a hash of the summary

function storePath() {
  return path.join(path.dirname(getEnvPath()), STORE_NAME);
}

// ---- store ----
// { notes: { id: { names: [{ name, article, type }], read? } },
//   queue: [{ key, title, url, type, aliases? }], skipped: { articleKey: 1 } }

let store = null; // { file, data }
let writes = Promise.resolve();

function loadStore() {
  const file = storePath();
  if (store?.file === file) return store.data;
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    // A damaged file is reported, not replaced: it holds scans that were paid for.
    if (err.code !== "ENOENT") throw new Error(`Can't read ${file}: ${err.message}`);
  }
  store = {
    file,
    data: {
      version: data.version || STORE_VERSION,
      notes: data.notes && typeof data.notes === "object" ? data.notes : {},
      queue: Array.isArray(data.queue) ? data.queue : [],
      skipped: data.skipped && typeof data.skipped === "object" ? data.skipped : {}
    }
  };
  return store.data;
}

// One write at a time, whole file, tmp + rename (like the settings file).
function saveStore() {
  const { file, data } = store;
  const run = writes.then(async () => {
    await fs.promises.writeFile(`${file}.tmp`, JSON.stringify(data), "utf8");
    await fs.promises.rename(`${file}.tmp`, file);
  }).catch((err) => {
    throw new Error(`Can't save ${file}: ${err.message}`);
  });
  writes = run.catch(() => {});
  return run;
}

// Why results couldn't be kept, or "". Asked before a scan, so it never pays for answers
// it would lose.
async function storeProblem() {
  try {
    loadStore();
  } catch (err) {
    return err.message;
  }
  const dir = path.dirname(storePath());
  return fs.promises.access(dir, fs.constants.W_OK).then(() => "", () => `Can't write to ${dir}, where scan results are kept`);
}

const squash = (s) => s.replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").toLowerCase();

// ---- notes ----

function vaultFolders(appCfg) {
  return [appCfg.OBSIDIAN_VAULT_DIR, appCfg.OBSIDIAN_DICTIONARY_DIR, appCfg.OBSIDIAN_BUSINESS_DIR, appCfg.OBSIDIAN_NOTE_DIR]
    .filter(Boolean);
}

// How Obsidian's file list sorts "File name (A to Z)": case and accents don't count, numbers
// go by value ("Part 2" before "Part 10"), punctuation comes before digits and letters.
const byFileName = new Intl.Collator("en", { usage: "sort", sensitivity: "base", numeric: true }).compare;

// Unsorted video notes in the order of Obsidian's file list, so the finder can be worked
// through beside the folder. Two notes on the same video count once.
function unsortedNotes(notes, noteDir) {
  const dir = path.resolve(noteDir);
  const unsorted = notes.filter((note) => note.video?.id && path.dirname(path.resolve(note.file)) === dir);
  const byId = new Map();
  for (const note of unsorted.sort((a, b) => byFileName(a.title, b.title))) {
    if (!byId.has(note.video.id)) byId.set(note.video.id, note);
  }
  return [...byId.values()];
}

function publicState(data) {
  return { queue: data.queue, skipped: Object.keys(data.skipped) };
}

async function listNotes(appCfg) {
  if (!appCfg.OBSIDIAN_NOTE_DIR) throw new Error("No Video Notes Path is set (Settings)");
  const problem = await storeProblem();
  if (problem) throw new Error(problem);
  const data = loadStore();
  const vault = await getVaultNotes(vaultFolders(appCfg), { refresh: true });
  await carryOver(data, vault);
  const notes = unsortedNotes(vault, appCfg.OBSIDIAN_NOTE_DIR);
  return {
    folder: path.basename(path.resolve(appCfg.OBSIDIAN_NOTE_DIR)),
    notes: notes.map((note) => {
      const entry = data.notes[note.video.id];
      return {
        id: note.video.id,
        title: note.title,
        date: note.video.date,
        scanned: Boolean(entry),
        names: entry?.names.length || 0,
        read: Boolean(entry?.read)
      };
    }),
    ...publicState(data)
  };
}

// ---- scans saved under the old identity ----

const isOldId = (id) => /^[0-9a-f]{20}$/.test(id);

function moveEntry(data, from, to) {
  const old = data.notes[from];
  const now = data.notes[to];
  const names = new Map([...old.names, ...(now?.names || [])].map((item) => [item.name.toLowerCase(), item]));
  const read = now?.read || old.read;
  data.notes[to] = { names: [...names.values()], ...(read ? { read } : {}) };
  delete data.notes[from];
}

// The note an old scan was made from, when linking has changed the summary's words since:
// the one linked note without a scan that still has (nearly) all of the scan's names.
function findChangedNote(names, candidates) {
  if (names.length < 3) return null; // too few to tell notes apart
  const scored = candidates
    .map((c) => ({ ...c, share: names.filter((item) => c.text.includes(squash(item.name))).length / names.length }))
    .filter((c) => c.share >= 0.8)
    .sort((a, b) => b.share - a.share);
  return scored.length && scored[0].share !== scored[1]?.share ? scored[0] : null;
}

// Linked video notes that have no scan, with the text to look for names in.
async function linkedNotesWithoutScan(data, videos) {
  const out = [];
  for (const note of videos) {
    if (data.notes[note.video.id]) continue;
    const text = await fs.promises.readFile(note.file, "utf8").catch(() => "");
    const { summary, links } = readVideoNote(splitFrontmatter(text).body);
    if (links.length) out.push({ id: note.video.id, text: squash([plainSummary(summary), ...links.map((l) => l.target)].join("\n")) });
  }
  return out;
}

// Up to 1.13.0 a scan was kept under a hash of the summary's words. Move each one to its
// video, wherever the note is in the vault. The first time, the file is copied as it was,
// and scans whose note was linked in the meantime are found by their names. A scan that
// matches no note stays in the file.
async function moveOldScans(data, vault) {
  const oldIds = () => Object.keys(data.notes).filter((id) => isOldId(id) && Array.isArray(data.notes[id]?.names));
  const first = data.version !== STORE_VERSION;
  if (!vault.length || (!first && !oldIds().length)) return;
  if (first) {
    await fs.promises.copyFile(storePath(), `${storePath()}.v1`, fs.constants.COPYFILE_EXCL)
      .catch((err) => { if (err.code !== "EEXIST") throw err; });
  }

  let changed = first;
  const videos = vault.filter((note) => note.video?.id && note.video.id !== note.video.summaryId);
  for (const { video } of videos) {
    if (!Array.isArray(data.notes[video.summaryId]?.names)) continue;
    moveEntry(data, video.summaryId, video.id);
    changed = true;
  }
  if (first) {
    const present = new Set(vault.map((note) => note.video?.summaryId));
    const lost = oldIds().filter((id) => !present.has(id));
    const candidates = lost.length ? await linkedNotesWithoutScan(data, videos) : [];
    const claims = new Map(); // note id -> the old ids that point to it
    for (const id of lost) {
      const match = findChangedNote(data.notes[id].names, candidates);
      if (match) claims.set(match.id, [...(claims.get(match.id) || []), id]);
    }
    for (const [id, from] of claims) if (from.length === 1) moveEntry(data, from[0], id);
    data.version = STORE_VERSION;
  }
  if (changed) await saveStore();
}

let moving = Promise.resolve(); // one at a time
function carryOver(data, vault) {
  const run = moving.then(() => moveOldScans(data, vault));
  moving = run.catch(() => {});
  return run;
}

async function openNote(appCfg, id) {
  const notes = await getVaultNotes(vaultFolders(appCfg));
  const note = unsortedNotes(notes, appCfg.OBSIDIAN_NOTE_DIR).find((n) => n.video.id === id);
  if (!note) throw new Error("That note is no longer in the unsorted folder");
  const text = await fs.promises.readFile(note.file, "utf8");
  return { notes, title: note.title, ...readVideoNote(splitFrontmatter(text).body) };
}

// What the scan sends to the AI for one note.
async function getSummary(appCfg, id) {
  const { title, summary } = await openNote(appCfg, id);
  return { id, title, summary };
}

async function saveNames(id, names, summary) {
  const data = loadStore();
  data.notes[id] = { ...data.notes[id], names: cleanNames(names, summary) };
  await saveStore();
  return data.notes[id].names.length;
}

// Names from a finished scan. The summary is read from the note again, so only names that
// are really in it are kept.
async function saveScan(appCfg, id, names) {
  const { summary } = await openNote(appCfg, id);
  return { names: await saveNames(id, names, summary) };
}

// Names that came along with a new video note's tags.
async function saveNamesForMarkdown(markdown, names) {
  const { id, summary } = readVideoNote(splitFrontmatter(markdown).body);
  if (id) await saveNames(id, names, summary);
}

// ---- candidates ----

const lookupCache = new Map(); // "t:title" / "s:name" / "o:title" -> result
const LOOKUP_CACHE_MAX = 5000;
function remember(key, value) {
  if (lookupCache.size >= LOOKUP_CACHE_MAX) lookupCache.delete(lookupCache.keys().next().value); // the oldest
  lookupCache.set(key, value);
}

async function lookupCached(titles, signal) {
  const found = new Map(titles.map((title) => [title, lookupCache.get(`t:${title}`)]));
  const missing = [...found.keys()].filter((title) => found.get(title) === undefined);
  for (const [title, article] of await wiki.lookupArticles(missing, signal)) {
    found.set(title, article);
    remember(`t:${title}`, article);
  }
  return (title) => found.get(title) || null;
}

async function cached(key, load) {
  if (lookupCache.has(key)) return lookupCache.get(key);
  const value = await load();
  remember(key, value);
  return value;
}

// Split a note's names into what still needs a note and what doesn't:
//   have       - the vault has a note for it (or the summary links it to one). `alias` is the
//                summary's wording when that note doesn't answer to it yet; `sure` says that
//                the note names the very article as its source.
//   candidates - has an article and no note. `match` is "exact" (the article the AI named,
//                or the name itself), "guess" (Wikipedia's best search hit) or "choice" (a
//                name shared by several articles: `options`). `similar` is a note that
//                goes by this name but came from a different article. `names` are the
//                summary's words for it, and `aliases` those that the new note should answer to (lib/wording.js).
//                `short` is set when the summary only has a part of the title that can mean
//                other things too: the note is then called "Colonia (Colonia del Sacramento)".
//                With a "choice" each option has its own.
//   missing    - no article found
async function sortNames({ names, links, notes, signal }) {
  const have = []; // { item, note } until the end
  const missing = [];
  const open = [];

  const linked = new Map();
  for (const link of links) {
    const hit = matchNote(notes, { names: [link.target] });
    if (hit) for (const text of [link.target, link.text]) linked.set(nameKey(text), hit.note);
  }

  // What the vault settles without Wikipedia: a link, or a note for that very article.
  for (const item of names) {
    const link = linked.get(nameKey(item.name));
    const known = link ? null : matchNote(notes, { names: [item.article], url: wiki.wikiArticleUrl(item.article) });
    if (link) have.push({ item, note: link });
    else if (known && known.via !== "alias") have.push({ item, note: known.note });
    else open.push(item);
  }

  const find = await lookupCached([...open, ...have.map(({ item }) => item)].flatMap((item) => [item.article, item.name]), signal);
  const byArticle = new Map();
  const wordings = []; // { candidate, name }
  for (const item of open) {
    let article = find(item.article) || find(item.name);
    if (article?.disambiguation) {
      const other = [find(item.article), find(item.name)].find((a) => a && !a.disambiguation);
      article = other || article;
    }
    const direct = Boolean(article);
    let byName = matchNote(notes, { names: [item.name] });
    if (!byName && article?.disambiguation) {
      // "Colonia", and the AI didn't say which: the note "Colonia (Colonia del Sacramento)"
      const made = notes.find((note) => !note.video && isShortTitleFor(note.title, item.name));
      if (made) byName = { note: made, via: "title" };
    }
    if (!article && !byName) article = await cached(`s:${item.name}`, () => wiki.searchArticle(item.name, signal));
    if (!article) {
      if (byName) have.push({ item, note: byName.note });
      else missing.push(item.name);
      continue;
    }

    const made = article.disambiguation ? null
      : matchNote(notes, { names: [article.title], url: article.url }) || namedInTitle(notes, article.title);
    if (made && made.via !== "alias") {
      have.push({ item, note: made.note });
      continue;
    }
    // A note goes by this name. It is about something else only if both sides name their
    // article and the two differ, as with "Mercury" the car and a note on the planet.
    const similar = byName || made;
    const differs = similar?.note.source && !article.disambiguation && !await isSource(similar.note, article, signal);
    if (similar && !(direct && differs)) {
      have.push({ item, note: similar.note });
      continue;
    }

    const key = articleKey(article.url);
    if (byArticle.has(key)) { // "Musk" after "Elon Musk"
      wordings.push({ candidate: byArticle.get(key), name: item.name });
      continue;
    }
    // A note without a source that has the name with something in parentheses, "Stanford
    // (university)": it may well be this, so the user is told.
    const maybe = similar || article.disambiguation || withoutParentheses(article.title) ? similar
      : { note: notes.find((note) => !note.video && !note.source && nameKey(withoutParentheses(note.title)) === nameKey(item.name)) };
    const candidate = {
      name: item.name,
      type: item.type,
      match: article.disambiguation ? "choice" : direct ? "exact" : "guess",
      key,
      title: article.title,
      url: article.url,
      description: article.description,
      extract: article.extract,
      ...(article.sectionOf ? { sectionOf: article.sectionOf } : {}),
      ...(maybe?.note ? { similar: maybe.note.title } : {})
    };
    if (article.disambiguation) {
      const options = await cached(`o:${article.title}`, () => wiki.fetchDisambiguationOptions(article.title, signal));
      candidate.options = options
        .map((o) => ({ key: articleKey(o.url), title: o.target, url: o.url, description: o.description }))
        .filter((o) => !matchNote(notes, { names: [o.title], url: o.url }))
        .slice(0, MAX_OPTIONS);
      if (!candidate.options.length) { missing.push(item.name); continue; }
    }
    byArticle.set(key, candidate);
    wordings.push({ candidate, name: item.name });
  }

  // For a "choice" the article isn't known yet: only a name Wikipedia doesn't have will do.
  const judged = await judgeWordings(
    wordings.map(({ candidate: c, name }) => (c.options ? { name, title: "", key: "" } : { name, title: c.title, key: c.key })),
    (titles) => lookupCached(titles, signal)
  );
  for (const candidate of byArticle.values()) Object.assign(candidate, { names: [], aliases: [] });
  for (const { candidate, name } of wordings) candidate.names.push(name);
  judged.forEach(({ alias }, i) => { if (alias) wordings[i].candidate.aliases.push(alias); });
  wordings.forEach(({ candidate: c, name }, i) => {
    if (c.options) {
      // The list of topics is what makes the name ambiguous.
      if (!c.aliases.length) for (const o of c.options) o.short ||= shortForm(name, o.title);
    } else if (judged[i].short && !c.short && !c.sectionOf && !opensWithLifeDates(c.extract) &&
      !c.names.some((other) => answersTo({ title: fileTitle(c.title) }, other))) {
      c.short = judged[i].short;
    }
  });
  return { candidates: [...byArticle.values()], have: await wordingsForNotes(have, find, signal), missing };
}

// The note "NSFNET (National Science Foundation Network)" for the article in its parentheses.
// Asked when no note has the article as its source or the title.
function namedInTitle(notes, title) {
  const key = nameKey(title);
  const note = notes.find((n) => !n.video && !n.source && nameKey(inParentheses(n.title)) === key);
  return note ? { note, via: "title" } : null;
}

// Did the note come from this article? Wikipedia renames articles, and the link of an older
// note then has the former title: "NSFNET" leads to "National Science Foundation Network".
async function isSource(note, article, signal) {
  const key = articleKey(article.url);
  if (note.source === key) return true;
  if (!note.sourceTitle || note.source.includes("#")) return false;
  const now = (await lookupCached([note.sourceTitle], signal))(note.sourceTitle);
  return Boolean(now) && !now.disambiguation && articleKey(now.url) === key;
}

// The names that have a note already, each with the alias that note still lacks. Offered only
// when the note is about the article the name stands for: it gives that article as its
// source, or it gives none and has the article's title (then the user has to confirm).
async function wordingsForNotes(have, find, signal) {
  const offers = [];
  for (const entry of have) {
    const { item, note } = entry;
    const article = find(item.article) || find(item.name);
    if (!article || article.disambiguation || answersTo(note, item.name)) continue;
    const key = articleKey(article.url);
    const sure = note.source === key;
    if (sure || (!note.source && nameKey(note.title) === nameKey(article.title))) offers.push({ entry, key, sure });
  }
  const judged = await judgeWordings(
    offers.map(({ entry, key }) => ({ name: entry.item.name, title: entry.note.title, key })),
    (titles) => lookupCached(titles, signal)
  );
  const offered = new Map();
  judged.forEach(({ alias }, i) => {
    const { entry, key, sure } = offers[i];
    if (alias && !answersTo(entry.note, alias)) offered.set(entry, { alias, sure, key, file: entry.note.file });
  });
  return have.map((entry) => ({ name: entry.item.name, note: entry.note.title, ...offered.get(entry) }));
}

async function review(appCfg, id, signal) {
  const entry = loadStore().notes[id];
  if (!entry) throw new Error("That note hasn't been scanned yet");
  const { notes, title, date, channel, summary, links } = await openNote(appCfg, id);
  return { id, title, date, channel, summary, ...await sortNames({ names: entry.names, links, notes, signal }) };
}

// Everything the page shows for one note.
async function reviewNote(appCfg, id, signal) {
  const { have, ...rest } = await review(appCfg, id, signal);
  return { ...rest, have: have.map(({ file, key, ...item }) => item) };
}

// Add wordings to notes that are in the vault already. This writes to those notes, so it
// takes only what the user asked for and works the rest out again itself:
//   id, names - names of the note `id` that the page offered under "have"
//   terms     - [{ url, aliases }] of picked terms that turned out to have a note
// → { added: [{ note, aliases }], failed: [{ note, aliases, reason }] }
async function addWordings(appCfg, { id = "", names = [], terms = [] }, signal) {
  const byFile = new Map(); // file -> { note, key, sure, aliases }
  const want = ({ file, note, key, sure, alias }) => {
    if (!byFile.has(file)) byFile.set(file, { note, key, sure, aliases: [] });
    byFile.get(file).aliases.push(alias);
  };
  if (id && names.length) {
    const { have } = await review(appCfg, id, signal);
    for (const item of have) if (item.alias && names.includes(item.name)) want(item);
  }
  if (terms.length) {
    const notes = await getVaultNotes(vaultFolders(appCfg));
    const pairs = terms.flatMap((term) => {
      const key = articleKey(term?.url);
      const hit = key && matchNote(notes, { url: term.url });
      return hit ? withAliases({}, term.aliases).aliases?.map((name) => ({ name, title: hit.note.title, key, file: hit.note.file })) || [] : [];
    });
    const judged = await judgeWordings(pairs, (titles) => lookupCached(titles, signal));
    pairs.forEach((pair, i) => { if (judged[i].alias) want({ ...pair, note: pair.title, sure: true, alias: judged[i].alias }); });
  }

  const added = [];
  const failed = [];
  await Promise.all([...byFile].map(async ([file, { note, key, sure, aliases }]) => {
    const isRightNote = (now) => !now.video && now.source === (sure ? key : "");
    try {
      const result = await addAliases(file, aliases, isRightNote);
      if (!result.added.length) return;
      rememberSavedNote(file, result.text);
      added.push({ note, aliases: result.added });
    } catch (err) {
      failed.push({ note, aliases, reason: err.code === "ENOENT" ? "it was moved or deleted" : err.message });
    }
  }));
  return { added, failed };
}

// ---- the user's choices ----

function cleanQueueItem(item) {
  const title = String(item?.title || "").trim();
  const key = articleKey(item?.url);
  const short = shortOf(item, title);
  return title && key
    ? withAliases({ key, title, url: String(item.url), type: item.type === "business" ? "business" : "term", ...(short ? { short } : {}) }, item.aliases)
    : null;
}

// The short name a page sent along, if it is a part of the title.
function shortOf(item, title) {
  const short = typeof item?.short === "string" ? item.short : "";
  return short && shortForm(short, title) === short ? short : "";
}

// `item` with more wordings, each once.
function withAliases(item, more) {
  const byKey = new Map();
  for (const value of [item.aliases, more].flat()) {
    const alias = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    if (alias && alias.length <= 120 && !byKey.has(alias.toLowerCase())) byKey.set(alias.toLowerCase(), alias);
  }
  const aliases = [...byKey.values()].slice(0, MAX_WORDINGS);
  return aliases.length ? { ...item, aliases } : item;
}

// Mark a note read: `add` joins the queue, `skip` (article keys the user unchecked)
// starts unchecked in later notes. `also` are terms picked from an earlier note that this
// one mentions too: they only gain this note's wordings, and its short name if they have none.
async function finishNote(id, { add = [], also = [], skip = [] }) {
  const data = loadStore();
  if (!data.notes[id]) throw new Error("That note hasn't been scanned yet");
  const queue = new Map(data.queue.map((item) => [item.key, item]));
  for (const item of add.map(cleanQueueItem).filter(Boolean)) {
    const before = queue.get(item.key);
    queue.set(item.key, withAliases({ ...item, ...(before?.short ? { short: before.short } : {}) }, before?.aliases));
    delete data.skipped[item.key];
  }
  for (const item of also) {
    const queued = queue.get(item?.key);
    if (!queued) continue;
    const short = queued.short || shortOf(item, queued.title);
    queue.set(item.key, withAliases({ ...queued, ...(short ? { short } : {}) }, item.aliases));
  }
  for (const key of skip) if (/^[a-z-]+\|./.test(key) && !queue.has(key)) data.skipped[key] = 1; // articleKey form
  data.queue = [...queue.values()];
  data.notes[id].read = new Date().toISOString();
  await saveStore();
  return publicState(data);
}

// Forget the scans of the unsorted notes, with their read marks, so they can be scanned and
// read again. Picked terms and terms unchecked before stay, and so do the scans of notes that
// have left the folder. The file as it was is kept as term-finder.json.before-reset.
async function resetScans(appCfg) {
  const { notes } = await listNotes(appCfg);
  const ids = notes.filter((note) => note.scanned).map((note) => note.id);
  if (ids.length) {
    await writes; // the copy has every scan that was saved
    await fs.promises.copyFile(storePath(), `${storePath()}.before-reset`)
      .catch((err) => { throw new Error(`Nothing was reset. Can't back up the scans: ${err.message}`); });
    const data = loadStore();
    const forgotten = new Map(ids.map((id) => [id, data.notes[id]]));
    for (const id of ids) delete data.notes[id];
    try {
      await saveStore();
    } catch (err) {
      // the file still has them, so the memory has to as well
      for (const [id, entry] of forgotten) data.notes[id] ??= entry;
      throw err;
    }
  }
  return { reset: ids.length };
}

// The alias each wording would give an existing note: pairs [{ name, title, url }], `url`
// being the Wikipedia link in the note's References. Nothing is written.
async function aliasesForPairs(pairs, signal) {
  const items = (Array.isArray(pairs) ? pairs : []).map((pair) => {
    const title = String(pair?.title || "").trim();
    return { name: String(pair?.name || "").trim(), title, url: String(pair?.url || "") || wiki.wikiArticleUrl(title) };
  });
  const judged = await judgeWordings(items.map((item) => ({ ...item, key: articleKey(item.url) })), (titles) => lookupCached(titles, signal));
  return { pairs: items.map((item, i) => ({ ...item, ...judged[i] })) };
}

async function removeFromQueue(keys) {
  const data = loadStore();
  const gone = new Set(keys);
  data.queue = data.queue.filter((item) => !gone.has(item.key));
  await saveStore();
  return publicState(data);
}

module.exports = {
  unsortedNotes,
  vaultFolders,
  storePath,
  listNotes,
  getSummary,
  saveScan,
  saveNamesForMarkdown,
  sortNames,
  reviewNote,
  addWordings,
  aliasesForPairs,
  finishNote,
  resetScans,
  removeFromQueue,
};
