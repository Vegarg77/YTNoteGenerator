#!/usr/bin/env node
// Adds the Wikipedia link to business notes that have none, so that the term finder and the
// check for an existing note know which company a note is about.
//
//   docker exec ytnotegenerator node scripts/link-business-notes.js            looks, changes nothing
//   docker exec ytnotegenerator node scripts/link-business-notes.js --apply    adds what it found
//   docker exec ytnotegenerator node scripts/link-business-notes.js --undo     takes it out again
//
// The first step lists every business note: linked already, would get a link, or left alone
// with the reason. What it found is saved as a plan, and --apply writes that plan and nothing
// else, without asking Wikipedia again. It keeps a copy of each note first. --undo takes the
// links of the last --apply out and leaves later edits in place. All of it can run twice.
//
// Business notes are recognized by this app's headings, wherever they are in the vault. Add
// --folder "Companies" to take in every other note in folders of that name.
const fs = require("fs");
const path = require("path");
const cfg = require("../lib/config");
const wiki = require("../lib/wiki");
const { vaultFolders } = require("../lib/term-finder");
const { resolveVaultRoots, parseNote, splitFrontmatter } = require("../lib/vault-index");
const { walkMarkdownFiles } = require("../lib/tags");
const { changeNote } = require("../lib/alias-writer");
const { isBusinessNote, findArticle, addLink, removeLink } = require("../lib/business-links");

const PAUSE_MS = Number(process.env.LINK_PAUSE_MS ?? 1000); // between two requests
const RETRY_MS = (process.env.LINK_RETRY_MS || "5000,15000,30000,60000").split(",").map(Number);
const MAX_FAILURES_IN_A_ROW = 3;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const workDir = () => path.join(path.dirname(cfg.getEnvPath()), "business-links");
const planFile = () => path.join(workDir(), "plan.json");

class NoAnswer extends Error {}

// Wikipedia calls one at a time, with a pause, and tried again when Wikipedia is too busy.
let free = 0;
function patient(call) {
  return async (...args) => {
    for (let i = 0; ; i += 1) {
      await wait(Math.max(0, free - Date.now()));
      try {
        return await call(...args, AbortSignal.timeout(60000));
      } catch (err) {
        if (i >= RETRY_MS.length) throw new NoAnswer(err.message);
        console.log(`  Wikipedia didn't answer (${err.message.slice(0, 120)}). Trying again in ${RETRY_MS[i] / 1000} s.`);
        await wait(RETRY_MS[i]);
      } finally {
        free = Date.now() + PAUSE_MS;
      }
    }
  };
}
const api = {
  lookupArticles: patient(wiki.lookupArticles),
  fetchDisambiguationOptions: patient(wiki.fetchDisambiguationOptions),
  getWikipediaPage: patient(wiki.getWikipediaPage)
};

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

async function vaultRoots() {
  const roots = await resolveVaultRoots(vaultFolders(cfg.getConfig()));
  if (!roots.length) throw new Error("No vault folder is set (Settings)");
  return roots;
}

async function businessNotes(folder) {
  const notes = [];
  for (const root of await vaultRoots()) {
    for (const file of await walkMarkdownFiles(root)) {
      const text = await fs.promises.readFile(file, "utf8");
      const note = parseNote(file, text);
      const { body } = splitFrontmatter(text);
      const name = path.relative(root, file);
      const inFolder = Boolean(folder) && path.dirname(name).split(path.sep).includes(folder);
      if (note.video || !(isBusinessNote(body) || inFolder)) continue;
      const made = /^####\s+(\d{4}-\d{2}-\d{2})/m.exec(body)?.[1] || "no date";
      notes.push({ ...note, text, body, name, made });
    }
  }
  return notes.sort((a, b) => a.name.localeCompare(b.name));
}

const list = (title, lines) => {
  console.log(`\n${title}: ${lines.length}`);
  for (const line of lines) console.log(`  ${line}`);
};

