const { describe, it } = require("node:test");
const assert = require("node:assert");

const { extractLeadNames, extractInfoboxNames, isAbbreviation, leadParagraph } = require("../lib/aliases");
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

describe("extractLeadNames for companies", () => {
  it("adds the full legal name and 'or simply' name (Breville Group)", () => {
    const extract = "Breville Group Limited, or simply Breville, is an Australian multinational manufacturer and marketer of home appliances, headquartered in Alexandria.";
    assert.deepStrictEqual(extractLeadNames("Breville Group", extract), {
      noteTitle: "Breville Group",
      aliases: ["Breville Group Limited", "Breville"]
    });
  });

  it("reads '(doing business as X)' after a comma-separated legal form (Meta)", () => {
    const extract = "Meta Platforms, Inc. (doing business as Meta), headquartered in Menlo Park, California, is an American multinational technology company.";
    assert.deepStrictEqual(extractLeadNames("Meta Platforms", extract).aliases, ["Meta Platforms, Inc.", "Meta"]);
  });

  it("reads 'trading as X' and keeps the abbreviation title (KFC)", () => {
    const extract = "KFC Corporation, trading as Kentucky Fried Chicken (KFC), is an American multinational fast food restaurant chain.";
    assert.deepStrictEqual(extractLeadNames("KFC", extract), {
      noteTitle: "KFC",
      aliases: ["KFC Corporation", "Kentucky Fried Chicken"]
    });
  });

  it("adds the full name written before an abbreviation title (IBM)", () => {
    const extract = "International Business Machines Corporation (IBM) is an American multinational technology company. IBM was founded in 1911.";
    assert.deepStrictEqual(extractLeadNames("IBM", extract), {
      noteTitle: "IBM",
      aliases: ["International Business Machines Corporation"]
    });
  });

  it("adds nothing when the opening sentence gives no other name (The Coca-Cola Company)", () => {
    const extract = "The Coca-Cola Company is an American multinational corporation founded in January 1892, headquartered in Atlanta, Georgia.";
    assert.deepStrictEqual(extractLeadNames("The Coca-Cola Company", extract).aliases, []);
  });

  it("puts infobox names first and does not repeat them", () => {
    const extract = "Meta Platforms, Inc. (doing business as Meta) is an American technology company.";
    assert.deepStrictEqual(
      extractLeadNames("Meta Platforms", extract, { extraNames: ["Meta Platforms, Inc.", "Meta"] }).aliases,
      ["Meta Platforms, Inc.", "Meta"]
    );
    assert.deepStrictEqual(
      extractLeadNames("Acme", "", { extraNames: ["Acme Corporation", "Acme"] }).aliases,
      ["Acme Corporation"]
    );
  });

  it("does not take a sentence opener as a full name", () => {
    const extract = "In chemistry, sodium chloride (salt) is an ionic compound.";
    assert.deepStrictEqual(extractLeadNames("Salt", extract).aliases, []);
  });
});

describe("extractInfoboxNames", () => {
  it("reads the name above the logo and the trade name, cleaned of markup", () => {
    const wikitext = [
      "{{Short description|American technology company}}",
      "{{Infobox company",
      "| name = Meta Platforms, Inc.<ref name=\"sec\">{{cite web|url=x|title=10-K}}</ref>",
      "| logo = [[File:Meta logo.svg|frameless]]",
      "| trade_name = [[Meta (brand)|Meta]]",
      "| former_name = {{ubl|TheFacebook, Inc. (2004-2005)|Facebook, Inc. (2005-2021)}}",
      "| traded_as = {{NASDAQ|META}}",
      "}}",
      "'''Meta Platforms, Inc.''' is a company."
    ].join("\n");
    assert.deepStrictEqual(extractInfoboxNames(wikitext), ["Meta Platforms, Inc.", "Meta"]);
  });

  it("skips names in another language or script and keeps the first line", () => {
    const wikitext = "{{Infobox company\n| name = {{lang|ja|ソニーグループ株式会社}}\n| trade_name = Sony<br />ソニー\n}}";
    assert.deepStrictEqual(extractInfoboxNames(wikitext), ["Sony"]);
  });

  it("keeps splitting fields after a stray closing bracket", () => {
    const wikitext = "{{Infobox company\n| logo = Logo.svg]]\n| name = Acme Corporation\n| trade_name = Acme\n}}";
    assert.deepStrictEqual(extractInfoboxNames(wikitext), ["Acme Corporation", "Acme"]);
  });

  it("returns nothing without an infobox", () => {
    assert.deepStrictEqual(extractInfoboxNames("'''Acme''' is a company."), []);
    assert.deepStrictEqual(extractInfoboxNames(""), []);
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
