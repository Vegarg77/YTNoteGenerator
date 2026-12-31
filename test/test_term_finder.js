const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { wikiFetch, requests } = require("./wiki_stub");
const wiki = require("../lib/wiki");
const { sortNames, unsortedNotes } = require("../lib/term-finder");
const { summaryId } = require("../lib/video-note");
const { startServer } = require("./server_helper");

const url = (title) => wiki.wikiArticleUrl(title);
const name = (n, article = n, type = "term") => ({ name: n, article, type });
const note = (title, { aliases = [], source = "", sourceTitle = "" } = {}) => ({ file: `/v/${title}.md`, title, aliases, source, sourceTitle, video: null });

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
    description: "European aerospace corporation", extract: "Airbus is a thing.", names: ["Airbus"], aliases: []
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
  assert.deepStrictEqual(candidates[0].names, ["Boeing", "Boeing Company"]);
  assert.deepStrictEqual(candidates[0].aliases, ["Boeing Company"]);
});

test("sortNames: the summary's wordings come along, unless they are too general", async () => {
  const { candidates } = await sorted([
    name("Mercury", "Mercury (automobile)"), name("Mercury Cougar XR-7", "Mercury (automobile)"), name("Zorp 500", "Mercury"), name("Mercury")
  ]);
  assert.deepStrictEqual(candidates.map((c) => [c.title, c.match, c.aliases]), [
    ["Mercury (automobile)", "exact", ["Mercury Cougar XR-7"]],
    ["Mercury", "choice", ["Zorp 500"]]
  ]);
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

const linked = (video, summary) => `#### 2026-01-01  10:00\n\n###### Channel: C\n\n## Summary:\n\n${summary}\n\n## Transcript:\n\nx\n\n### Video Link:\n\nhttps://www.youtube.com/watch?v=${video}\n\n#VN`;

function finderVault(files, store) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ytng-finder-"));
  for (const [rel, text] of Object.entries({ ".obsidian/app.json": "{}", ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, "v", rel)), { recursive: true });
    fs.writeFileSync(path.join(root, "v", rel), text);
  }
  const file = path.join(root, "term-finder.json");
  if (store) fs.writeFileSync(file, JSON.stringify(store));
  const dir = path.join(root, "v/Unsorted");
  return {
    root, dir, file,
    read: () => JSON.parse(fs.readFileSync(file, "utf8")),
    start: () => startServer({
      YTNG_ENV_FILE: path.join(root, ".env"), OBSIDIAN_VAULT_DIR: dir, OBSIDIAN_NOTE_DIR: dir, OBSIDIAN_DICTIONARY_DIR: dir, OBSIDIAN_BUSINESS_DIR: dir
    }, ["-r", path.join(__dirname, "wiki_stub.js")])
  };
}

