#!/usr/bin/env node
// Shows how a Wikipedia article's aliases are read, against the live article.
//
//   node scripts/check-aliases.js Netherlands [more titles…]
//   docker exec <container> node scripts/check-aliases.js Netherlands
//
// For each title it prints the infobox kind and names and the footnote names that
// lib/aliases.js reads, the raw name lines of the infobox, and the aliases a note would get. Useful when a note misses
// a name: the raw lines show how the real page writes it.
const { fetchJson } = require("../lib/http");
const { leadFootnoteNames, readInfoboxAliases } = require("../lib/aliases");
const { getWikipediaPage } = require("../lib/wiki");

const API = "https://en.wikipedia.org/w/api.php";
const NAME_FIELD_RE = /^\s*\|?\s*(?:<!--[\s\S]*?-->\s*)?(?:conventional_long_name|common_name|native_name\w*|native_lang\d+_name\d+|birth_name|full_name|name|trade_name)\s*=/i;

async function check(title) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    redirects: "1",
    prop: "revisions",
    rvprop: "content",
    rvslots: "main",
    rvsection: "0",
    titles: title
  });
  const data = await fetchJson(`${API}?${params}`, { label: "Wikipedia API", retryOn429: true });
  const page = data?.query?.pages?.[0];
  const wikitext = page?.revisions?.[0]?.slots?.main?.content || "";
  console.log(`== ${page?.title || title}`);
  console.log(`lead wikitext: ${wikitext.length} characters`);
  const infobox = readInfoboxAliases(wikitext);
  console.log(`infobox kind: ${infobox.kind || "(none)"}`);
  console.log(`infobox names: ${JSON.stringify(infobox.names)}`);
  console.log(`footnote names: ${JSON.stringify(leadFootnoteNames(wikitext))}`);
  const lines = wikitext.split("\n").filter((line) => NAME_FIELD_RE.test(line));
  console.log("raw name lines:");
  for (const line of lines) console.log(`  ${line.length > 400 ? `${line.slice(0, 400)}…` : line}`);
  const note = await getWikipediaPage(title);
  console.log(`note title: ${note.noteTitle}`);
  console.log(`aliases: ${JSON.stringify(note.aliases)}`);
  console.log(`opening: ${String(note.extract || "").split("\n")[0].slice(0, 300)}`);
}

(async () => {
  const titles = process.argv.slice(2);
  if (!titles.length) {
    console.error("usage: node scripts/check-aliases.js <Wikipedia title> [more titles…]");
    process.exit(2);
  }
  for (const title of titles) {
    try {
      await check(title);
    } catch (err) {
      console.error(`${title}: ${err.message}`);
      process.exitCode = 1;
    }
  }
})();
