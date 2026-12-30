// Term finder: the proper nouns in unsorted video notes that have no note yet, each with
// its Wikipedia article.
//
// "Unsorted" is the Video Notes folder itself, not its subfolders: new notes land there and
// leave it once they have been read. The vault is only read. What the finder has to keep
// (names found, notes read, terms picked) is one JSON file next to the settings file.
const fs = require("fs");
const path = require("path");
const { getEnvPath } = require("./config");
const { splitFrontmatter, nameKey, articleKey, matchNote, getVaultNotes } = require("./vault-index");
const { readVideoNote } = require("./video-note");
const { cleanNames } = require("../webapp/terms");
const wiki = require("./wiki");

const STORE_NAME = "term-finder.json";
const MAX_OPTIONS = 15;

function storePath() {
  return path.join(path.dirname(getEnvPath()), STORE_NAME);
}

// ---- store ----
// { notes: { id: { names: [{ name, article, type }], read? } },
//   queue: [{ key, title, url, type }], skipped: { articleKey: 1 } }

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
      version: 1,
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

// ---- notes ----

function vaultFolders(appCfg) {
  return [appCfg.OBSIDIAN_VAULT_DIR, appCfg.OBSIDIAN_DICTIONARY_DIR, appCfg.OBSIDIAN_BUSINESS_DIR, appCfg.OBSIDIAN_NOTE_DIR]
    .filter(Boolean);
}

// How Obsidian's file list sorts "File name (A to Z)": case and accents don't count, numbers
// go by value ("Part 2" before "Part 10"), punctuation comes before digits and letters.
const byFileName = new Intl.Collator("en", { usage: "sort", sensitivity: "base", numeric: true }).compare;

// Unsorted video notes in the order of Obsidian's file list, so the finder can be worked
// through beside the folder. Two notes with the same summary count once.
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
  const notes = unsortedNotes(
    await getVaultNotes(vaultFolders(appCfg), { refresh: true }), appCfg.OBSIDIAN_NOTE_DIR
  );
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
//   have       - the vault has a note for it (or the summary links it to one)
//   candidates - has an article and no note. `match` is "exact" (the article the AI named,
//                or the name itself), "guess" (Wikipedia's best search hit) or "choice" (a
//                name shared by several articles: `options`). `similar` is a note that
//                goes by this name but came from a different article.
//   missing    - no article found
async function sortNames({ names, links, notes, signal }) {
  const have = [];
  const missing = [];
  const open = [];

  const linked = new Map();
  for (const link of links) {
    const hit = matchNote(notes, { names: [link.target] });
    if (hit) for (const text of [link.target, link.text]) linked.set(nameKey(text), hit.note.title);
  }

  // What the vault settles without Wikipedia: a link, or a note for that very article.
  for (const item of names) {
    const link = linked.get(nameKey(item.name));
    const known = link ? null : matchNote(notes, { names: [item.article], url: wiki.wikiArticleUrl(item.article) });
    if (link) have.push({ name: item.name, note: link });
    else if (known && known.via !== "alias") have.push({ name: item.name, note: known.note.title });
    else open.push(item);
  }

  const find = await lookupCached(open.flatMap((item) => [item.article, item.name]), signal);
  const byArticle = new Map();
  for (const item of open) {
    let article = find(item.article) || find(item.name);
    if (article?.disambiguation) {
      const other = [find(item.article), find(item.name)].find((a) => a && !a.disambiguation);
      article = other || article;
    }
    const direct = Boolean(article);
    const byName = matchNote(notes, { names: [item.name] });
    if (!article && !byName) article = await cached(`s:${item.name}`, () => wiki.searchArticle(item.name, signal));
    if (!article) {
      if (byName) have.push({ name: item.name, note: byName.note.title });
      else missing.push(item.name);
      continue;
    }

    const made = article.disambiguation ? null : matchNote(notes, { names: [article.title], url: article.url });
    if (made && made.via !== "alias") {
      have.push({ name: item.name, note: made.note.title });
      continue;
    }
    // A note goes by this name. It is about something else only if both sides name their
    // article and the two differ, as with "Mercury" the car and a note on the planet.
    const similar = byName || made;
    const differs = similar?.note.source && !article.disambiguation && similar.note.source !== articleKey(article.url);
    if (similar && !(direct && differs)) {
      have.push({ name: item.name, note: similar.note.title });
      continue;
    }

    const key = articleKey(article.url);
    if (byArticle.has(key)) continue; // "Musk" after "Elon Musk"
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
      ...(similar ? { similar: similar.note.title } : {})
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
  }
  return { candidates: [...byArticle.values()], have, missing };
}

// Everything the page shows for one note.
async function reviewNote(appCfg, id, signal) {
  const entry = loadStore().notes[id];
  if (!entry) throw new Error("That note hasn't been scanned yet");
  const { notes, title, date, channel, summary, links } = await openNote(appCfg, id);
  return { id, title, date, channel, summary, ...await sortNames({ names: entry.names, links, notes, signal }) };
}

// ---- the user's choices ----

function cleanQueueItem(item) {
  const title = String(item?.title || "").trim();
  const key = articleKey(item?.url);
  return title && key ? { key, title, url: String(item.url), type: item.type === "business" ? "business" : "term" } : null;
}

// Mark a note read: `add` joins the queue, `skip` (article keys the user unchecked)
// starts unchecked in later notes.
async function finishNote(id, { add = [], skip = [] }) {
  const data = loadStore();
  if (!data.notes[id]) throw new Error("That note hasn't been scanned yet");
  const queue = new Map(data.queue.map((item) => [item.key, item]));
  for (const item of add.map(cleanQueueItem).filter(Boolean)) {
    queue.set(item.key, item);
    delete data.skipped[item.key];
  }
  for (const key of skip) if (/^[a-z-]+\|./.test(key) && !queue.has(key)) data.skipped[key] = 1; // articleKey form
  data.queue = [...queue.values()];
  data.notes[id].read = new Date().toISOString();
  await saveStore();
  return publicState(data);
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
  finishNote,
  removeFromQueue,
};
