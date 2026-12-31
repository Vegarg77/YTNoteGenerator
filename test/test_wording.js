const test = require("node:test");
const assert = require("node:assert");
const { judgeWordings } = require("../lib/wording");
const { articleKey } = require("../lib/vault-index");
const { wikiArticleUrl } = require("../lib/wiki");

// What English Wikipedia answered for these names on 2026-12-30: the article a name leads
// to, "*" for a list of topics. A name that isn't here has no page.
const LEADS_TO = {
  "BMW 2002 Tii": "BMW 02 Series", "Second Amendment": "Second Amendment to the United States Constitution",
  "Gun Control Act": "Gun Control Act of 1968", "Deviated septum": "Nasal septum deviation",
  "Protein synthesis": "Protein biosynthesis", "Fable 5.1": "Claude Mythos", "Zuckerberg": "Mark Zuckerberg",
  "C3 Corvette": "Chevrolet Corvette (C3)", "Chevy Cheyenne": "Chevrolet Cheyenne",
  "Cadillac 60 Special": "Cadillac Sixty Special", "Mustang": "Mustang", "Corvette": "Corvette",
  "Congress": "Congress", "AI Mode": "AI Mode", "Anti-Gravity": "Anti-gravity", "January 6th": "January 6",
  "Colonia": "*", "Damen": "*", "Port of Los Angeles": "Port of Los Angeles", "Los Angeles": "Los Angeles", "Mecum": "Mecum Auctions",
  "Mach 1": "*", "Hemi": "*", "EVE": "*", "Opus 5": "*", "Johnson": "*", "Hollywood": "*", "Crickets": "*",
  "UK": "United Kingdom", "U.K.": "United Kingdom", "United Kingdom": "United Kingdom", "Trump": "Donald Trump",
  "The Crickets": "The Crickets", "Beatles": "The Beatles", "PBX": "Business telephone system#Private branch exchange"
};
const lookup = async () => (title) => {
  const to = LEADS_TO[title];
  if (!to) return null;
  return to === "*" ? { url: wikiArticleUrl(title), disambiguation: true } : { url: wikiArticleUrl(to.split("#")[0]) + (to.includes("#") ? `#${to.split("#")[1].replace(/ /g, "_")}` : "") };
};
async function aliasOf(name, title, url = wikiArticleUrl(title)) {
  return (await judgeWordings([{ name, title, key: articleKey(url) }], lookup))[0].alias;
}

test("wordings that become aliases", async () => {
  for (const [name, title] of [
    ["Galaxie 500 XL", "Ford Galaxie"], ["BMW 2002 Tii", "BMW 02 Series"], ["Packard 726 Standard 8", "Packard Eight"],
    ["C10 Timberliner", "Chevrolet C/K"], ["Crossfire-injection Corvette", "Chevrolet Corvette (C3)"],
    ["C3 Corvettes", "Chevrolet Corvette (C3)"], ["Thriftmaster", "Chevrolet Stovebolt engine"],
    ["Ford Deluxe Phaeton", "Ford Model 48"], ["Ford T-Bucket Roadster", "Ford Model T"],
    ["Pontiac Roush Signature G6", "Pontiac G6"], ["Maxwell Model 8", "Maxwell Motor Company"],
    ["Mecum Nashville", "Mecum Auctions"], ["Second Amendment", "Second Amendment to the United States Constitution"],
    ["Gun Control Act", "Gun Control Act of 1968"], ["TS Rust", "TypeScript"], ["Opus 5.5", "Claude (AI)"],
    ["Fable 5.1", "Claude Mythos"], ["Zuckerberg", "Mark Zuckerberg"]
  ]) assert.strictEqual(await aliasOf(name, title), name);
  // written the way note titles are; "the" goes unless the bare word is something else
  assert.strictEqual(await aliasOf("deviated septum", "Nasal septum deviation"), "Deviated septum");
  assert.strictEqual(await aliasOf("protein synthesis", "Protein biosynthesis"), "Protein synthesis");
  assert.strictEqual(await aliasOf("the Beatles", "Fab Four", wikiArticleUrl("The Beatles")), "Beatles");
  assert.strictEqual(await aliasOf("the Crickets", "Buddy Holly's band", wikiArticleUrl("The Crickets")), "The Crickets");
  // a file name can't hold the slash, so the title alone wouldn't link it
  assert.strictEqual(await aliasOf("Chevrolet C/K", "Chevrolet C/K"), "Chevrolet C/K");
});