test("server: linking a note keeps its scan and read mark; wordings from several notes add up", async () => {
  const vault = finderVault({
    "Unsorted/A.md": linked("aaaaaaaaaaa", "The Boeing Company built it."), "Unsorted/B.md": linked("bbbbbbbbbbb", "A Boeing 9000 XL flew.")
  });
  const server = await vault.start();
  try {
    const [a, b] = (await server.get("/api/term-finder")).notes.map((n) => n.id);
    await server.post("/api/term-finder/names", { id: a, names: [name("The Boeing Company", "Boeing", "business")] });
    await server.post("/api/term-finder/names", { id: b, names: [name("Boeing 9000 XL", "Boeing")] });
    const pick = (await server.get(`/api/term-finder/note?id=${a}`)).candidates[0];
    await server.post("/api/term-finder/done", { id: a, add: [pick] });
    const again = (await server.get(`/api/term-finder/note?id=${b}`)).candidates[0];
    const done = await server.post("/api/term-finder/done", { id: b, also: [{ key: again.key, aliases: again.aliases }, { key: "en|gone", aliases: ["x"] }] });
    assert.deepStrictEqual(done.queue, [{
      key: "en|boeing", title: "Boeing", url: url("Boeing"), type: "business", aliases: ["Boeing Company", "Boeing 9000 XL"]
    }]);

    fs.writeFileSync(path.join(vault.dir, "A.md"), linked("aaaaaaaaaaa", "[[Boeing]] built it."));
    const list = await server.get("/api/term-finder");
    assert.deepStrictEqual(list.notes.map((n) => [n.title, n.scanned, n.read]), [["A", true, true], ["B", true, true]]);

    const { pairs } = await server.post("/api/term-finder/aliases", { pairs: [
      { name: "Boeing 9000 XL", title: "Boeing", url: url("Boeing") }, { name: "Mercury", title: "Planet One", url: url("Mercury (planet)") },
      { name: "Mercury", title: "Mercury (planet)" }
    ] });
    assert.deepStrictEqual(pairs.map((p) => p.alias), ["Boeing 9000 XL", "", ""]);
    assert.match(pairs[1].reason, /too general/);
    assert.match(pairs[2].reason, /title/);
  } finally {
    await server.stop();
    fs.rmSync(vault.root, { recursive: true });
  }
});

test("sortNames: a note that exists is offered the wording it lacks, if it is about that article", async () => {
  const offers = async (item, existing, links) => {
    const { have } = await sorted([item], [existing], links);
    return have.map((h) => [h.note, h.alias, h.sure]);
  };
  const jet = name("Boeing 9000 XL", "Boeing Company"); // a redirect to Boeing
  assert.deepStrictEqual(await offers(jet, note("Boeing", { source: "en|boeing" })), [["Boeing", "Boeing 9000 XL", true]]);
  assert.deepStrictEqual(await offers(jet, note("My planes", { source: "en|boeing" })), [["My planes", "Boeing 9000 XL", true]]);
  // no source in the note: its title fits, but only the user can tell
  assert.deepStrictEqual(await offers(jet, note("Boeing")), [["Boeing", "Boeing 9000 XL", false]]);
  // it has the wording, in the singular, or as its title
  for (const aliases of [["boeing 9000 xl"], ["Boeing‑9000 XL"]]) {
    assert.deepStrictEqual(await offers(jet, note("Boeing", { source: "en|boeing", aliases })), [["Boeing", undefined, undefined]]);
  }
  assert.deepStrictEqual(await offers(name("Boeing 747s", "Boeing"), note("Boeing", { source: "en|boeing", aliases: ["Boeing 747"] })), [["Boeing", undefined, undefined]]);
  assert.deepStrictEqual(await offers(name("Boeing"), note("Boeing", { source: "en|boeing" })), [["Boeing", undefined, undefined]]);
  // too general, or a note about something else
  assert.deepStrictEqual(await offers(name("Mercury", "Mercury (planet)"), note("Planet One", { source: "en|mercury (planet)" })), [["Planet One", undefined, undefined]]);
  assert.deepStrictEqual(await offers(jet, note("Plane makers", { source: "en|airbus" }), [{ target: "Plane makers", text: "Boeing 9000 XL" }]), [["Plane makers", undefined, undefined]]);
});

