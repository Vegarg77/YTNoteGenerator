// Index of the notes already in the vault: their titles, aliases and (for notes this app
// wrote) the Wikipedia article they came from. Used to answer "is there already a note for
// this?" before a dictionary or business note is generated.
//
// Read-only: nothing here writes to the vault. Files are parsed once and re-read only when
// their size or modification time changes, so a check costs a directory walk, not a full read.
const fs = require("fs");
const path = require("path");
const { walkMarkdownFiles } = require("./tags");
const { isVideoNote, readVideoNote } = require("./video-note");

// Checks inside one batch share a walk; a match is always confirmed against the disk (see
// findExistingNote), so a deleted note never blocks a new one during this window.
const REFRESH_MS = 5000;
const BATCH = 32;
const MAX_NOTE_CHARS = 2 * 1024 * 1024; // same guard as the tag scan
const DOCKER_VAULT_ROOT = "/vault"; // docker-compose.yml mounts the whole vault here

// Names compare the way a reader would: case, curly quotes, dash style, and the characters
// a file name can't hold ("AC/DC" is saved as "AC DC") make no difference.
function nameKey(value) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/[\x00-\x1f\x80-\x9f]/g, "")
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\\/:*?"<>|#[\]_]/g, " ")
    .replace(/[-‐‑‒–—−]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/, "")
    .toLowerCase();
}

// "https://en.wikipedia.org/wiki/Mercury_(planet)#Orbit" -> "en|mercury (planet)#orbit".
// "" when it is not a Wikipedia article link.
function articleKey(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || "").trim());
  } catch {
    return "";
  }
  const host = /^([a-z-]+)(?:\.m)?\.wikipedia\.org$/i.exec(url.hostname);
  const page = /^\/wiki\/(.+)$/.exec(url.pathname);
  if (!host || !page) return "";
  const clean = (s) => {
    let text = s;
    try { text = decodeURIComponent(s); } catch { /* a stray "%": compare it raw */ }
    return text.normalize("NFC").replace(/_/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  };
  const section = clean(url.hash.replace(/^#/, ""));
  return `${host[1].toLowerCase()}|${clean(page[1])}${section ? `#${section}` : ""}`;
}

// The article's title as the link writes it, "NSFNET", to look it up. "" for other wikis.
function linkedTitle(rawUrl) {
  if (!articleKey(rawUrl).startsWith("en|")) return "";
  const page = new URL(String(rawUrl).trim()).pathname.slice("/wiki/".length);
  try { return decodeURIComponent(page).replace(/_/g, " ").trim(); } catch { return ""; }
}

// → { yaml, body }, line endings normalized. indexOf, not a lazy regex: see utils.js.
function splitFrontmatter(text) {
  const src = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!src.startsWith("---\n")) return { yaml: "", body: src };
  const at = src.indexOf("\n---\n", 3);
  if (at >= 0) return { yaml: src.slice(4, at), body: src.slice(at + 5) };
  if (src.endsWith("\n---")) return { yaml: src.slice(4, -4), body: "" };
  return { yaml: "", body: src };
}

function unquoteYaml(raw) {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

// Split "a, "b, c", d" on the commas outside quotes.
function splitFlowList(text) {
  const items = text.match(/\s*(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^,]+)/g) || [];
  return items.map((item) => item.trim()).filter(Boolean);
}

// The `aliases:` (or `alias:`) names of a note: [a, "b, c"], a plain value, or a dash list.
function parseAliases(yaml) {
  const lines = String(yaml || "").split("\n");
  const at = lines.findIndex((line) => /^alias(?:es)?:/i.test(line));
  if (at < 0) return [];
  const inline = lines[at].replace(/^alias(?:es)?:/i, "").trim();
  const raw = [];
  if (inline) {
    raw.push(...splitFlowList(inline.replace(/^\[/, "").replace(/\]$/, "")));
  } else {
    for (const line of lines.slice(at + 1)) {
      const item = /^\s*-\s+(.*)$/.exec(line);
      if (!item) break;
      raw.push(item[1]);
    }
  }
  return raw.map((item) => String(unquoteYaml(item)).trim()).filter(Boolean);
}

// The article a generated note came from: the one Wikipedia link in its References section.
// A section with several links is somebody's own list, not this app's source line.
function sourceLink(body) {
  const text = `\n${body}`;
  const at = text.lastIndexOf("\n## References");
  if (at < 0) return "";
  const links = text.slice(at).match(/https?:\/\/[a-z.-]+\.wikipedia\.org\/wiki\/[^\s<>\]]+/gi) || [];
  return links.length === 1 ? links[0] : "";
}

