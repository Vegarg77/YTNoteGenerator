// Changes a note that is already in the vault (changeNote), and adds aliases to one
// (addAliases). Every write to an existing note goes through changeNote.
//
// What addAliases writes: the new names in the note's `aliases` property, and nothing else.
// Every other byte stays (other properties, text, line endings). A property this code can't
// read for certain is left alone and reported.
//
// The vault syncs, and Obsidian may have the note open. So a note that changed in the last
// seconds is left until it is quiet, and the write goes through one open file: it is read
// again right before writing, and if a sync program swaps in a newer file meanwhile, that
// newer file is not touched and the change is tried again on it.
const fs = require("fs");
const { parseNote, parseAliases, splitFrontmatter } = require("./vault-index");
const { answersTo } = require("../webapp/link-names");

const QUIET_MS = 10000;
const ATTEMPTS = 3;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const quoted = (name) => JSON.stringify(name); // valid YAML, whatever the name holds

// `text` with `names` added to its `aliases` property. Throws when that can't be done safely.
function withNames(text, names) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const lines = text.slice(bom.length).split("\n");
  const cr = lines.length > 1 && lines[0].endsWith("\r") ? "\r" : "";
  const plain = lines.map((line) => line.replace(/\r$/, ""));
  const listOf = (indent) => names.map((name) => `${indent}- ${quoted(name)}${cr}`);
  const done = () => bom + lines.join("\n");

  if (plain[0] !== "---") {
    lines.unshift(`---${cr}`, `aliases:${cr}`, ...listOf("  "), `---${cr}`);
    return done();
  }
  const end = plain.indexOf("---", 1);
  // "---" can also be a line across the page: every line up to the next one has to read as
  // a property, a list item, an indented value or a comment.
  if (end < 0 || !plain.slice(1, end).every((line) => /^(?:[^\s#\-:][^:]*:(?:\s|$)|\s|-(?:\s|$)|#|$)/.test(line))) {
    throw new Error("its properties can't be read");
  }
  const keys = plain.slice(0, end).flatMap((line, i) => (/^["']?alias(?:es)?["']?\s*:/i.test(line) ? [i] : []));
  if (!keys.length) {
    lines.splice(end, 0, `aliases:${cr}`, ...listOf("  "));
    return done();
  }
  const at = keys[0];
  const value = /^aliases:(.*)$/.exec(plain[at])?.[1].trim();
  const next = plain[at + 1];
  if (keys.length > 1 || value === undefined) throw new Error("its aliases property can't be read");

  if (value === "" || value === "[]") {
    let last = at;
    while (value === "" && last + 1 < end && /^\s*-\s+\S/.test(plain[last + 1])) last += 1;
    // what follows has to be the next property, not the rest of a value
    if (last + 1 < end && !/^[^\s\-#]/.test(plain[last + 1])) throw new Error("its aliases property can't be read");
    if (value) lines[at] = `aliases:${cr}`;
    lines.splice(last + 1, 0, ...listOf(last > at ? /^\s*/.exec(plain[last])[0] : "  "));
    return done();
  }
  if (/^\[.*[^,\s].*\]$/.test(value) && !/,\s*\]$/.test(value) && !/\s#/.test(value) && !/^\s/.test(next)) {
    const close = lines[at].lastIndexOf("]");
    lines[at] = `${lines[at].slice(0, close)}, ${names.map(quoted).join(", ")}${lines[at].slice(close)}`;
    return done();
  }
  throw new Error("its aliases property isn't a list");
}

// withNames, checked: the note reads back with exactly the old aliases plus the new ones.
function addNames(text, names) {
  const out = withNames(text, names);
  const before = splitFrontmatter(text);
  const after = splitFrontmatter(out);
  const expected = [...parseAliases(before.yaml), ...names];
  if (after.body !== before.body || JSON.stringify(parseAliases(after.yaml)) !== JSON.stringify(expected)) {
    throw new Error("its aliases property can't be read");
  }
  return out;
}

async function readAll(handle) {
  const { size } = await handle.stat();
  const buffer = Buffer.alloc(size);
  let at = 0;
  while (at < size) {
    const { bytesRead } = await handle.read(buffer, at, size - at, at);
    if (!bytesRead) break;
    at += bytesRead;
  }
  return buffer.subarray(0, at);
}

async function writeAll(handle, buffer) {
  let at = 0;
  while (at < buffer.length) at += (await handle.write(buffer, at, buffer.length - at, at)).bytesWritten;
  await handle.truncate(buffer.length);
}

// One try. → what `change` gave, or null when the file was replaced or changed under us.
async function tryChange(file, change) {
  const handle = await fs.promises.open(file, "r+");
  try {
    const before = await readAll(handle);
    const text = before.toString("utf8");
    if (!Buffer.from(text, "utf8").equals(before)) throw new Error("it isn't a plain text file");
    const result = await change(text);
    if (result.text === text) return result;
    const out = Buffer.from(result.text, "utf8");

    if (!(await readAll(handle)).equals(before)) return null;
    try {
      await writeAll(handle, out);
    } catch (err) {
      await writeAll(handle, before).catch(() => {}); // a full disk: put it back as it was
      throw err;
    }
    // A sync program that swapped the file leaves our write in the old, unlinked one.
    const now = await fs.promises.readFile(file).catch(() => Buffer.alloc(0));
    return now.equals(out) ? result : null;
  } finally {
    await handle.close();
  }
}

const writes = new Map(); // file -> its last write; one at a time for each note

// Change the note at `file`. `change(text)` gets the note as it is on disk at that moment
// and gives { text, ... } with the new text (the same text: nothing is written), or throws
// to leave the note alone. It is asked again when the note changes meanwhile.
function changeNote(file, change, { quietMs = QUIET_MS } = {}) {
  const run = (writes.get(file) || Promise.resolve()).then(async () => {
    for (let i = 0; i < ATTEMPTS; i += 1) {
      const { mtimeMs } = await fs.promises.stat(file);
      const age = Math.max(0, Date.now() - mtimeMs); // another device's clock can be ahead
      if (age < quietMs) {
        await wait(quietMs - age);
        if ((await fs.promises.stat(file)).mtimeMs !== mtimeMs) continue; // being edited right now
      }
      const result = await tryChange(file, change);
      if (result) return result;
    }
    throw new Error("it is being edited");
  });
  const settled = run.catch(() => {}).then(() => {
    if (writes.get(file) === settled) writes.delete(file);
  });
  writes.set(file, settled);
  return run;
}

// Add `names` to the note at `file`. `isRightNote(note)` is asked about the note as it is
// on disk at that moment. → { added: [names], text }
function addAliases(file, names, isRightNote, options) {
  return changeNote(file, (text) => {
    const note = parseNote(file, text);
    if (!isRightNote(note)) throw new Error("it changed and no longer looks like the same note");
    const added = names.filter((name, i) => !answersTo(note, name) && !answersTo({ aliases: names.slice(0, i) }, name));
    return { added, text: added.length ? addNames(text, added) : text };
  }, options);
}

module.exports = { changeNote, addAliases, addNames };
