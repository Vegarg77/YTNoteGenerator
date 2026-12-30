const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { wikiFetch, requests } = require("./wiki_stub");
const wiki = require("../lib/wiki");
const { sortNames, unsortedNotes } = require("../lib/term-finder");
const { startServer } = require("./server_helper");

const url = (title) => wiki.wikiArticleUrl(title);
const name = (n, article = n, type = "term") => ({ name: n, article, type });
const note = (title, { aliases = [], source = "" } = {}) => ({ file: `/v/${title}.md`, title, aliases, source, video: null });

async function sorted(names, notes = [], links = []) {
  const real = global.fetch;
  global.fetch = wikiFetch;
  try {
    return await sortNames({ names, notes, links });
  } finally {
    global.fetch = real;
  }
}

// ---- Wikipedia lookups ----

test("lookupArticles: redirects, sections, lists, missing titles, 20 to a request", async () => {
  const real = global.fetch;
  global.fetch = wikiFetch;
  try {
    requests.length = 0;
    const filler = Array.from({ length: 20 }, (_, i) => `Nothing ${i}`);
    const found = await wiki.lookupArticles(["boeing Company", "boeing", "Private branch exchange", "Mercury", "bad|title", ...filler]);
    assert.strictEqual(requests.length, 2);
    assert.strictEqual(found.get("boeing Company").title, "Boeing");
    assert.deepStrictEqual(found.get("boeing"), {
      title: "Boeing", url: url("Boeing"), description: "American aerospace company", extract: "Boeing is a thing."
    });
    const pbx = found.get("Private branch exchange");
    assert.strictEqual(pbx.title, "Private branch exchange");
    assert.strictEqual(pbx.sectionOf, "Business telephone system");
    assert.strictEqual(pbx.url, `${url("Business telephone system")}#Private_branch_exchange`);
    assert.strictEqual(found.get("Mercury").disambiguation, true);
    assert.strictEqual(found.get("Nothing 3"), null);
    assert.ok(!found.has("bad|title"));
  } finally {
    global.fetch = real;
  }
});

// ---- sorting a note's names ----

test("sortNames: an article without a note is a candidate", async () => {
  const { candidates, have, missing } = await sorted([name("Airbus", "Airbus", "business"), name("Zorp Quux")]);
  assert.deepStrictEqual(candidates, [{
    name: "Airbus", type: "business", match: "exact", key: "en|airbus", title: "Airbus", url: url("Airbus"),
    description: "European aerospace corporation", extract: "Airbus is a thing."
  }]);
  assert.deepStrictEqual(have, []);
  assert.deepStrictEqual(missing, ["Zorp Quux"]);
});

test("sortNames: names the vault covers are left out, however they match", async () => {
  const notes = [
    note("Boeing"),
    note("Visa (payment card)", { source: "en|visa inc." }),
    note("Mouse (rodent)", { aliases: ["mice"] })
  ];
  const { candidates, have } = await sorted([
    name("The Boeing Company", "Boeing Company"), // redirect to a titled note
    name("Visa", "Visa Inc."),                    // renamed note, found by its source article
    name("mice", "No Such Page"),                 // alias, and Wikipedia has nothing better
    name("the jet maker", "Airbus")               // linked in the summary to a note
  ], notes, [{ target: "Boeing", text: "the jet maker" }]);
  assert.deepStrictEqual(candidates, []);
  assert.deepStrictEqual(Object.fromEntries(have.map((h) => [h.name, h.note])), {
    "The Boeing Company": "Boeing", "Visa": "Visa (payment card)", "mice": "Mouse (rodent)", "the jet maker": "Boeing"
  });
});

test("sortNames: the same name for a different article is offered, and says so", async () => {
  const planet = note("Mercury (planet)", { aliases: ["Mercury"], source: "en|mercury (planet)" });
  const car = await sorted([name("Mercury", "Mercury (automobile)", "business")], [planet]);
  assert.strictEqual(car.candidates[0].title, "Mercury (automobile)");
  assert.strictEqual(car.candidates[0].similar, "Mercury (planet)");

  // a hand-written note doesn't say what it is about: trust it
  const own = await sorted([name("Mercury", "Mercury (automobile)")], [note("Mercury")]);
  assert.deepStrictEqual(own.have, [{ name: "Mercury", note: "Mercury" }]);
});

test("sortNames: a shared name asks for a choice, a search hit is only a guess", async () => {
  const notes = [note("Mercury (planet)", { source: "en|mercury (planet)" })];
  const { candidates } = await sorted([name("Mercury"), name("Seattle area")], notes);
  assert.strictEqual(candidates[0].match, "choice");
  assert.deepStrictEqual(candidates[0].options.map((o) => o.title), ["Mercury (automobile)"]);
  assert.strictEqual(candidates[1].match, "guess");
  assert.strictEqual(candidates[1].title, "Seattle");
});

test("sortNames: two names for one article make one candidate", async () => {
  const { candidates } = await sorted([name("Boeing"), name("Boeing Company")]);
  assert.deepStrictEqual(candidates.map((c) => c.name), ["Boeing"]);
});

// ---- order ----