test("server: finishing a video adds the checked wordings to existing notes, and only those", async () => {
  const boeing = "---\naliases:\n  - \"Boeing Co\"\nlocation: [1, 2]\n---\n## Summary\nText.\n\n## References\n- https://en.wikipedia.org/wiki/Boeing\n";
  const airbus = "---\naliases: []\n---\n## References\n- https://en.wikipedia.org/wiki/Airbus\n";
  const summary = linked("aaaaaaaaaaa", "A Boeing 9000 XL, an Airbus 1 and a Seattle 5.");
  const vault = finderVault({
    "Unsorted/A.md": summary, "Dict/Boeing.md": boeing, "Dict/Airbus.md": airbus, "Dict/Seattle.md": "By hand."
  });
  const at = (rel) => path.join(vault.root, "v", rel);
  const old = new Date(Date.now() - 60000);
  for (const rel of ["Dict/Boeing.md", "Dict/Airbus.md", "Dict/Seattle.md"]) fs.utimesSync(at(rel), old, old);
  const server = await vault.start();
  try {
    const [{ id }] = (await server.get("/api/term-finder")).notes;
    await server.post("/api/term-finder/names", { id, names: [name("Boeing 9000 XL", "Boeing"), name("Airbus 1", "Airbus"), name("Seattle 5", "Seattle")] });
    const { have } = await server.get(`/api/term-finder/note?id=${id}`);
    assert.deepStrictEqual(have, [
      { name: "Boeing 9000 XL", note: "Boeing", alias: "Boeing 9000 XL", sure: true },
      { name: "Airbus 1", note: "Airbus", alias: "Airbus 1", sure: true },
      { name: "Seattle 5", note: "Seattle", alias: "Seattle 5", sure: false }
    ]);
    await server.post("/api/term-finder/done", { id });
    assert.strictEqual(fs.readFileSync(at("Dict/Boeing.md"), "utf8"), boeing, "nothing is written until asked");

    const result = await server.post("/api/term-finder/wordings", { id, names: ["Boeing 9000 XL", "Not in this video"] });
    assert.deepStrictEqual(result, { added: [{ note: "Boeing", aliases: ["Boeing 9000 XL"] }], failed: [] });
    assert.strictEqual(fs.readFileSync(at("Dict/Boeing.md"), "utf8"), boeing.replace('Boeing Co"\n', 'Boeing Co"\n  - "Boeing 9000 XL"\n'));
    assert.strictEqual(fs.readFileSync(at("Dict/Airbus.md"), "utf8"), airbus);

    // again: it is there now, so it isn't offered and isn't added twice
    assert.deepStrictEqual(await server.post("/api/term-finder/wordings", { id, names: ["Boeing 9000 XL"] }), { added: [], failed: [] });
    assert.strictEqual((await server.get(`/api/term-finder/note?id=${id}`)).have[0].alias, undefined);

    // a picked term that turned out to have a note; general words and unknown articles are dropped
    const terms = [{ url: url("Airbus"), aliases: ["Airbus 1", "Mercury"] }, { url: url("Seattle"), aliases: ["Seattle 5"] }, { url: "x", aliases: ["y"] }];
    assert.deepStrictEqual(await server.post("/api/term-finder/wordings", { terms }), { added: [{ note: "Airbus", aliases: ["Airbus 1"] }], failed: [] });
    assert.strictEqual(fs.readFileSync(at("Dict/Airbus.md"), "utf8"), airbus.replace("aliases: []", 'aliases:\n  - "Airbus 1"'));
    assert.strictEqual(fs.readFileSync(at("Dict/Seattle.md"), "utf8"), "By hand.");
    assert.strictEqual(fs.readFileSync(at("Unsorted/A.md"), "utf8"), summary);
  } finally {
    await server.stop();
    fs.rmSync(vault.root, { recursive: true });
  }
});