function parseNote(file, text) {
  const { yaml, body } = splitFrontmatter(text);
  const video = isVideoNote(body) ? readVideoNote(body) : null;
  const link = sourceLink(body);
  return {
    file,
    title: path.basename(file).replace(/\.md$/i, ""),
    aliases: parseAliases(yaml),
    source: articleKey(link),
    sourceTitle: linkedTitle(link),
    // for the term finder; the summary itself is read again when it is needed
    video: video && { id: video.id, summaryId: video.summaryId, date: video.date }
  };
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

// The folders that make up "the whole vault". The configured paths can all be subfolders
// (Vault Root is only the tag-scan root), so each one is widened to the Obsidian vault that
// holds it: the nearest folder with a .obsidian directory, else the Docker vault mount.
async function resolveVaultRoots(dirs) {
  const isDir = async (dir) => (await fs.promises.stat(dir).catch(() => null))?.isDirectory() || false;
  const roots = [];
  for (const raw of dirs) {
    if (!String(raw || "").trim()) continue;
    const dir = path.resolve(String(raw).trim());
    if (roots.some((root) => isInside(root, dir))) continue;
    let root = "";
    for (let at = dir; ; at = path.dirname(at)) {
      if (await isDir(path.join(at, ".obsidian"))) { root = at; break; }
      if (path.dirname(at) === at) break;
    }
    if (!root && isInside(DOCKER_VAULT_ROOT, dir) && await isDir(DOCKER_VAULT_ROOT)) root = DOCKER_VAULT_ROOT;
    root = root || dir;
    for (let i = roots.length - 1; i >= 0; i -= 1) {
      if (isInside(root, roots[i])) roots.splice(i, 1);
    }
    roots.push(root);
  }
  return roots;
}

const cache = new Map(); // file -> { mtimeMs, size, note }
let current = { key: "", at: 0, notes: [] };
let refreshing = null; // { key, promise }
// Notes this server just wrote. A walk that was already under way can miss them.
const justSaved = new Map(); // file -> note

async function readNotes(dirs) {
  const files = [];
  for (const root of await resolveVaultRoots(dirs)) await walkMarkdownFiles(root, files);
  const seen = new Set(files);
  for (const file of cache.keys()) if (!seen.has(file)) cache.delete(file);

  const notes = [];
  for (let i = 0; i < files.length; i += BATCH) {
    notes.push(...await Promise.all(files.slice(i, i + BATCH).map(async (file) => {
      const stat = await fs.promises.stat(file).catch(() => null);
      if (!stat) return null;
      const hit = cache.get(file);
      if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.note;
      const text = await fs.promises.readFile(file, "utf8").catch(() => null);
      // Unreadable or huge: the file name still counts as a title. Not cached when
      // unreadable, so the next check tries again.
      const note = parseNote(file, text === null || text.length > MAX_NOTE_CHARS ? "" : text);
      if (text !== null) cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, note });
      return note;
    })));
  }
  for (const [file, note] of justSaved) {
    if (!seen.has(file) && await fs.promises.stat(file).catch(() => null)) notes.push(note);
    else justSaved.delete(file);
  }
  return notes.filter(Boolean);
}

// Count a note this server just wrote, without walking the vault again.
function rememberSavedNote(file, markdown) {
  const note = parseNote(file, markdown);
  justSaved.set(file, note);
  current.notes = [...current.notes.filter((n) => n.file !== file), note];
}

// Every note in the vault that holds `dirs`. `refresh` skips the short reuse window.
async function getVaultNotes(dirs, { refresh = false } = {}) {
  const key = dirs.join("\n");
  if (!refresh && current.key === key && Date.now() - current.at < REFRESH_MS) return current.notes;
  if (refreshing?.key === key && !refresh) return refreshing.promise;
  const promise = readNotes(dirs).then((notes) => {
    current = { key, at: Date.now(), notes };
    return notes;
  });
  refreshing = { key, promise };
  try {
    return await promise;
  } finally {
    if (refreshing?.promise === promise) refreshing = null;
  }
}

// Maps from article, title and alias to the note, built once per list of notes. The first
// note wins, as in a plain search. Video notes are left out.
const lookups = new WeakMap(); // notes -> { bySource, byTitle, byAlias }
function lookupFor(notes) {
  let lookup = lookups.get(notes);
  if (lookup) return lookup;
  lookup = { bySource: new Map(), byTitle: new Map(), byAlias: new Map() };
  const add = (map, key, value) => { if (key && !map.has(key)) map.set(key, value); };
  for (const note of notes) {
    if (note.video) continue;
    add(lookup.bySource, note.source, note);
    add(lookup.byTitle, nameKey(note.title), note);
    for (const alias of note.aliases) add(lookup.byAlias, nameKey(alias), { note, alias });
  }
  lookups.set(notes, lookup);
  return lookup;
}

// The note that already covers this article, or null. In order: the same Wikipedia article
// (finds a note that was renamed), the same title, then an alias. `names` are the titles the
// new note would go by. `notes` comes from getVaultNotes and is not changed afterwards.
function matchNote(notes, { names = [], url = "" } = {}) {
  const { bySource, byTitle, byAlias } = lookupFor(notes);
  const made = bySource.get(articleKey(url));
  if (made) return { note: made, via: "article" };
  const keys = names.map(nameKey).filter(Boolean);
  for (const key of keys) if (byTitle.has(key)) return { note: byTitle.get(key), via: "title" };
  for (const key of keys) if (byAlias.has(key)) return { ...byAlias.get(key), via: "alias" };
  return null;
}

// matchNote against the live vault. A match is confirmed on disk, so a note deleted a
// second ago (to generate it afresh) doesn't count.
async function findExistingNote(dirs, query) {
  let match = matchNote(await getVaultNotes(dirs), query);
  if (match && !await fs.promises.stat(match.note.file).catch(() => null)) {
    match = matchNote(await getVaultNotes(dirs, { refresh: true }), query);
  }
  return match;
}

// What the browser is told about a match.
function describeMatch(match) {
  if (!match) return null;
  return {
    title: match.note.title,
    folder: path.basename(path.dirname(match.note.file)),
    via: match.via,
    ...(match.alias ? { alias: match.alias } : {})
  };
}

module.exports = {
  nameKey,
  articleKey,
  splitFrontmatter,
  parseAliases,
  parseNote,
  resolveVaultRoots,
  getVaultNotes,
  matchNote,
  findExistingNote,
  rememberSavedNote,
  describeMatch,
};