test("wordings that are too general, or name something else", async () => {
  for (const [name, title] of [
    ["Johnson", "Lyndon B. Johnson"], ["Mustang", "Ford Mustang"], ["Corvette", "Chevrolet Corvette"],
    ["Hemi", "Chrysler Hemi engine"], ["HEMI", "Chrysler Hemi engine"], ["Hemis", "Chrysler Hemi engine"],
    ["Mach 1", "Ford Mustang Mach 1"], ["EVE", "EVE Energy"], ["Congress", "United States Congress"],
    ["AI Mode", "Google Search"], ["Anti-Gravity", "Google Antigravity"], ["Opus 5", "Claude (AI)"],
    ["Hollywood", "Hollywood, Los Angeles"], ["January 6th", "January 6 United States Capitol attack"],
    ["Chevy Cheyenne", "Chevrolet C/K"], ["Cadillac 60 Special", "Cadillac Series 60"],
    ["the jet maker", "Airbus"], ["1944", "World War II"], ["", "Airbus"]
  ]) assert.strictEqual(await aliasOf(name, title), "", name);
});

test("a part of the title that means other things too comes back as a short name", async () => {
  const judged = async (name, title) => (await judgeWordings([{ name, title, key: articleKey(wikiArticleUrl(title)) }], lookup))[0];
  for (const [name, title, short] of [
    ["Colonia", "Colonia del Sacramento", "Colonia"], ["Damen", "Damen Group", "Damen"],
    ["port of Colonia", "Colonia del Sacramento", "Colonia"], ["the Port of Colonia", "Colonia del Sacramento", "Colonia"],
    ["Mustang", "Ford Mustang", "Mustang"], ["Hemis", "Chrysler Hemi engine", "Hemi"], ["Congress", "United States Congress", "Congress"],
    ["Opus 5", "Claude (AI)", undefined], ["the jet maker", "Airbus", undefined]
  ]) {
    const result = await judged(name, title);
    assert.deepStrictEqual([result.alias, result.short], ["", short], name);
  }
  // it can only mean this: an alias is enough, and the title stays
  assert.deepStrictEqual(await judged("Mecum", "Mecum Auctions"), { alias: "Mecum" });
  assert.deepStrictEqual(await judged("city of Mecum", "Mecum Auctions"), { alias: "Mecum" });
  // the port is not the city, and a place's kind adds nothing to its own title
  assert.deepStrictEqual((await judged("Port of Los Angeles", "Los Angeles")).alias, "");
  assert.match((await judged("city of Colonia del Sacramento", "Colonia del Sacramento")).reason, /title/);
});

test("no alias that the title links already without its parentheses", async () => {
  const uk = wikiArticleUrl("United Kingdom");
  const about = (name) => aliasOf(name, "UK (United Kingdom)", uk);
  assert.strictEqual(await about("UK"), "");
  assert.strictEqual(await about("the UK"), "");
  assert.strictEqual(await about("United Kingdom"), "United Kingdom"); // the plugin doesn't read this from the title
  assert.strictEqual(await about("U.K."), "U.K.");
  assert.strictEqual(await aliasOf("Trump", "Trump (Donald Trump)", wikiArticleUrl("Donald Trump")), "");
  assert.strictEqual(await aliasOf("the Beatles", "Beatles (band)", wikiArticleUrl("The Beatles")), "");
});

test("no alias that repeats the title; sections and undecided articles", async () => {
  assert.strictEqual(await aliasOf("the Ford Galaxie", "Ford Galaxie"), "");
  assert.strictEqual(await aliasOf("Coca‑cola", "Coca-Cola"), "");
  const section = `${wikiArticleUrl("Business telephone system")}#Private_branch_exchange`;
  assert.strictEqual(await aliasOf("PBX", "Private branch exchange", section), "PBX");
  assert.strictEqual(await aliasOf("PBX", "Business telephone system"), "PBX");
  assert.strictEqual(await aliasOf("PBX", "Key system", `${wikiArticleUrl("Business telephone system")}#Key_system`), "");
  assert.strictEqual(await aliasOf("426 Hemi crate engine", "", ""), "426 Hemi crate engine");
  assert.strictEqual(await aliasOf("Zuckerberg", "", ""), "");
});
