const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { isBusinessNote, compare, findArticle, addLink, removeLink } = require("../lib/business-links");

const URL = "https://en.wikipedia.org/wiki/Dodge";
const SUMMARY = "Dodge is an American brand of Stellantis, based in Michigan. The brothers Horace and John Dodge started it in Detroit. " +
  "Chrysler bought it in 1928. Its cars include the Charger, the Challenger and the Durango, and Ram trucks until 2009.";
const DODGE = `Dodge is an American brand of automobiles and a division of Stellantis, based in Auburn Hills, Michigan. It was founded in 1900 by John Dodge and Horace Dodge in Detroit. In 1928 it was sold to Chrysler. Models: Charger, Challenger, Durango. Ram was split off in 2009.`;
const CITY = `Dodge City is a city in Kansas, named after Fort Dodge. Founded in 1872. It is an American frontier town of the Old West, on the Santa Fe Trail.`;
const body = ({ by = "John Dodge and Horace Dodge", on = "1900", at = "Auburn Hills, Michigan", summary = SUMMARY, end = "" } = {}) =>
  `#### 2026-01-01  10:00\n\n## Founded by: ${by}\n\n## Founded on: ${on}\n\n## Headquarters: ${at}\n\n## Summary:\n\n${summary}\n\n## Offerings, Assets, Services\n\n- Cars\n${end}`;

test("isBusinessNote: both layouts of the app, and nothing else", () => {
  assert.ok(isBusinessNote(body()));
  assert.ok(isBusinessNote("# Dodge\n\n## Founded by:\n\nX\n\n## Founded on:\n\n1900\n\n## Headquarters:\n\nDetroit\n"));
  assert.ok(!isBusinessNote("## Summary\n- a\n## References\n"));
});

test("compare: the note's own content decides", () => {
  const fits = (b, text, title = "Dodge") => compare({ title, body: b }, text).fits;
  assert.strictEqual(fits(body(), DODGE), true);
  assert.strictEqual(fits(body(), CITY), false);
  assert.strictEqual(fits(body({ by: "N/A", on: "N/A", at: "N/A" }), DODGE), true);
  assert.strictEqual(fits(body({ by: "N/A", on: "N/A", at: "N/A", summary: "Dodge is a brand of Stellantis in Michigan." }), DODGE), false); // too little to go by
  assert.strictEqual(fits(body({ by: "Jane Roe", on: "1955" }), DODGE), false);
  assert.strictEqual(fits(body({ at: "Turin, Italy" }), DODGE), true); // moved since
  // another layout, and plain text
  const lines = `- **Founders**: John Dodge, Horace Dodge\n- **Founded**: 1900\n**Headquarters:** Auburn Hills, Michigan\n\n${SUMMARY}`;
  assert.match(compare({ title: "Dodge", body: lines }, DODGE).why, /same founder, year, headquarters/);
  assert.strictEqual(fits(lines, DODGE), true);
  assert.strictEqual(fits("Dodge makes cars.", DODGE), false);
});

// A small Wikipedia: text, { to } for a redirect, or [topics].
function fakeApi(articles) {
  const url = (t) => `https://en.wikipedia.org/wiki/${t.replace(/ /g, "_")}`;
  const end = (t) => (articles[t]?.to ? articles[t].to : t);
  return {
    lookupArticles: async (titles) => new Map(titles.map((t) => [t, articles[end(t)]
      ? { title: end(t), url: url(end(t)), ...(Array.isArray(articles[end(t)]) ? { disambiguation: true } : {}) } : null])),
    fetchDisambiguationOptions: async (t) => articles[t].map((target) => ({ target })),
    getWikipediaPage: async (t) => ({ title: t, url: url(t), extract: articles[t] })
  };
}