async function look(folder) {
  const notes = await businessNotes(folder);
  const open = notes.filter((note) => !note.source);
  console.log(`${notes.length} business notes, ${open.length} without a Wikipedia link. Nothing is changed.`);
  const links = [];
  const unsure = [];
  const unanswered = [];
  let inARow = 0;
  for (const [i, note] of open.entries()) {
    console.log(`[${i + 1}/${open.length}] ${note.title}`);
    if (inARow >= MAX_FAILURES_IN_A_ROW) { unanswered.push(note.name); continue; }
    try {
      const { url, why, reason } = await findArticle(note, api);
      inARow = 0;
      if (url) {
        addLink(note.text, url); // says now if there is no place for it
        links.push({ file: note.file, name: note.name, made: note.made, url, why });
      } else {
        unsure.push(`${note.name} (made ${note.made}): ${reason}`);
      }
    } catch (err) {
      if (err instanceof NoAnswer) {
        inARow += 1;
        unanswered.push(note.name);
      } else {
        unsure.push(`${note.name} (made ${note.made}): ${err.message}`);
      }
    }
  }
  writeJson(planFile(), { madeAt: new Date().toISOString(), links });
  list("Linked already", notes.filter((note) => note.source).map((note) => `${note.name} (made ${note.made})`));
  list("Would get a link", links.map((l) => `${l.name} (made ${l.made}) -> ${l.url}  [${l.why}]`));
  list("Not certain, left as they are", unsure);
  if (unanswered.length) list("Wikipedia didn't answer; run this again", unanswered);
  console.log(`\nThe plan is in ${planFile()}. Run this with --apply to add the ${links.length} links.`);
}

async function apply() {
  if (!fs.existsSync(planFile())) throw new Error("There is no plan yet. Run this without --apply first.");
  const { links } = JSON.parse(fs.readFileSync(planFile(), "utf8"));
  const backup = path.join(workDir(), `backup-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  const log = path.join(backup, "changes.json");
  const changes = [];
  const added = [];
  const same = [];
  const failed = [];
  for (const [i, { file, name, url }] of links.entries()) {
    try {
      const result = await changeNote(file, (text) => {
        if (parseNote(file, text).source) return { text };
        const change = addLink(text, url);
        // The copy and the log come first: whatever stops this, --undo knows of the note.
        const copy = path.join(backup, "notes", String(i), path.basename(file));
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        fs.writeFileSync(copy, text);
        if (!changes.some((c) => c.file === file)) changes.push({ file, name });
        Object.assign(changes.find((c) => c.file === file), { copy, from: change.from, to: change.to });
        writeJson(log, changes);
        return change;
      });
      (result.to ? added : same).push(name);
    } catch (err) {
      failed.push(`${name}: ${err.code === "ENOENT" ? "it was moved or deleted" : err.message}`);
    }
  }
  list("Link added", added);
  list("Had a link already", same);
  list("Left as they are", failed);
  if (changes.length) console.log(`\nThe notes as they were are in ${backup}. Run this with --undo to take the links out again.`);
}

async function undo() {
  const dirs = fs.existsSync(workDir()) ? fs.readdirSync(workDir()).filter((d) => d.startsWith("backup-")).sort() : [];
  const log = dirs.map((d) => path.join(workDir(), d, "changes.json")).filter((f) => fs.existsSync(f)).pop();
  if (!log) throw new Error("There is nothing to undo.");
  const done = [];
  const left = [];
  const again = []; // may work the next time
  for (const change of JSON.parse(fs.readFileSync(log, "utf8"))) {
    try {
      await changeNote(change.file, (text) => ({ text: removeLink(text, change) }));
      done.push(change.name);
    } catch (err) {
      if (err.code !== "ENOENT" && !/isn't there/.test(err.message)) again.push(change);
      left.push(`${change.name}: ${err.code === "ENOENT" ? "it was moved or deleted" : err.message}. As it was: ${change.copy}`);
    }
  }
  if (again.length) writeJson(log, again);
  else fs.renameSync(log, path.join(path.dirname(log), "undone.json"));
  list("Link taken out", done);
  list("Left as they are", left);
}

async function main(args) {
  cfg.loadDotenv();
  const at = args.indexOf("--folder");
  const folder = at >= 0 ? args[at + 1] : "";
  const rest = args.filter((arg, i) => at < 0 || (i !== at && i !== at + 1));
  if (rest.length > 1 || (rest[0] && !["--apply", "--undo"].includes(rest[0])) || (at >= 0 && (!folder || rest.length))) {
    throw new Error('Use it with nothing, --folder "name", --apply or --undo.');
  }
  if (rest[0] === "--apply") await apply();
  else if (rest[0] === "--undo") await undo();
  else await look(folder);
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
