const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const vi = require("../lib/vault-index");
const { formatAliasLines } = require("../webapp/frontmatter");
const { startServer } = require("./server_helper");

function makeVault(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ytng-vault-"));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

function termNote({ aliases = [], url = "" }) {
  return ["---", ...formatAliasLines(aliases), "---", "", "#### 2026-12-30", "", "## Summary", "Text.", "", "---", "",
    "## References", url ? `- ${url}` : "- https://en.wikipedia.org/", "", "#Energy"].join("\n");
}

const VIDEO = "#### 2026-12-01  10:00\n\n###### Channel: X\n\n## Summary:\n\nText.\n\n## Transcript:\n\nText.\n\n### Video Link:\n\nhttps://youtu.be/x\n\n#VN";

const note = (title, extra = {}) => ({ file: `/v/${title}.md`, title, aliases: [], source: "", video: null, ...extra });

// ---- names and links ----

test("nameKey: case, quotes, dashes and characters a file name can't hold don't matter", () => {
  assert.strictEqual(vi.nameKey("AC/DC"), vi.nameKey("AC DC"));
  assert.strictEqual(vi.nameKey("Lou Gehrig’s  Disease"), vi.nameKey("lou gehrig's disease"));
  assert.strictEqual(vi.nameKey("Aircraft–carrier"), vi.nameKey("Aircraft carrier"));
  assert.strictEqual(vi.nameKey("Apple Inc."), vi.nameKey("Apple Inc"));
  assert.notStrictEqual(vi.nameKey("Mercury (planet)"), vi.nameKey("Mercury"));
  assert.strictEqual(vi.nameKey("جوني سروجي"), "جوني سروجي");
});

test("articleKey: same article however the link is written", () => {
  const want = "en|mercury (planet)";
  assert.strictEqual(vi.articleKey("https://en.wikipedia.org/wiki/Mercury_(planet)"), want);
  assert.strictEqual(vi.articleKey("https://en.m.wikipedia.org/wiki/Mercury_%28planet%29"), want);
  assert.strictEqual(vi.articleKey("https://en.wikipedia.org/wiki/A#Some_part"), "en|a#some part");
  assert.strictEqual(vi.articleKey("https://de.wikipedia.org/wiki/A"), "de|a");
  assert.strictEqual(vi.articleKey("https://en.wikipedia.org/wiki/100%_pure"), "en|100% pure");
  for (const bad of ["", null, "https://en.wikipedia.org/", "https://wikipedia.org.evil.test/wiki/A", "nope"]) {
    assert.strictEqual(vi.articleKey(bad), "");
  }
});

// ---- reading a note ----

test("parseAliases: the app's own format, flow lists, plain values and none", () => {
  const names = ["Curie point", 'The "big" one', "C: drive", "- dash"];
  assert.deepStrictEqual(vi.parseAliases(formatAliasLines(names).join("\n")), names);
  assert.deepStrictEqual(vi.parseAliases('aliases: [a, "b, c", \'it\'\'s\']\ntags: [x]'), ["a", "b, c", "it's"]);
  assert.deepStrictEqual(vi.parseAliases("alias: Solo"), ["Solo"]);
  assert.deepStrictEqual(vi.parseAliases("aliases:\n- flush\n- left\ntags:\n- no"), ["flush", "left"]);
  assert.deepStrictEqual(vi.parseAliases("aliases: []\nlocation: 1, 2"), []);
  assert.deepStrictEqual(vi.parseAliases("location: 1, 2"), []);
});

test("parseNote: source article, CRLF and BOM, video notes", () => {
  const text = termNote({ aliases: ["Visa Inc."], url: "https://en.wikipedia.org/wiki/Visa_Inc." });
  const parsed = vi.parseNote("/v/Visa (payment card).md", `\uFEFF${text.replace(/\n/g, "\r\n")}`);
  assert.strictEqual(parsed.title, "Visa (payment card)");
  assert.deepStrictEqual(parsed.aliases, ["Visa Inc."]);
  assert.strictEqual(parsed.source, "en|visa inc.");
  assert.strictEqual(parsed.video, null);
  assert.strictEqual(vi.parseNote("/v/a.md", VIDEO).video.date, "2026-12-01 10:00");
});

test("parseNote: a hand-made list of Wikipedia links is nobody's source", () => {
  const text = "Hi\n\n## References\n- https://en.wikipedia.org/wiki/A\n- https://en.wikipedia.org/wiki/B";
  assert.strictEqual(vi.parseNote("/v/a.md", text).source, "");
  assert.strictEqual(vi.parseNote("/v/a.md", text).sourceTitle, "");
  const one = (link) => vi.parseNote("/v/a.md", `## References\n- ${link}\n`).sourceTitle;
  assert.strictEqual(one("https://en.wikipedia.org/wiki/NSFNET"), "NSFNET");
  assert.strictEqual(one("https://en.wikipedia.org/wiki/Dibb%C4%81_x#History"), "Dibbā x");
  assert.strictEqual(one("https://de.wikipedia.org/wiki/Damen"), "");
  assert.strictEqual(vi.parseNote("/v/a.md", "See https://en.wikipedia.org/wiki/A").source, "");
});

// ---- matching ----

test("matchNote: article first, then title, then alias", () => {
  const notes = [
    note("Boeing"),
    note("Visa (payment card)", { source: "en|visa inc." }),
    note("ICC (International Criminal Court)", { aliases: ["International Criminal Court"] })
  ];
  const find = (names, url) => {
    const m = vi.matchNote(notes, { names, url });
    return m && `${m.via}:${m.note.title}`;
  };
  assert.strictEqual(find(["Visa Inc."], "https://en.wikipedia.org/wiki/Visa_Inc."), "article:Visa (payment card)");
  assert.strictEqual(find(["boeing"]), "title:Boeing");
  assert.strictEqual(find(["International Criminal Court"]), "alias:ICC (International Criminal Court)");
  assert.strictEqual(find(["Airbus"], "https://en.wikipedia.org/wiki/Airbus"), null);
  assert.strictEqual(find([""], ""), null);
});

test("matchNote: a video note is never a note about its title", () => {
  assert.strictEqual(vi.matchNote([note("Concorde", { video: { id: "x", date: "" } })], { names: ["Concorde"] }), null);
});

// ---- the vault on disk ----

test("resolveVaultRoots: widens each folder to the Obsidian vault that holds it", async () => {
  const root = makeVault({ ".obsidian/app.json": "{}", "Video notes/a.md": "", "Dictionary/b.md": "" });
  const plain = makeVault({ "x/a.md": "", "y/b.md": "" });
  try {
    assert.deepStrictEqual(await vi.resolveVaultRoots([path.join(root, "Video notes"), path.join(root, "Dictionary"), root]), [root]);
    assert.deepStrictEqual(await vi.resolveVaultRoots([path.join(plain, "x"), "", path.join(plain, "y")]),
      [path.join(plain, "x"), path.join(plain, "y")]);
    assert.deepStrictEqual(await vi.resolveVaultRoots([path.join(plain, "x"), plain]), [plain]);
  } finally {
    fs.rmSync(root, { recursive: true });
    fs.rmSync(plain, { recursive: true });
  }
});

test("getVaultNotes: picks up edits, new notes and deletions", async () => {
  const root = makeVault({ "a.md": "one", "sub/b.md": "two" });
  const titles = async () => (await vi.getVaultNotes([root], { refresh: true })).map((n) => n.title).sort();
  try {
    assert.deepStrictEqual(await titles(), ["a", "b"]);
    fs.writeFileSync(path.join(root, "a.md"), "---\naliases: [Alpha]\n---\n");
    fs.rmSync(path.join(root, "sub/b.md"));
    fs.writeFileSync(path.join(root, "c.md"), "");
    assert.deepStrictEqual(await titles(), ["a", "c"]);
    assert.strictEqual((await vi.findExistingNote([root], { names: ["alpha"] })).note.title, "a");
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

test("server: a second Boeing is stopped, wherever the first one lives", async () => {
  const root = makeVault({
    ".obsidian/app.json": "{}",
    "Businesses/Boeing.md": termNote({ url: "https://en.wikipedia.org/wiki/Boeing" }),
    "Unsorted/.keep": ""
  });
  const unsorted = path.join(root, "Unsorted");
  const server = await startServer({
    YTNG_ENV_FILE: path.join(root, ".obsidian", "env"),
    OBSIDIAN_VAULT_DIR: unsorted, OBSIDIAN_NOTE_DIR: unsorted, OBSIDIAN_DICTIONARY_DIR: unsorted, OBSIDIAN_BUSINESS_DIR: unsorted
  });
  const boeing = { markdown: termNote({ url: "https://en.wikipedia.org/wiki/Boeing" }), noteTitle: "Boeing", noteType: "business" };
  try {
    const found = { title: "Boeing", folder: "Businesses", via: "title" };
    assert.deepStrictEqual(await server.post("/api/existing-note", { names: ["Boeing"] }), { existing: found });
    assert.deepStrictEqual(await server.post("/api/existing-note", { names: ["Airbus"] }), { existing: null });
    assert.deepStrictEqual(await server.post("/api/save-note", boeing), { saved: false, existing: found });
    assert.deepStrictEqual(fs.readdirSync(unsorted), [".keep"]);

    // deleted to be made afresh: no longer in the way, even right after the last check
    fs.rmSync(path.join(root, "Businesses/Boeing.md"));
    assert.deepStrictEqual(await server.post("/api/save-note", boeing), { saved: true, fileName: "Boeing.md" });

    // "Generate anyway" still writes a copy, and never over the first note
    assert.deepStrictEqual(await server.post("/api/save-note", { ...boeing, allowDuplicate: true }),
      { saved: true, fileName: "Boeing (2).md" });

    // two saves at the same moment: one note
    const airbus = { markdown: termNote({}), noteTitle: "Airbus", noteType: "dictionary" };
    const both = await Promise.all([server.post("/api/save-note", airbus), server.post("/api/save-note", airbus)]);
    assert.deepStrictEqual(both.map((r) => r.saved).sort(), [false, true]);

    // videos keep their old behavior: two videos can share a title
    const video = { markdown: VIDEO, noteTitle: "Boeing", noteType: "video" };
    assert.strictEqual((await server.post("/api/save-note", video)).fileName, "Boeing (3).md");
  } finally {
    await server.stop();
    fs.rmSync(root, { recursive: true });
  }
});