test("findArticle: only an article that fits, and only one", async () => {
  const find = (title, articles, aliases = [], extra = {}) => findArticle({ title, aliases, body: body(extra) }, fakeApi(articles));
  assert.strictEqual((await find("Dodge (automobile brand)", { Dodge: DODGE, "Dodge City": CITY })).url, URL);
  assert.strictEqual((await find("Dodge (automobile brand)", { Dodge: ["Dodge City", "Dodge (car)"], "Dodge (car)": DODGE, "Dodge City": CITY })).url, `${URL}_(car)`);
  assert.strictEqual((await find("Dodge", { Dodge: CITY, "Dodge Inc.": DODGE })).url, `${URL}_Inc.`);
  assert.strictEqual((await find("My cars", { "Dodge Brothers": { to: "Dodge" }, Dodge: DODGE }, ["Dodge Brothers"])).url, URL);
  assert.strictEqual((await find("Cars", { Dodge: DODGE }, [], { end: `\nSee [Dodge](${URL})\n` })).url, URL);
  for (const [articles, reason] of [
    [{ Dodge: CITY }, /^doesn't fit Dodge \(\d+ of \d+ names/],
    [{}, /no article by its names/],
    [{ Dodge: ["A", "B"], A: DODGE, B: DODGE }, /^several articles fit: A, B$/],
    [{ Dodge: Array.from({ length: 40 }, (_, i) => `T${i}`) }, /can mean 40 things/]
  ]) {
    const { url, reason: said } = await find("Dodge", articles);
    assert.strictEqual(url, undefined);
    assert.match(said, reason);
  }
});

test("addLink: the same place and form as in a new note, nothing else changes", () => {
  const refs = `## References\n- ${URL}`;
  for (const [before, after] of [
    ["Text", `Text\n\n${refs}`],
    ["Text\n", `Text\n\n${refs}\n`],
    ["---\naliases: []\n---\n\nText\n\n#Car #Brand/US", `---\naliases: []\n---\n\nText\n\n${refs}\n\n#Car #Brand/US`],
    ["Text\n#Car\n", `Text\n\n${refs}\n\n#Car\n`],
    ["Text\r\n\r\n#Car\r\n", `Text\r\n\r\n## References\r\n- ${URL}\r\n\r\n#Car\r\n`],
    ["Text\n\n## References\n\n#Car", `Text\n\n${refs}\n\n#Car`],
    ["Text\n\n## References\n- https://en.wikipedia.org/\n\n#Car", `Text\n\n${refs}\n\n#Car`],
    ["\uFEFF---\r\na: 1\r\n---\r\nText", `\uFEFF---\r\na: 1\r\n---\r\nText\r\n\r\n## References\r\n- ${URL}`]
  ]) {
    const change = addLink(before, URL);
    assert.strictEqual(change.text, after);
    assert.strictEqual(removeLink(change.text, change), before);
    assert.strictEqual(removeLink(change.text.replace("Text", "Text, edited since"), change), before.replace("Text", "Text, edited since"));
  }
  assert.throws(() => addLink("Text\n\n## References\n- https://dodge.com\n", URL), /something else/);
  assert.throws(() => addLink("Text\n\n### Sources\n- a book\n", URL), /references of its own/);
});

test("the script: looks, adds, adds nothing twice, and undoes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ytng-links-"));
  try {
    const old = new Date(Date.now() - 60000);
    const files = {
      "Biz/Visa Inc..md": body({ by: "Dee Hock", on: "1958", at: "San Francisco", summary: "" }),
      "Biz/Boeing.md": `${body()}\n## References\n- https://en.wikipedia.org/wiki/Boeing`,
      "Biz/Dodge (automobile brand).md": body({ end: "\n#Car" }),
      "Companies & Co/Dodge.md": `${SUMMARY} It was founded in 1900 by John Dodge. Auburn Hills, Michigan, is its home. Founders: John Dodge`,
      "Elsewhere/Dodge.md": SUMMARY
    };
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, "v", name)), { recursive: true });
      fs.writeFileSync(path.join(root, "v", name), text);
      fs.utimesSync(path.join(root, "v", name), old, old);
    }
    fs.mkdirSync(path.join(root, "v", ".obsidian"));
    fs.mkdirSync(path.join(root, "cfg"));
    // Wikipedia is too busy at first, the way it says so: an answer with an error in it
    fs.writeFileSync(path.join(root, "stub.js"), `
      let n = 0;
      global.fetch = async (u) => {
        n += 1;
        if (n === 2) return new Response(JSON.stringify({ error: { info: "Search is currently too busy. Please try again later." } }));
        const q = new URL(String(u)).searchParams;
        const pages = q.get("titles").split("|").map((title) => title === "Dodge"
          ? { title, pageid: 1, fullurl: ${JSON.stringify(URL)}, extract: ${JSON.stringify(DODGE)} } : { title, missing: true });
        return new Response(JSON.stringify({ query: { pages } }));
      };`);
    const run = (...args) => {
      const r = spawnSync(process.execPath, ["-r", path.join(root, "stub.js"), path.join(__dirname, "..", "scripts", "link-business-notes.js"), ...args], {
        encoding: "utf8",
        env: { PATH: process.env.PATH, YTNG_ENV_FILE: path.join(root, "cfg", ".env"), OBSIDIAN_VAULT_DIR: path.join(root, "v"), LINK_PAUSE_MS: "0", LINK_RETRY_MS: "1,1" }
      });
      return r.stdout + r.stderr;
    };
    const now = () => Object.fromEntries(Object.keys(files).map((name) => [name, fs.readFileSync(path.join(root, "v", name), "utf8")]));

    assert.match(run("--apply"), /There is no plan yet/);
    const looked = run("--folder", "Companies & Co");
    assert.match(looked, /4 business notes, 3 without a Wikipedia link/);
    assert.match(looked, /too busy.*Trying again/);
    assert.match(looked, /Linked already: 1\n {2}Biz\/Boeing\.md/);
    assert.match(looked, /Would get a link: 2\n/);
    assert.match(looked, /left as they are: 1\n {2}Biz\/Visa Inc\.\.md \(made 2026-01-01\): Wikipedia has no article/);
    assert.deepStrictEqual(now(), files);

    assert.match(run("--apply"), /Link added: 2\n/);
    assert.deepStrictEqual(now(), {
      ...files,
      "Biz/Dodge (automobile brand).md": files["Biz/Dodge (automobile brand).md"].replace("#Car", `## References\n- ${URL}\n\n#Car`),
      "Companies & Co/Dodge.md": `${files["Companies & Co/Dodge.md"]}\n\n## References\n- ${URL}`
    });
    const aged = () => { for (const name of Object.keys(files)) fs.utimesSync(path.join(root, "v", name), old, old); };
    aged(); // a note that changed in the last seconds is waited for
    assert.match(run("--apply"), /Link added: 0\n[\s\S]*Had a link already: 2\n/);
    assert.match(run("--undo"), /Link taken out: 2\n/);
    assert.deepStrictEqual(now(), files);
    assert.match(run("--undo"), /nothing to undo/);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