test("server: scans saved by 1.13.0 carry over, also for notes linked since", async () => {
  const names = (...list) => list.map((n) => name(n));
  const same = "Ford and Dodge raced in Reno.";
  const store = {
    version: 1,
    notes: {
      [summaryId(same)]: { names: names("Ford", "Dodge"), read: "2026-12-30T01:00:00.000Z" },
      // linking turned "the Crickets" and "Elkhart, Indiana" into the notes' titles
      "7ea42d58ad287221ad23": { names: names("the Crickets", "Elkhart, Indiana", "Mecum", "Hemi"), read: "2026-12-30T02:00:00.000Z" },
      "11111111111111111111": { names: names("Gone", "Missing", "Lost") },   // its note was deleted
      "22222222222222222222": { names: names("Ford") },                      // too little to go by
      "33333333333333333333": { names: names("Kiev", "Lviv", "Odesa") }      // fits two notes
    },
    queue: [{ key: "en|airbus", title: "Airbus", url: url("Airbus"), type: "term" }],
    skipped: { "en|seattle": 1 }
  };
  const vault = finderVault({
    "Unsorted/Same.md": linked("sssssssssss", same),
    "Unsorted/Mecum.md": linked("mmmmmmmmmmm", "Mecum sold a Hemi. [[The Crickets]] played in [[Elkhart (Elkhart, Indiana)]]."),
    "Unsorted/New.md": linked("nnnnnnnnnnn", "The Crickets, Elkhart, Indiana, Mecum and Hemi, never linked or scanned."),
    "Unsorted/Partly.md": linked("ppppppppppp", "[[Mecum]] and a Hemi."),
    "Videos/One.md": linked("ooooooooooo", "[[Kiev]], Lviv and Odesa."),
    "Videos/Two.md": linked("ttttttttttt", "Kiev, [[Lviv]] and Odesa.")
  }, store);
  const before = fs.readFileSync(vault.file, "utf8");
  let server = await vault.start();
  try {
    const seen = async () => (await server.get("/api/term-finder")).notes.map((n) => [n.title, n.scanned, n.read]);
    const expected = [["Mecum", true, true], ["New", false, false], ["Partly", false, false], ["Same", true, true]];
    assert.deepStrictEqual((await Promise.all([seen(), seen()])), [expected, expected]);
    assert.strictEqual(fs.readFileSync(`${vault.file}.v1`, "utf8"), before);
    const now = vault.read();
    assert.strictEqual(now.version, 2);
    assert.deepStrictEqual(Object.keys(now.notes).sort(), [
      "11111111111111111111", "22222222222222222222", "33333333333333333333", "yt:mmmmmmmmmmm", "yt:sssssssssss"
    ]);
    assert.deepStrictEqual(now.notes["yt:mmmmmmmmmmm"], store.notes["7ea42d58ad287221ad23"]);
    assert.deepStrictEqual([now.queue, now.skipped], [store.queue, store.skipped]);

    await server.stop();
    server = await vault.start();
    assert.deepStrictEqual(await seen(), expected);
  } finally {
    await server.stop();
    fs.rmSync(vault.root, { recursive: true });
  }
});

test("sortNames: a short name that means other things goes in the title", async () => {
  const shorts = async (...names) => (await sorted(names)).candidates.map((c) => [c.title, c.short, c.aliases]);
  assert.deepStrictEqual(await shorts(name("Colonia", "Colonia del Sacramento"), name("Damen", "Damen Group", "business")), [
    ["Colonia del Sacramento", "Colonia", []], ["Damen Group", "Damen", []]
  ]);
  assert.deepStrictEqual(await shorts(name("port of Colonia", "Colonia del Sacramento")), [["Colonia del Sacramento", "Colonia", []]]);
  // the summary has the full name as well, or it is a person
  assert.deepStrictEqual(await shorts(name("Damen Group"), name("Damen", "Damen Group")), [["Damen Group", undefined, []]]);
  assert.deepStrictEqual(await shorts(name("Johnson", "Lyndon B. Johnson")), [["Lyndon B. Johnson", undefined, []]]);
  // the AI named the list of topics: each choice has its own
  const [choice] = (await sorted([name("Colonia")])).candidates;
  assert.deepStrictEqual(choice.options.map((o) => [o.title, o.short]), [["Colonia (film)", ""], ["Colonia del Sacramento", "Colonia"]]);
});