test("unsortedNotes: the order of Obsidian's file list, whatever the dates", () => {
  const order = ["_Draft", "(Live) Show", "1944", "2 Guys", "10 Cars", "apple", "Écoles", "Edison", "Part 2", "Part 10", "Zebra"];
  const notes = order.map((title, i) => ({ file: `/v/${title}.md`, title, video: { id: `v${i}`, date: `20${30 - i}-01-01` } }));
  const mixed = [...notes.slice(6), ...notes.slice(0, 6)];
  assert.deepStrictEqual(unsortedNotes(mixed, "/v").map((n) => n.title),
    ["_Draft", "(Live) Show", "2 Guys", "10 Cars", "1944", "apple", "Écoles", "Edison", "Part 2", "Part 10", "Zebra"]);

  // a copy of a note counts once, under the name that comes first
  const twin = { ...notes[10], file: "/v/Aardvark.md", title: "Aardvark" };
  assert.deepStrictEqual(unsortedNotes([notes[10], notes[5], twin], "/v").map((n) => n.title), ["Aardvark", "apple"]);
});

// ---- through the server ----

const video = (date, summary) => `#### ${date}  10:00\n\n###### Channel: C\n\n## Summary:\n\n${summary}\n\n## Transcript:\n\nx\n\n### Video Link:\n\nx\n\n#VN`;

test("server: scan, read, pick, and keep it all across a restart; the vault is untouched", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ytng-finder-"));
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  put("vault/.obsidian/app.json", "{}");
  put("vault/Unsorted/New.md", video("2026-12-02", "Boeing and Airbus."));
  put("vault/Unsorted/Old.md", video("2025-01-02", "Airbus in Seattle."));
  put("vault/Unsorted/list.md", "Airbus");
  put("vault/Videos/Checked.md", video("2025-01-01", "Airbus again."));
  put("vault/Businesses/Boeing.md", "x");
  fs.mkdirSync(path.join(root, "config"));
  const unsorted = path.join(root, "vault/Unsorted");
  const env = {
    YTNG_ENV_FILE: path.join(root, "config/.env"),
    OBSIDIAN_VAULT_DIR: unsorted, OBSIDIAN_NOTE_DIR: unsorted,
    OBSIDIAN_DICTIONARY_DIR: unsorted, OBSIDIAN_BUSINESS_DIR: unsorted
  };
  const start = () => startServer(env, ["-r", path.join(__dirname, "wiki_stub.js")]);
  let server = await start();
  try {
    let list = await server.get("/api/term-finder");
    assert.deepStrictEqual(list.notes.map((n) => [n.title, n.scanned]), [["New", false], ["Old", false]]);
    const id = list.notes[0].id;

    assert.strictEqual((await server.get(`/api/term-finder/summary?id=${id}`)).summary, "Boeing and Airbus.");
    await assert.rejects(server.get(`/api/term-finder/note?id=${id}`), /hasn't been scanned/);
    assert.deepStrictEqual(await server.post("/api/term-finder/names", {
      id, names: [name("Boeing"), name("Airbus", "Airbus", "business"), name("Seattle")]
    }), { names: 2 }, "Seattle isn't in this summary");

    const review = await server.get(`/api/term-finder/note?id=${id}`);
    assert.deepStrictEqual(review.candidates.map((c) => c.title), ["Airbus"]);
    assert.deepStrictEqual(review.have, [{ name: "Boeing", note: "Boeing" }]);

    const airbus = { key: "en|airbus", title: "Airbus", url: url("Airbus"), type: "business" };
    const done = await server.post("/api/term-finder/done", { id, add: [airbus, { title: "x", url: "https://evil.test/" }], skip: ["en|seattle", "junk", 7, null] });
    assert.deepStrictEqual(done, { queue: [airbus], skipped: ["en|seattle"] });

    // the shared 5 MB body limit holds here too, and the server carries on
    await assert.rejects(server.post("/api/term-finder/names", { id, names: ["x".repeat(6 * 1024 * 1024)] }));

    await server.stop();
    server = await start();
    list = await server.get("/api/term-finder");
    assert.deepStrictEqual(list.queue, [airbus]);
    assert.deepStrictEqual(list.notes.map((n) => [n.title, n.scanned, n.read]), [["New", true, true], ["Old", false, false]]);
    assert.deepStrictEqual((await server.post("/api/term-finder/queue-remove", { keys: ["en|airbus"] })).queue, []);

    // a new video that brought its names along needs no scan
    await server.post("/api/save-note", {
      noteType: "video", noteTitle: "Fresh", markdown: video("2026-12-30", "On Airbus."), names: [name("Airbus")]
    });
    const fresh = (await server.get("/api/term-finder")).notes.find((n) => n.title === "Fresh");
    assert.deepStrictEqual([fresh.scanned, fresh.names, fresh.read], [true, 1, false]);

    assert.strictEqual(fs.readFileSync(path.join(unsorted, "New.md"), "utf8"), video("2026-12-02", "Boeing and Airbus."));
    assert.deepStrictEqual(fs.readdirSync(unsorted).sort(), ["Fresh.md", "New.md", "Old.md", "list.md"]);
  } finally {
    await server.stop();
    fs.rmSync(root, { recursive: true });
  }
});

test("server: a damaged results file is reported, never replaced", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ytng-finder-"));
  fs.writeFileSync(path.join(root, "term-finder.json"), "{broken");
  const server = await startServer({ YTNG_ENV_FILE: path.join(root, ".env"), OBSIDIAN_NOTE_DIR: root });
  try {
    await assert.rejects(server.get("/api/term-finder"), /Can't read .*term-finder\.json/);
    assert.strictEqual(fs.readFileSync(path.join(root, "term-finder.json"), "utf8"), "{broken");
  } finally {
    await server.stop();
    fs.rmSync(root, { recursive: true });
  }
});
