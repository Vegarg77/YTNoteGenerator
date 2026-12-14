const { describe, it } = require("node:test");
const assert = require("node:assert");

const { extractLeadNames, isAbbreviation, leadParagraph } = require("../lib/aliases");
const { formatAliasLines } = require("../webapp/frontmatter");
const wiki = require("../lib/wiki");

// Opening sentences as they appear in Wikipedia's plain-text extracts (Dec 2026), with a
// body that uses the names about as often as the real articles do.
const ICC_EXTRACT = [
  "The International Criminal Court (ICC) is an intergovernmental organization and international tribunal seated in The Hague, Netherlands.",
  "",
  "== History ==",
  "The ICC was established by the Rome Statute. The ICC began operating in 2002.",
  "Judges of the ICC are elected by the Assembly of States Parties. The ICC has 125 member states."
].join("\n");

const BOS_EXTRACT = [
  "Basic oxygen steelmaking (BOS, BOP, BOF, or OSM), also known as Linz-Donawitz steelmaking or the oxygen converter process, is a method of primary steelmaking in which carbon-rich molten pig iron is made into steel.",
  "",
  "== Process ==",
  "BOS furnaces are charged with scrap. BOS is fast. BOS replaced open hearths. BOS plants are large."
].join("\n");

const CURIE_EXTRACT = [
  "In physics and materials science, the Curie temperature (TC), or Curie point, is the temperature above which certain materials lose their permanent magnetic properties.",
  "",
  "== Overview ==",
  "Above TC the material is paramagnetic. TC depends on the material. Below TC it is ferromagnetic."
].join("\n");

const STAINLESS_EXTRACT = [
  "Stainless steel is an iron-based alloy that contains chromium, making it resistant to rust and corrosion. Alternatively, it is known as inox (an abbreviation of the French term inoxydable, meaning non-oxidizable), corrosion-resistant steel (CRES), Nirosta (an abbreviation of the German term nichtrostender Stahl) or rustless steel. Stainless steel's corrosion resistance comes from a chromium content of at least 10.5%.",
  "",
  "== Properties ==",
  "Stainless steel does not rust easily. CRES is the term used in aerospace."
].join("\n");

describe("extractLeadNames", () => {
  it("titles an abbreviation-led article 'ICC (International Criminal Court)' with the full name as alias", () => {
    assert.deepStrictEqual(extractLeadNames("International Criminal Court", ICC_EXTRACT), {
      noteTitle: "ICC (International Criminal Court)",
      aliases: ["International Criminal Court"]
    });
  });

  it("keeps the title and spelled-out names, and drops a list of abbreviations", () => {
    assert.deepStrictEqual(extractLeadNames("Basic oxygen steelmaking", BOS_EXTRACT), {
      noteTitle: "Basic oxygen steelmaking",
      aliases: ["Linz-Donawitz steelmaking", "Oxygen converter process"]
    });
  });

  it("reads other names from a later 'Alternatively, it is known as' sentence and drops CRES", () => {
    assert.deepStrictEqual(extractLeadNames("Stainless steel", STAINLESS_EXTRACT), {
      noteTitle: "Stainless steel",
      aliases: ["Inox", "Corrosion-resistant steel", "Nirosta", "Rustless steel"]
    });
  });

  it("ignores a later 'known as a …' description and 'named after'", () => {
    const extract = "Paris is the capital of France. It is known as a centre of fashion. It is named after the Parisii.";
    assert.deepStrictEqual(extractLeadNames("Paris", extract), { noteTitle: "Paris", aliases: [] });
  });

  it("keeps a capitalised 'A'/'An' title and handles regex characters in the title", () => {
    assert.deepStrictEqual(extractLeadNames("C++", "C++ is a programming language. It is also known as Cee Plus Plus."), {
      noteTitle: "C++",
      aliases: ["Cee Plus Plus"]
    });
    const extract = "Climate film is a documentary. It is also known as An Inconvenient Sequel.";
    // Kept, not dropped; the leading article is trimmed like "the oxygen converter process".
    assert.deepStrictEqual(extractLeadNames("Climate film", extract).aliases, ["Inconvenient Sequel"]);
  });

  it("only reads later sentences whose subject is the article", () => {
    const extract = "Bessemer process is a steelmaking method. Its main rival is known as the open hearth. It is also called the pneumatic process.";
    assert.deepStrictEqual(extractLeadNames("Bessemer process", extract), {
      noteTitle: "Bessemer process",
      aliases: ["Pneumatic process"]
    });
  });

  it("adds an 'or X' name and ignores a two-letter abbreviation", () => {
    assert.deepStrictEqual(extractLeadNames("Curie temperature", CURIE_EXTRACT), {
      noteTitle: "Curie temperature",
      aliases: ["Curie point"]
    });
  });

  it("keeps the full name as title when the article rarely uses the abbreviation", () => {
    const extract = "The European Space Agency (ESA) is an intergovernmental organisation. The European Space Agency was founded in 1975.";
    assert.deepStrictEqual(extractLeadNames("European Space Agency", extract), {
      noteTitle: "European Space Agency",
      aliases: []
    });
  });

  it("matches a qualified title by its bare name and never re-titles it", () => {
    const extract = "Mercury (Hg), also called quicksilver, is a chemical element. Hg Hg Hg Hg Hg.";
    assert.deepStrictEqual(extractLeadNames("Mercury (element)", extract), {
      noteTitle: "Mercury (element)",
      aliases: ["Quicksilver"]
    });
  });

  it("returns no aliases when the title is not in the opening paragraph", () => {
    assert.deepStrictEqual(extractLeadNames("Sumer", "It was an ancient civilization."), {
      noteTitle: "Sumer",
      aliases: []
    });
    assert.deepStrictEqual(extractLeadNames("Sumer", ""), { noteTitle: "Sumer", aliases: [] });
  });

  it("skips a pronunciation parenthesis before the abbreviation", () => {
    const extract = "The Federal Bureau of Investigation (/ˈbjʊəroʊ/) (FBI) is the domestic intelligence agency. FBI FBI FBI.";
    assert.strictEqual(extractLeadNames("Federal Bureau of Investigation", extract).noteTitle,
      "FBI (Federal Bureau of Investigation)");
  });

  it("ignores names that are too long to be names", () => {
    const extract = "Widget, also known as a thing that is made in very large factories all over the world, is a product.";
    assert.deepStrictEqual(extractLeadNames("Widget", extract).aliases, []);
  });
});