test("sortNames: a note with a short title is known by every name", async () => {
  const made = note("Colonia (Colonia del Sacramento)", { aliases: ["Colonia del Sacramento"], source: "en|colonia del sacramento" });
  const noSource = note("Colonia (Colonia del Sacramento)", { aliases: ["Colonia del Sacramento"] });
  for (const existing of [made, noSource]) {
    for (const item of [name("Colonia", "Colonia del Sacramento"), name("Colonia del Sacramento"), name("port of Colonia", "Colonia del Sacramento")]) {
      const { candidates, have } = await sorted([item], [existing]);
      assert.deepStrictEqual(candidates, [], item.name);
      assert.deepStrictEqual(have, [{ name: item.name, note: existing.title }]); // and nothing to add
    }
  }
  // the AI only said "Colonia": as with an alias, the note counts. "Colonia (film)" says nothing of the kind.
  assert.deepStrictEqual((await sorted([name("Colonia")], [made])).have, [{ name: "Colonia", note: made.title }]);
  assert.strictEqual((await sorted([name("Colonia")], [note("Colonia (film)")])).candidates.length, 1);
  // another article that goes by the short name is still offered
  assert.deepStrictEqual((await sorted([name("Colonia", "Seattle")], [made])).candidates.map((c) => c.title), ["Seattle"]);
  // one that has the plain title keeps it
  const { have } = await sorted([name("Colonia", "Colonia del Sacramento")], [note("Colonia del Sacramento", { source: "en|colonia del sacramento" })]);
  assert.deepStrictEqual(have, [{ name: "Colonia", note: "Colonia del Sacramento" }]);
});

test("sortNames: a note is recognized however it was titled or linked", async () => {
  const stanford = name("Stanford", "Stanford University", "business");
  const nsfnet = name("NSFNET", "National Science Foundation Network");
  for (const [item, existing] of [
    [stanford, note("Stanford", { source: "en|stanford university" })],
    [stanford, note("Stanford")],
    [stanford, note("Stanford (Stanford University)")],
    [stanford, note("Stanford", { source: "en|stanford", sourceTitle: "Stanford" })], // Wikipedia's link leads on
    [nsfnet, note("NSFNET", { source: "en|nsfnet", sourceTitle: "NSFNET" })],
    [nsfnet, note("NSFNET (National Science Foundation Network)")],
    [nsfnet, note("My network", { aliases: ["NSFNET"], source: "en|nsfnet", sourceTitle: "NSFNET" })]
  ]) {
    const { candidates, have } = await sorted([item], [existing]);
    assert.deepStrictEqual([candidates, have], [[], [{ name: item.name, note: existing.title }]], JSON.stringify(existing));
  }
  // a note about another article, or one that doesn't say: still offered, with a word on it
  for (const [item, existing] of [
    [stanford, note("Stanford", { source: "en|seattle", sourceTitle: "Seattle" })],
    [stanford, note("Stanford", { source: "en|mercury", sourceTitle: "Mercury" })],
    [stanford, note("Stanford (university)")]
  ]) assert.deepStrictEqual((await sorted([item], [existing])).candidates.map((c) => [c.title, c.similar]), [["Stanford University", existing.title]]);
  // the parentheses tell the two apart
  const [car] = (await sorted([name("Mercury", "Mercury (automobile)")], [note("Mercury (planet)")])).candidates;
  assert.strictEqual(car.similar, undefined);
  // an alias to add is still offered
  assert.deepStrictEqual((await sorted([name("Cisco Systems", "Cisco")], [note("Cisco", { source: "en|cisco" })])).have.map((h) => h.alias), ["Cisco Systems"]);
});

test("server: a picked term keeps its short name", async () => {
  const vault = finderVault({ "Unsorted/A.md": linked("aaaaaaaaaaa", "Damen Group and Colonia."), "Unsorted/B.md": linked("bbbbbbbbbbb", "Damen.") });
  const server = await vault.start();
  try {
    const review = async (id, names) => {
      await server.post("/api/term-finder/names", { id, names });
      return (await server.get(`/api/term-finder/note?id=${id}`)).candidates;
    };
    const a = await review("yt:aaaaaaaaaaa", [name("Damen Group", "Damen Group", "business"), name("Colonia", "Colonia del Sacramento")]);
    let { queue } = await server.post("/api/term-finder/done", { id: "yt:aaaaaaaaaaa", add: [...a, { ...a[0], url: url("Airbus"), title: "Airbus", short: "Not in it" }] });
    assert.deepStrictEqual(queue.map((q) => [q.title, q.short]), [["Damen Group", undefined], ["Colonia del Sacramento", "Colonia"], ["Airbus", undefined]]);
    // a later video says "Damen"; picking it again without a short name keeps that
    const [b] = await review("yt:bbbbbbbbbbb", [name("Damen", "Damen Group", "business")]);
    ({ queue } = await server.post("/api/term-finder/done", { id: "yt:bbbbbbbbbbb", also: [b] }));
    assert.strictEqual(queue[0].short, "Damen");
    ({ queue } = await server.post("/api/term-finder/done", { id: "yt:aaaaaaaaaaa", add: [a[0]] }));
    assert.strictEqual(queue[0].short, "Damen");
  } finally {
    await server.stop();
    fs.rmSync(vault.root, { recursive: true });
  }
});

test("server: a reset forgets the scans in the folder and nothing else", async () => {
  const text = linked("aaaaaaaaaaa", "Airbus and Zorp.");
  const pick = { key: "en|airbus", title: "Airbus", url: url("Airbus"), type: "business" };
  const store = {
    version: 2,
    notes: {
      "yt:aaaaaaaaaaa": { names: [name("Airbus")], read: "2026-12-30T00:00:00.000Z" },
      "yt:bbbbbbbbbbb": { names: [] },
      "yt:ccccccccccc": { names: [name("Boeing")] } // sorted into another folder
    },
    queue: [pick],
    skipped: { "en|boeing": 1 }
  };
  const vault = finderVault({
    "Unsorted/A.md": text, "Unsorted/B.md": linked("bbbbbbbbbbb", "Nothing."), "Unsorted/D.md": linked("ddddddddddd", "New."),
    "Cars/C.md": linked("ccccccccccc", "Boeing.")
  }, store);
  const server = await vault.start();
  const state = async () => (await server.get("/api/term-finder")).notes.map((n) => [n.title, n.scanned, n.read]);
  try {
    const before = [["A", true, true], ["B", true, false], ["D", false, false]];
    assert.deepStrictEqual(await state(), before);

    // a file that can't be written: nothing is lost, in the file or in the app
    fs.mkdirSync(`${vault.file}.tmp`);
    await assert.rejects(server.post("/api/term-finder/reset", {}), /Can't save/);
    assert.deepStrictEqual(await state(), before);
    assert.deepStrictEqual(vault.read(), store);
    fs.rmdirSync(`${vault.file}.tmp`);

    assert.deepStrictEqual(await server.post("/api/term-finder/reset", {}), { reset: 2 });
    assert.deepStrictEqual(await state(), [["A", false, false], ["B", false, false], ["D", false, false]]);
    assert.deepStrictEqual(vault.read(), { ...store, notes: { "yt:ccccccccccc": store.notes["yt:ccccccccccc"] } });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(`${vault.file}.before-reset`, "utf8")), store);
    assert.strictEqual(fs.readFileSync(path.join(vault.dir, "A.md"), "utf8"), text);

    // a page that still shows the old scan can't bring half of it back
    await assert.rejects(server.post("/api/term-finder/done", { id: "yt:aaaaaaaaaaa", add: [pick] }), /hasn't been scanned/);
    // nothing to reset: the copy stays
    assert.deepStrictEqual(await server.post("/api/term-finder/reset", {}), { reset: 0 });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(`${vault.file}.before-reset`, "utf8")), store);

    await server.post("/api/term-finder/names", { id: "yt:aaaaaaaaaaa", names: [name("Airbus")] });
    assert.deepStrictEqual((await state())[0], ["A", true, false]);
  } finally {
    await server.stop();
    fs.rmSync(vault.root, { recursive: true });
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