describe("isAbbreviation / leadParagraph", () => {
  it("recognises abbreviations", () => {
    for (const ok of ["ICC", "BOS", "TC", "R&D", "U.S."]) assert.ok(isAbbreviation(ok), ok);
    for (const no of ["Curie", "c", "I", "Linz-Donawitz", ""]) assert.ok(!isAbbreviation(no), no);
  });

  it("returns the first non-heading line", () => {
    assert.strictEqual(leadParagraph("\n== Intro ==\nFirst line.\nSecond."), "First line.");
  });
});

describe("formatAliasLines", () => {
  it("keeps 'aliases: []' when there are no names", () => {
    assert.deepStrictEqual(formatAliasLines([]), ["aliases: []"]);
    assert.deepStrictEqual(formatAliasLines(undefined), ["aliases: []"]);
  });

  it("writes a quoted YAML list, dropping blanks and repeats", () => {
    assert.deepStrictEqual(
      formatAliasLines(["International Criminal Court", " ", "international criminal court", 'Say "hi": #1']),
      ["aliases:", '  - "International Criminal Court"', '  - "Say \\"hi\\": #1"']
    );
  });
});

describe("getWikipediaPage names", () => {
  const REAL_FETCH = global.fetch;
  function stub(page) {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => JSON.stringify({ query: { pages: [page] } })
    });
  }

  it("returns noteTitle and aliases for a whole article", async () => {
    stub({ pageid: 1, ns: 0, title: "International Criminal Court", fullurl: "https://en.wikipedia.org/wiki/International_Criminal_Court", extract: ICC_EXTRACT });
    try {
      const page = await wiki.getWikipediaPage("International Criminal Court");
      assert.strictEqual(page.noteTitle, "ICC (International Criminal Court)");
      assert.deepStrictEqual(page.aliases, ["International Criminal Court"]);
    } finally {
      global.fetch = REAL_FETCH;
    }
  });

  it("gives a section note no article aliases", async () => {
    const extract = `${CURIE_EXTRACT}\n\n== History ==\nPierre Curie studied it.`;
    stub({ pageid: 2, ns: 0, title: "Curie temperature", fullurl: "https://en.wikipedia.org/wiki/Curie_temperature", extract });
    try {
      const page = await wiki.getWikipediaPage("", undefined, "https://en.wikipedia.org/wiki/Curie_temperature#History");
      assert.strictEqual(page.sectionTitle, "History");
      assert.strictEqual(page.noteTitle, "Curie temperature");
      assert.deepStrictEqual(page.aliases, []);
    } finally {
      global.fetch = REAL_FETCH;
    }
  });
});
