const { describe, it } = require("node:test");
const assert = require("node:assert");

const { extractLeadNames, extractInfoboxNames, readInfoboxAliases, nativeNames, isAbbreviation, leadParagraph, leadBoldNames, leadFootnoteNames } = require("../lib/aliases");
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

// The ALS opening sentence, rebuilt from its shape (Wikipedia could not be fetched when this
// was written): names after an abbreviation in parentheses and a dashed aside.
const ALS_BODY = [
  "",
  "== Signs and symptoms ==",
  "ALS affects motor neurons. ALS usually starts in the limbs. People with ALS lose strength."
].join("\n");
const ALS_EXTRACT =
  "Amyotrophic lateral sclerosis (ALS), also known as motor neuron disease (MND) or\u2014in the United States\u2014Lou Gehrig's disease (LGD), is a rare, terminal neurodegenerative disorder." +
  ALS_BODY;
const ALS_CHARCOT_EXTRACT =
  "Amyotrophic lateral sclerosis (ALS), also known as motor neuron disease (MND), Charcot's disease or\u2014in the United States\u2014Lou Gehrig's disease (LGD), is a rare, terminal neurodegenerative disorder." +
  ALS_BODY;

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

  it("reads names past an abbreviation in parentheses and a dashed aside (ALS)", () => {
    assert.deepStrictEqual(extractLeadNames("Amyotrophic lateral sclerosis", ALS_EXTRACT), {
      noteTitle: "ALS (Amyotrophic lateral sclerosis)",
      aliases: ["Amyotrophic lateral sclerosis", "Motor neuron disease", "Lou Gehrig's disease"]
    });
    assert.deepStrictEqual(extractLeadNames("Amyotrophic lateral sclerosis", ALS_CHARCOT_EXTRACT), {
      noteTitle: "ALS (Amyotrophic lateral sclerosis)",
      aliases: ["Amyotrophic lateral sclerosis", "Motor neuron disease", "Charcot's disease", "Lou Gehrig's disease"]
    });
  });

  it("handles a spaced en-dash aside and a comma aside, but keeps an en dash inside a name", () => {
    const enDash = "Widget disease, also known as foo syndrome or \u2013 in Britain \u2013 bar syndrome, is a condition.";
    assert.deepStrictEqual(extractLeadNames("Widget disease", enDash).aliases, ["Foo syndrome", "Bar syndrome"]);
    const commas = "Widget disease, also known as foo syndrome (FS), or, in the United States, bar syndrome, is a condition.";
    assert.deepStrictEqual(extractLeadNames("Widget disease", commas).aliases, ["Foo syndrome", "Bar syndrome"]);
    const compound = "Widget process, also known as Linz\u2013Donawitz steelmaking or the oxygen process, is a method.";
    assert.deepStrictEqual(extractLeadNames("Widget process", compound).aliases, ["Linz\u2013Donawitz steelmaking", "Oxygen process"]);
  });

  it("stops at a dash or parenthesis the list of names does not come back from", () => {
    const dash = "Widget, also known as Gadget\u2014a thing sold everywhere\u2014is a product.";
    assert.deepStrictEqual(extractLeadNames("Widget", dash).aliases, ["Gadget"]);
    const open = "Widget, also known as Gadget\u2014the best seller of all time.";
    assert.deepStrictEqual(extractLeadNames("Widget", open).aliases, ["Gadget"]);
    const paren = "Widget, also known as Gadget (see below) is a product.";
    assert.deepStrictEqual(extractLeadNames("Widget", paren).aliases, ["Gadget"]);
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

// Lead wikitext shaped like the real articles' (Dec 2026): infobox fields as written there,
// footnotes included.
const VANCE_WIKITEXT = [
  "{{Short description|Vice President of the United States since 2025}}",
  "{{Infobox officeholder",
  "| name = JD Vance",
  "| image = JD Vance official portrait.jpg",
  "| office = [[Vice President of the United States]]",
  "| birth_name = James Donald Bowman",
  "| birth_date = {{birth date and age|1984|8|2}}",
  "| birth_place = [[Middletown, Ohio]], U.S.",
  "}}",
  "'''James David Vance'''{{efn|Born James Donald Bowman}} (born '''James Donald Bowman'''; August 2, 1984) is …"
].join("\n");
const VANCE_EXTRACT = "James David Vance (born James Donald Bowman; August 2, 1984) is an American politician, author, venture capitalist, and Marine Corps veteran serving as the 50th vice president of the United States.\n\n== Early life ==\nVance was born in Middletown, Ohio.";

const CHILE_WIKITEXT = "{{Infobox country\n| conventional_long_name = Republic of Chile\n| common_name = Chile\n| native_name = {{native name|es|República de Chile}}\n| image_flag = Flag of Chile.svg\n| capital = [[Santiago]]\n}}";
const CHILE_EXTRACT = "Chile, officially the Republic of Chile, is a country in the Southern Cone of southwestern South America.";

const NETHERLANDS_WIKITEXT = "{{Infobox country\n| conventional_long_name = Netherlands\n| common_name = Netherlands\n| native_name = {{native name|nl|Nederland}}{{efn|In [[West Frisian language|West Frisian]]: ''Nederlân''}}\n| image_flag = Flag of the Netherlands.svg\n}}";
const NETHERLANDS_EXTRACT = "The Netherlands, also informally known as Holland, is a country in Northwestern Europe, with overseas territories in the Caribbean. It is the largest of the four constituent countries of the Kingdom of the Netherlands.";

function namesFor(title, extract, wikitext) {
  const infobox = readInfoboxAliases(wikitext);
  return extractLeadNames(title, extract, { kind: infobox.kind, infoboxNames: infobox.names });
}

describe("extractLeadNames for people", () => {
  it("keeps the page title and adds the full and birth names (JD Vance)", () => {
    assert.deepStrictEqual(namesFor("JD Vance", VANCE_EXTRACT, VANCE_WIKITEXT), {
      noteTitle: "JD Vance",
      aliases: ["James David Vance", "James Donald Bowman"]
    });
  });

  it("skips a pronunciation and a birth date, and does not repeat the infobox birth name", () => {
    const extract = "Barack Hussein Obama II (bə-RAHK hoo-SAYN oh-BAH-mə; born August 4, 1961) is an American politician.";
    const wikitext = "{{Infobox officeholder\n| name = Barack Obama\n| birth_name = Barack Hussein Obama II\n| birth_date = {{birth date and age|1961|8|4}}\n}}";
    assert.deepStrictEqual(namesFor("Barack Obama", extract, wikitext).aliases, ["Barack Hussein Obama II"]);
  });

  it("reads a stage name's full name and a 'born' name with a suffix", () => {
    const gaga = "Stefani Joanne Angelina Germanotta (born March 28, 1986), known professionally as Lady Gaga, is an American singer.";
    assert.deepStrictEqual(
      namesFor("Lady Gaga", gaga, "{{Infobox musical artist\n| name = Lady Gaga\n| birth_date = {{birth date and age|1986|3|28}}\n}}").aliases,
      ["Stefani Joanne Angelina Germanotta"]
    );
    const king = "Martin Luther King Jr. (born Michael King Jr.; January 15, 1929 – April 4, 1968) was an American Baptist minister.";
    assert.deepStrictEqual(
      namesFor("Martin Luther King Jr.", king, "{{Infobox person\n| name = Martin Luther King Jr.\n| birth_date = {{birth date|1929|1|15}}\n}}").aliases,
      ["Michael King Jr."]
    );
  });

  it("does not take a bare 'née' surname as a birth name", () => {
    const extract = "Hillary Diane Rodham Clinton (née Rodham; born October 26, 1947) is an American politician.";
    const wikitext = "{{Infobox officeholder\n| name = Hillary Clinton\n| birth_date = {{birth date and age|1947|10|26}}\n}}";
    assert.deepStrictEqual(namesFor("Hillary Clinton", extract, wikitext).aliases, ["Hillary Diane Rodham Clinton"]);
  });

  it("adds nothing when the article opens with the title itself", () => {
    const extract = "Ludwig van Beethoven (baptised 17 December 1770 – 26 March 1827) was a German composer.";
    const wikitext = "{{Infobox person\n| name = Ludwig van Beethoven\n| birth_date = baptised 17 December 1770\n}}";
    assert.deepStrictEqual(namesFor("Ludwig van Beethoven", extract, wikitext), { noteTitle: "Ludwig van Beethoven", aliases: [] });
  });

  it("keeps the infobox birth name when the opening sentence fills the alias cap", () => {
    const extract = "Jane Ann Doe (born March 1, 1970), also known as Janie, Jay, Jade, Jenny, Jo or Jojo, is a writer.";
    const wikitext = "{{Infobox person\n| name = Jane Doe\n| birth_name = Jane Ann Smith\n| birth_date = {{birth date|1970|3|1}}\n}}";
    const aliases = namesFor("Jane Doe", extract, wikitext).aliases;
    assert.strictEqual(aliases.length, 7);
    assert.strictEqual(aliases[0], "Jane Ann Doe");
    assert.strictEqual(aliases[aliases.length - 1], "Jane Ann Smith");
  });

  it("drops when a name was used, and a name that is only the title (Mother Jones)", () => {
    // Rebuilt from the article's shape; Wikipedia could not be fetched when this was written.
    const extract = "Mary G. Harris Jones (1837 – November 30, 1930), known as Mother Jones from 1897 onwards, was an Irish-born American schoolteacher and dressmaker who became a prominent union organizer.";
    const wikitext = "{{Infobox person\n| name = Mary G. Harris Jones\n| birth_name = Mary G. Harris\n| birth_date = 1837\n| death_date = {{death date|1930|11|30}}\n}}";
    assert.deepStrictEqual(namesFor("Mother Jones", extract, wikitext), {
      noteTitle: "Mother Jones",
      aliases: ["Mary G. Harris Jones", "Mary G. Harris"]
    });
  });

  it("does not read people's names from an article without a person infobox", () => {
    assert.deepStrictEqual(extractLeadNames("JD Vance", VANCE_EXTRACT), { noteTitle: "JD Vance", aliases: [] });
  });
});

describe("extractLeadNames for countries", () => {
  it("adds the official English name and the native name (Chile)", () => {
    assert.deepStrictEqual(namesFor("Chile", CHILE_EXTRACT, CHILE_WIKITEXT), {
      noteTitle: "Chile",
      aliases: ["Republic of Chile", "República de Chile"]
    });
  });

  it("adds the native name and the informal name, not a footnote or the title (Netherlands)", () => {
    assert.deepStrictEqual(namesFor("Netherlands", NETHERLANDS_EXTRACT, NETHERLANDS_WIKITEXT), {
      noteTitle: "Netherlands",
      aliases: ["Nederland", "Holland"]
    });
  });

  it("reads a name after two words before 'known as' (also informally known as Holland)", () => {
    assert.deepStrictEqual(extractLeadNames("Netherlands", NETHERLANDS_EXTRACT).aliases, ["Holland"]);
    assert.deepStrictEqual(
      extractLeadNames("Widget", "Widget, more commonly called Gizmo, is a device.").aliases,
      ["Gizmo"]
    );
    assert.deepStrictEqual(extractLeadNames("Netherlands", "The Netherlands, informally Holland, is a country.").aliases, ["Holland"]);
    // Not a name: lowercase after "informally", and a former name.
    assert.deepStrictEqual(extractLeadNames("Widget", "The Widget, informally a part of the gadget family, is a thing.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Widget", "Widget, also formerly known as Gizmo, is a device.").aliases, []);
  });

  it("finds the native name past comments, footnotes and stray braces in the infobox", () => {
    const wikitext = [
      "{{Short description|Country in Northwestern Europe}}",
      "<!-- See [[Names of the Netherlands]]; do not add {{lang}} here -->",
      "{{Infobox country",
      "| conventional_long_name = Netherlands<ref>{{cite web|title=Names|url=https://example.org/a|b}}</ref>",
      "| common_name = the Netherlands",
      "|<!-- Dutch only; regional languages are in the footnote -->native_name = {{native name|nl|Nederland|icon=no}}<!-- {{efn| -->{{efn|West Frisian: {{lang|fy|Nederlân}}}}",
      "| image_flag = Flag of the Netherlands.svg <nowiki>}}</nowiki>",
      "| capital = [[Amsterdam]]",
      "}}"
    ].join("\n");
    assert.deepStrictEqual(readInfoboxAliases(wikitext), { kind: "country", names: ["Netherlands", "Nederland"] });
    assert.deepStrictEqual(namesFor("Netherlands", NETHERLANDS_EXTRACT, wikitext).aliases, ["Nederland", "Holland"]);
  });

  it("reads the real Netherlands infobox, which spells the template {{nativename}}", () => {
    // The live article's lines, as scripts/check-aliases.js printed them on dockervm.
    const wikitext = [
      "{{Infobox country",
      "| name = Netherlands<!--Do not change to Kingdom of the Netherlands; it has its own article.-->",
      "| native_name = {{nativename|nl|Nederland}}",
      "| image_flag = Flag of the Netherlands.svg",
      "| capital = [[Amsterdam]]",
      "}}"
    ].join("\n");
    assert.deepStrictEqual(readInfoboxAliases(wikitext), { kind: "country", names: ["Nederland"] });
    assert.deepStrictEqual(namesFor("Netherlands", NETHERLANDS_EXTRACT, wikitext).aliases, ["Nederland", "Holland"]);
  });

  it("matches template and infobox names however they are spaced or capitalised", () => {
    for (const spelling of ["native name", "Native name", "Native_name", "nativename", "Nativename", "Native  name"]) {
      assert.deepStrictEqual(nativeNames(`{{${spelling}|nl|Nederland}}`), ["Nederland"], spelling);
    }
    assert.deepStrictEqual(nativeNames("{{Lang|fr|République française}}"), ["République française"]);
    assert.deepStrictEqual(nativeNames("{{Unbulleted_list|{{Lang|nl|Koninkrijk België}}|{{lang|fr|Royaume de Belgique}}}}"), ["Koninkrijk België", "Royaume de Belgique"]);
    assert.deepStrictEqual(
      nativeNames("{{Nativename list |tag1=de |name1=Schweiz |tag2=fr |name2=Suisse}}"),
      ["Schweiz", "Suisse"]
    );
    assert.deepStrictEqual(
      readInfoboxAliases("{{Infobox_country\n| conventional_long_name = Republic of Chile\n| native_name = {{nativename|es|República de Chile}}\n}}"),
      { kind: "country", names: ["Republic of Chile", "República de Chile"] }
    );
  });

  it("treats an infobox with a capital and a native name as a country", () => {
    const wikitext = "{{Infobox Netherlands country\n| native_name = {{native name|nl|Nederland}}\n| capital = [[Amsterdam]]\n}}";
    assert.deepStrictEqual(readInfoboxAliases(wikitext), { kind: "country", names: ["Nederland"] });
    // A city has a native name but no capital, and is not a country; its native name is
    // still kept.
    const city = "{{Infobox settlement\n| name = Munich\n| native_name = {{lang|de|München}}\n}}";
    assert.deepStrictEqual(readInfoboxAliases(city), { kind: "", names: ["München"] });
  });

  it("reads 'officially the X' when the infobox has no long name", () => {
    const wikitext = "{{Infobox country\n| common_name = Chile\n| native_name = {{native name|es|República de Chile}}\n}}";
    assert.deepStrictEqual(namesFor("Chile", CHILE_EXTRACT, wikitext).aliases, ["República de Chile", "Republic of Chile"]);
  });

  it("adds one alias per language and keeps long official names", () => {
    const switzerland = "{{Infobox country\n| conventional_long_name = Swiss Confederation\n| common_name = Switzerland\n| native_name = {{native name list |tag1=de |name1=Schweizerische Eidgenossenschaft |tag2=fr |name2=Confédération suisse |tag3=it |name3=Confederazione Svizzera |tag4=rm |name4=Confederaziun svizra}}\n}}";
    assert.deepStrictEqual(
      namesFor("Switzerland", "Switzerland, officially the Swiss Confederation, is a landlocked country.", switzerland).aliases,
      ["Swiss Confederation", "Schweizerische Eidgenossenschaft", "Confédération suisse", "Confederazione Svizzera", "Confederaziun svizra"]
    );
    const uk = "{{Infobox country\n| conventional_long_name = United Kingdom of Great Britain and Northern Ireland\n| common_name = United Kingdom\n}}";
    assert.deepStrictEqual(
      namesFor("United Kingdom", "The United Kingdom is a country in Northwestern Europe.", uk).aliases,
      ["United Kingdom of Great Britain and Northern Ireland"]
    );
  });

  it("keeps a native name in its own script and the page title as note title", () => {
    const japan = "{{Infobox country\n| conventional_long_name = Japan\n| common_name = Japan\n| native_name = {{nobold|{{lang|ja|日本国}}}}\n}}";
    assert.deepStrictEqual(namesFor("Japan", "Japan is an island country in East Asia.", japan), { noteTitle: "Japan", aliases: ["日本国"] });
  });
});

// Moses's infobox as written from memory of the article (Wikipedia could not be fetched
// from the sandbox this was written in): a religious biography with a birth place, so it
// reads as a person, and his Hebrew name in native_name.
const MOSES_WIKITEXT = [
  "{{Short description|Hebrew prophet and lawgiver}}",
  "{{Infobox religious biography",
  "| name = Moses",
  "| native_name = {{nobold|{{lang|he|מֹשֶׁה}}}}",
  "| native_name_lang = he",
  "| image = Moses-Michelangelo.jpg",
  "| birth_place = [[Goshen (Bible)|Goshen]], [[Lower Egypt]]<ref>{{cite book|title=Exodus}}</ref>",
  "| death_place = [[Mount Nebo]], [[Moab]]",
  "| religion = [[Yahwism]]",
  "}}",
  "'''Moses''' is considered the most important [[prophet]] in [[Judaism]]."
].join("\n");
const MOSES_EXTRACT = "Moses is considered the most important prophet in Judaism and one of the most important prophets in Christianity, Islam, the Druze faith, the Baháʼí Faith, and other Abrahamic religions.";

describe("native names in any infobox", () => {
  it("adds a person's native name in its own script (Moses)", () => {
    const infobox = readInfoboxAliases(MOSES_WIKITEXT);
    assert.deepStrictEqual(infobox, { kind: "person", names: ["מֹשֶׁה"] });
    assert.deepStrictEqual(
      extractLeadNames("Moses", MOSES_EXTRACT, { kind: infobox.kind, infoboxNames: infobox.names }),
      { noteTitle: "Moses", aliases: ["מֹשֶׁה"] }
    );
  });

  it("reads the native name however the template writes it, with its transliteration", () => {
    const moses = (value) => readInfoboxAliases(`{{Infobox religious biography\n| name = Moses\n| native_name = ${value}\n| birth_place = Goshen\n}}`).names;
    assert.deepStrictEqual(moses("{{langx|he|מֹשֶׁה|Mōše}}"), ["מֹשֶׁה", "Mōše"]);
    assert.deepStrictEqual(moses("{{lang|he|מֹשֶׁה}} {{transliteration|he|Mōše}}"), ["מֹשֶׁה", "Mōše"]);
    assert.deepStrictEqual(moses("{{script/Hebrew|מֹשֶׁה}}"), ["מֹשֶׁה"]);
    assert.deepStrictEqual(moses("{{Hebrew|מֹשֶׁה}}"), ["מֹשֶׁה"]);
    assert.deepStrictEqual(moses("{{rtl-lang|he|מֹשֶׁה}}"), ["מֹשֶׁה"]);
    assert.deepStrictEqual(moses("{{native name|he|מֹשֶׁה}}"), ["מֹשֶׁה"]);
    // A plain-text value: the "Hebrew:" label and a pronunciation are not part of the name.
    assert.deepStrictEqual(moses("Hebrew: מֹשֶׁה {{IPA|he|moˈʃe}}"), ["מֹשֶׁה"]);
    assert.deepStrictEqual(moses("{{lang|he|מֹשֶׁה}}<br />{{lang|ar|مُوسَىٰ}}"), ["מֹשֶׁה", "مُوسَىٰ"]);
    // native_name_lang only names the language.
    assert.deepStrictEqual(moses("{{lang|he|מֹשֶׁה}}\n| native_name_lang = he"), ["מֹשֶׁה"]);
  });

  it("drops a native name that only differs from a kept name by accents or vowel points", () => {
    const names = ["מֹשֶׁה", "משה", "Mōshe", "Moshe"];
    assert.deepStrictEqual(
      extractLeadNames("Moses", MOSES_EXTRACT, { kind: "person", infoboxNames: names }).aliases,
      ["מֹשֶׁה", "Mōshe"]
    );
    // The page title itself is not repeated without its accents either.
    assert.deepStrictEqual(
      extractLeadNames("Zürich", "Zürich is the largest city in Switzerland.", { infoboxNames: ["Zurich", "Züri"] }).aliases,
      ["Züri"]
    );
  });

  it("adds the native name of a city's or a company's infobox", () => {
    const city = readInfoboxAliases("{{Infobox settlement\n| name = Munich\n| native_name = {{lang|de|München}}\n| native_name_lang = de\n}}");
    assert.deepStrictEqual(
      extractLeadNames("Munich", "Munich is the capital of Bavaria.", { kind: city.kind, infoboxNames: city.names }),
      { noteTitle: "Munich", aliases: ["München"] }
    );
    const company = readInfoboxAliases(
      "{{Infobox company\n| name = Toyota Motor Corporation\n| native_name = {{lang|ja|トヨタ自動車株式会社}}\n}}",
      { business: true }
    );
    assert.deepStrictEqual(company, { kind: "business", names: ["Toyota Motor Corporation"], nativeNames: ["トヨタ自動車株式会社"] });
  });

  it("reads a royal's numbered native-language names", () => {
    const wikitext = "{{Infobox royalty\n| name = Wilhelmina\n| birth_date = 1880\n| native_lang1 = Dutch\n| native_lang1_name1 = Wilhelmina Helena Pauline Maria\n}}";
    assert.deepStrictEqual(readInfoboxAliases(wikitext), { kind: "person", names: ["Wilhelmina Helena Pauline Maria"] });
  });
});

describe("cuneiform names", () => {
  // Ziusudra's opening sentence and infobox as written from memory of the article
  // (Wikipedia could not be fetched from the sandbox this was written in).
  const ZIUSUDRA = 'Ziusudra (Sumerian: 𒍣𒌓𒊒𒁺 ZI.UD.SUD.RA2 "life of long days") of Shuruppak (c. 2900 BC) is listed in the WB-62 Sumerian King List recension as the last king of Sumer prior to the Great Flood.';

  it("adds the cuneiform name in the opening parenthesis, not its sign reading (Ziusudra)", () => {
    assert.deepStrictEqual(extractLeadNames("Ziusudra", ZIUSUDRA), { noteTitle: "Ziusudra", aliases: ["𒍣𒌓𒊒𒁺"] });
  });

  it("reads {{cuneiform}} in an infobox native name, nested or with a language code", () => {
    for (const value of [
      "{{cuneiform|𒍣𒌓𒊒𒁺}}",
      "{{cuneiform|sux|𒍣𒌓𒊒𒁺}}",
      "{{cuneiform|1=𒍣𒌓𒊒𒁺}}",
      "{{lang|sux|{{cuneiform|𒍣𒌓𒊒𒁺}}}}",
      "{{native name|sux|{{cuneiform|𒍣𒌓𒊒𒁺}}}}",
      "{{script|Xsux|𒍣𒌓𒊒𒁺}}",
      "{{cuneiform|𒍣𒌓𒊒𒁺}} ''ZI.UD.SUD.RA<sub>2</sub>''"
    ]) {
      assert.deepStrictEqual(nativeNames(value), ["𒍣𒌓𒊒𒁺"], value);
    }
    const wikitext = "{{Infobox royalty\n| name = Ziusudra\n| native_name = {{cuneiform|𒍣𒌓𒊒𒁺}}\n| succession = King of Shuruppak\n}}\n'''Ziusudra''' …";
    const infobox = readInfoboxAliases(wikitext);
    assert.deepStrictEqual(infobox.names, ["𒍣𒌓𒊒𒁺"]);
    // The same name in the opening sentence and the infobox is one alias.
    assert.deepStrictEqual(
      extractLeadNames("Ziusudra", ZIUSUDRA, { kind: infobox.kind, infoboxNames: infobox.names }).aliases,
      ["𒍣𒌓𒊒𒁺"]
    );
  });

  it("reads other scripts after a language label, and no romanisation or meaning", () => {
    assert.deepStrictEqual(extractLeadNames("Moses", "Moses (Hebrew: מֹשֶׁה, romanized: Mōše) is a prophet.").aliases, ["מֹשֶׁה"]);
    assert.deepStrictEqual(
      extractLeadNames("Larsa", "Larsa (Sumerian: 𒌓𒀕𒆠 UD.UNUGKI, read Larsamki), also referred to as Larancha/Laranchia by Berossos, was a city.").aliases,
      ["Larancha", "Laranchia", "𒌓𒀕𒆠"]
    );
    // A Latin-script name, a pronunciation and a label that is no language's add nothing.
    assert.deepStrictEqual(extractLeadNames("Utnapishtim", "Utnapishtim (Akkadian: Ut-napišti) is a figure.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Thebes", "Thebes (/θiːbz/; lit.: θ) is a city.").aliases, []);
  });

  it("keeps native names clean, uncapped and read beside a birth name", () => {
    // The direction mark after a right-to-left name is dropped, so it matches the infobox's.
    assert.deepStrictEqual(
      extractLeadNames("Moses", "Moses (Hebrew: מֹשֶׁה\u200E, romanized: Mōše) is a prophet.", { infoboxNames: ["מֹשֶׁה"] }).aliases,
      ["מֹשֶׁה"]
    );
    // Not cut with the English names when there are many of those.
    assert.deepStrictEqual(
      extractLeadNames("Foo", "Foo (Greek: Φου), also known as Alpha, Beta, Gamma, Delta, Epsilon, Zeta or Eta, is a city.", { infoboxNames: ["Φου"] }).aliases,
      ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Φου"]
    );
    assert.deepStrictEqual(
      extractLeadNames("Mao Zedong", "Mao Zedong (born Mao Runzhi; Chinese: 毛泽东; 26 December 1893 – 9 September 1976) was a leader.", { kind: "person" }).aliases,
      ["Mao Runzhi", "毛泽东"]
    );
    // Georgian is not put in capitals; a lowercase word may come before the language.
    assert.deepStrictEqual(extractLeadNames("Stalin", "Stalin (Georgian: იოსებ ჯუღაშვილი) was a leader.").aliases, ["იოსებ ჯუღაშვილი"]);
    assert.deepStrictEqual(
      extractLeadNames("Gilgamesh", "Gilgamesh (Akkadian: 𒀭𒄑𒂆𒈦; originally Sumerian: 𒀭𒄑𒉋𒂵𒎌) was a hero.").aliases,
      ["𒀭𒄑𒂆𒈦", "𒀭𒄑𒉋𒂵𒎌"]
    );
  });

  it("skips an etymology, and reads a script label, a middle dot and a cuneiform template's text", () => {
    assert.deepStrictEqual(extractLeadNames("Alcohol", 'Alcohol (from Arabic: الكحل al-kuḥl, "kohl") is a compound.').aliases, []);
    assert.deepStrictEqual(extractLeadNames("Democracy", "Democracy (from Ancient Greek: δημοκρατία) is a system.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Belgrade", "Belgrade (Serbian Cyrillic: Београд) is the capital.").aliases, ["Београд"]);
    assert.deepStrictEqual(
      extractLeadNames("Ilham Tohti", "Ilham Tohti (Uyghur: ئىلھام تختى; Chinese: 伊力哈木·土赫提) is an economist.").aliases,
      ["ئىلھام تختى", "伊力哈木·土赫提"]
    );
    assert.deepStrictEqual(nativeNames("{{cuneiform|1=𒍣𒌓𒊒𒁺|𒀭}}"), ["𒍣𒌓𒊒𒁺"]);
  });
});

describe("names joined by a slash", () => {
  // Larsa's opening sentence as written from memory of the article (Wikipedia could not
  // be fetched from the sandbox this was written in), with and without the attribution.
  const LARSA = "Larsa (Sumerian: UD.UNUGKI, read Larsamki), also referred to as Larancha/Laranchia by Berossos and connected with the biblical Ellasar, was an important city-state of ancient Sumer, the center of the cult of the sun god Utu.";
  const LARSA_SHORT = "Larsa (Sumerian: UD.UNUGKI), also referred to as Larancha / Laranchia, was an important city-state of ancient Sumer.";

  it("makes each slashed name its own alias, without who used it (Larsa)", () => {
    assert.deepStrictEqual(extractLeadNames("Larsa", LARSA), { noteTitle: "Larsa", aliases: ["Larancha", "Laranchia"] });
    assert.deepStrictEqual(extractLeadNames("Larsa", LARSA_SHORT), { noteTitle: "Larsa", aliases: ["Larancha", "Laranchia"] });
  });

  it("keeps dates, fractions, addresses and short or all-capital pairs whole", () => {
    const names = (run) => extractLeadNames("Thing", `Thing, also known as ${run}, is a thing.`).aliases;
    assert.deepStrictEqual(names("Season 2001/02"), ["Season 2001/02"]);
    assert.deepStrictEqual(names("AC/DC"), ["AC/DC"]);
    assert.deepStrictEqual(names("Novo Nordisk A/S"), ["Novo Nordisk A/S"]);
    assert.deepStrictEqual(names("Alpha / Beta or Gamma"), ["Alpha", "Beta", "Gamma"]);
    assert.deepStrictEqual(names("Alpha/Alpha"), ["Alpha"]);
  });

  it("drops only a 'by …' that ends a name, and splits slashed names in any script", () => {
    const names = (run) => extractLeadNames("Thing", `Thing, also known as ${run}, is a thing.`).aliases;
    assert.deepStrictEqual(names("Alpha/Alef by Greeks, Beta, or Gamma"), ["Alpha", "Alef", "Beta", "Gamma"]);
    // A name with "by" in it, and lowercase words around a slash, stay whole.
    assert.deepStrictEqual(names("Death by Chocolate"), ["Death by Chocolate"]);
    assert.deepStrictEqual(names("Alpha and/or Beta"), ["Alpha and/or Beta"]);
    assert.deepStrictEqual(names("Fate/stay night"), ["Fate/stay night"]);
    assert.deepStrictEqual(names("Fate/Zero"), ["Fate/Zero"]);
    assert.deepStrictEqual(names("Face/Off"), ["Face/Off"]);
    assert.deepStrictEqual(names("Windows/386"), ["Windows/386"]);
    assert.deepStrictEqual(names("Love/Hate Stand by Me"), ["Love/Hate Stand by Me"]);
    assert.deepStrictEqual(names("Music of 1990s/2000s"), ["Music of 1990s/2000s"]);
    assert.deepStrictEqual(names("Larancha/Laranchon by the Greek historian Berossos"), ["Larancha", "Laranchon"]);
    assert.deepStrictEqual(nativeNames("{{nobold|フェイト/ゼロ}}"), ["フェイト/ゼロ"]);
    assert.deepStrictEqual(names("Ur/Urim"), ["Ur", "Urim"]);
    assert.deepStrictEqual(names("Łódź/Lodsch"), ["Łódź", "Lodsch"]);
    assert.deepStrictEqual(nativeNames("Київ/Киев"), ["Київ", "Киев"]);
    assert.deepStrictEqual(nativeNames("משה/موسى"), ["משה", "موسى"]);
  });

  it("keeps a colon that is part of a name and drops a language label", () => {
    assert.deepStrictEqual(nativeNames("{{lang|fr|Star Wars : La Menace fantôme}}"), ["Star Wars : La Menace fantôme"]);
    assert.deepStrictEqual(nativeNames("{{lang|en|Mission: Impossible}}"), ["Mission: Impossible"]);
    assert.deepStrictEqual(nativeNames("Mission: Impossible"), ["Mission: Impossible"]);
    assert.deepStrictEqual(nativeNames("Old Church Slavonic: Мѡѵсей"), ["Мѡѵсей"]);
    assert.deepStrictEqual(nativeNames("French: Montréal"), ["Montréal"]);
    assert.deepStrictEqual(nativeNames("Mission: Impossible – Fallout"), ["Mission: Impossible – Fallout"]);
    assert.deepStrictEqual(nativeNames("Titanic: The Musical"), ["Titanic: The Musical"]);
    // A picture in the field is not a name.
    assert.deepStrictEqual(nativeNames("[[File:Foo.svg|100px]]"), []);
  });

  it("splits a plain-text native name on slashes and semicolons", () => {
    assert.deepStrictEqual(nativeNames("Bruxelles / Brussel"), ["Bruxelles", "Brussel"]);
    assert.deepStrictEqual(nativeNames("Hebrew: מֹשֶׁה; Arabic: مُوسَىٰ"), ["מֹשֶׁה", "مُوسَىٰ"]);
  });
});

describe("native name templates", () => {
  it("skips a transliteration's scheme code and reads the older {{lang-xx}} and {{Script}} forms", () => {
    assert.deepStrictEqual(nativeNames("{{lang|ar|مُوسَىٰ}} {{transl|ar|ALA|Mūsā}}"), ["مُوسَىٰ", "Mūsā"]);
    assert.deepStrictEqual(nativeNames("{{transliteration|he|ISO|Mōše}}"), ["Mōše"]);
    assert.deepStrictEqual(nativeNames("{{transl|Mōše}}"), ["Mōše"]);
    assert.deepStrictEqual(nativeNames("{{lang-he|מֹשֶׁה|Mōše}}"), ["מֹשֶׁה", "Mōše"]);
    assert.deepStrictEqual(nativeNames("{{Script|Hebr|מֹשֶׁה}}"), ["מֹשֶׁה"]);
    // A template with no text gives no language code or scheme as a name.
    assert.deepStrictEqual(nativeNames("{{transliteration|he}}"), []);
    assert.deepStrictEqual(nativeNames("{{transl|ru|SSSR}}"), ["SSSR"]);
    assert.deepStrictEqual(nativeNames("{{transliteration|ar|al-Quds}}"), ["al-Quds"]);
    assert.deepStrictEqual(nativeNames("{{lang|ar-Latn|al-Andalus}}"), ["al-Andalus"]);
    assert.deepStrictEqual(nativeNames("&lt;b&gt;Foo"), ["Foo"]);
    assert.deepStrictEqual(nativeNames("Caf&eacute; Nero"), ["Caf&eacute; Nero"]);
    assert.deepStrictEqual(nativeNames("Kingdom: Hawaiʻi"), ["Kingdom: Hawaiʻi"]);
    assert.deepStrictEqual(nativeNames("{{nihongo|Kyoto|京都|Kyōto}}"), ["京都", "Kyōto"]);
    assert.deepStrictEqual(nativeNames("Hebrew:&#32;משה"), ["משה"]);
    assert.deepStrictEqual(nativeNames("Marks &amp; Spencer"), ["Marks & Spencer"]);
    assert.deepStrictEqual(nativeNames("Afrikaans: Kaapstad"), ["Kaapstad"]);
  });

  it("keeps an accented native name for a title written without the accents", () => {
    assert.deepStrictEqual(extractLeadNames("Montreal", "Montreal is the largest city in Quebec.", { infoboxNames: ["Montréal"] }).aliases, ["Montréal"]);
    // The fullest spelling is kept whatever order the infobox lists them in.
    assert.deepStrictEqual(extractLeadNames("Moses", "Moses is a prophet.", { infoboxNames: ["Moshe", "Mōshe", "משה", "מֹשֶׁה"] }).aliases, ["Mōshe", "מֹשֶׁה"]);
    // When the fullest spelling is too long to keep, the next one is kept instead.
    const pointed = "מֹשֶׁ".repeat(21);
    const plain = pointed.normalize("NFD").replace(/[\u0591-\u05C7]/g, "");
    assert.ok(pointed.length > 100 && plain.length <= 100);
    assert.deepStrictEqual(extractLeadNames("Moses", "Moses is a prophet.", { infoboxNames: [plain, pointed] }).aliases, [plain]);
    // A name from the opening sentence that only drops the infobox name's accents.
    assert.deepStrictEqual(
      extractLeadNames("Ivory Coast", "Ivory Coast, also known as Cote d'Ivoire, is a country.", { kind: "country", infoboxNames: ["Côte d'Ivoire"] }).aliases,
      ["Côte d'Ivoire"]
    );
    assert.deepStrictEqual(
      extractLeadNames("Moses", "Moses, also known as Moshe, is a prophet.", { kind: "person", infoboxNames: ["Mōshe"] }).aliases,
      ["Mōshe"]
    );
    // ...but if that fuller spelling cannot be kept, the opening sentence's still is.
    const tooLong = `Mo${"\u0304".repeat(120)}she`;
    assert.deepStrictEqual(
      extractLeadNames("Moses", "Moses, also known as Moshe, is a prophet.", { kind: "person", infoboxNames: [tooLong] }).aliases,
      ["Moshe"]
    );
    // й is a letter of its own, not и with an accent.
    assert.deepStrictEqual(extractLeadNames("Joseph", "Joseph is a name.", { infoboxNames: ["Йосиф", "Иосиф"] }).aliases, ["Йосиф", "Иосиф"]);
    // Indic vowel signs are letters: two names that differ by one are both kept.
    assert.deepStrictEqual(extractLeadNames("Mumbai", "Mumbai is a city in India.", { infoboxNames: ["मुंबई", "मुम्बई"] }).aliases, ["मुंबई", "मुम्बई"]);
  });
});

describe("nativeNames", () => {
  it("reads every native-name template and drops labels, footnotes and markup", () => {
    assert.deepStrictEqual(
      nativeNames("{{native name|nl|Nederland}}<br />{{native name|fy|Nederlân}}<ref>x</ref>"),
      ["Nederland", "Nederlân"]
    );
    assert.deepStrictEqual(
      nativeNames("{{unbulleted list|{{lang|nl|Koninkrijk België}}|{{lang|fr|Royaume de Belgique}}|{{lang|de|Königreich Belgien}}}}"),
      ["Koninkrijk België", "Royaume de Belgique", "Königreich Belgien"]
    );
    assert.deepStrictEqual(nativeNames("{{lang-fr|République française}}"), ["République française"]);
    assert.deepStrictEqual(nativeNames("''[[Nederland]]''&nbsp;(Dutch){{efn|note}}"), ["Nederland"]);
    assert.deepStrictEqual(nativeNames(""), []);
  });
});

describe("readInfoboxAliases", () => {
  it("tells a person, a country, a company and anything else apart", () => {
    assert.deepStrictEqual(readInfoboxAliases(VANCE_WIKITEXT), { kind: "person", names: ["James Donald Bowman"] });
    assert.deepStrictEqual(readInfoboxAliases(CHILE_WIKITEXT), { kind: "country", names: ["Republic of Chile", "República de Chile"] });
    assert.deepStrictEqual(
      readInfoboxAliases("{{Infobox company\n| name = Acme Corporation\n| trade_name = Acme\n}}", { business: true }),
      { kind: "business", names: ["Acme Corporation", "Acme"], nativeNames: [] }
    );
    assert.deepStrictEqual(readInfoboxAliases("{{Infobox river\n| name = Rhine\n}}"), { kind: "", names: [] });
    assert.deepStrictEqual(readInfoboxAliases(""), { kind: "", names: [] });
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

  it("reads a person's infobox from the same request (JD Vance)", async () => {
    const calls = [];
    global.fetch = async (url) => {
      calls.push(String(url));
      const page = {
        pageid: 3, ns: 0, title: "JD Vance", fullurl: "https://en.wikipedia.org/wiki/JD_Vance", extract: VANCE_EXTRACT,
        revisions: [{ slots: { main: { contentmodel: "wikitext", content: VANCE_WIKITEXT } } }]
      };
      return { ok: true, status: 200, statusText: "OK", text: async () => JSON.stringify({ query: { pages: [page] } }) };
    };
    try {
      const page = await wiki.getWikipediaPage("JD Vance");
      assert.strictEqual(page.noteTitle, "JD Vance");
      assert.deepStrictEqual(page.aliases, ["James David Vance", "James Donald Bowman"]);
      assert.strictEqual(calls.length, 1);
      const sent = new URL(calls[0]).searchParams;
      assert.match(sent.get("prop"), /revisions/);
      assert.strictEqual(sent.get("rvprop"), "content");
      assert.strictEqual(sent.get("rvslots"), "main");
      assert.strictEqual(sent.get("rvsection"), "0");
    } finally {
      global.fetch = REAL_FETCH;
    }
  });

  it("reads a country's infobox from the same request (Chile)", async () => {
    stub({
      pageid: 4, ns: 0, title: "Chile", fullurl: "https://en.wikipedia.org/wiki/Chile", extract: CHILE_EXTRACT,
      revisions: [{ slots: { main: { content: CHILE_WIKITEXT } } }]
    });
    try {
      const page = await wiki.getWikipediaPage("Chile");
      assert.strictEqual(page.noteTitle, "Chile");
      assert.deepStrictEqual(page.aliases, ["Republic of Chile", "República de Chile"]);
    } finally {
      global.fetch = REAL_FETCH;
    }
  });

  it("reads a person's native name from the same request (Moses)", async () => {
    stub({
      pageid: 5, ns: 0, title: "Moses", fullurl: "https://en.wikipedia.org/wiki/Moses", extract: MOSES_EXTRACT,
      revisions: [{ slots: { main: { content: MOSES_WIKITEXT } } }]
    });
    try {
      const page = await wiki.getWikipediaPage("Moses");
      assert.strictEqual(page.noteTitle, "Moses");
      assert.deepStrictEqual(page.aliases, ["מֹשֶׁה"]);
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

describe("time qualifiers after a name", () => {
  const lead = (names) => extractLeadNames("Foo", `Foo, also known as ${names}, is a thing.`).aliases;

  it("drops a date, decade, century or span after a name", () => {
    assert.deepStrictEqual(lead("Bar since the 1990s or Baz in the late 19th century"), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Bar from November 1897 onwards or Baz from 1897 to 1903"), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Bar until 1920 or Baz from 79 AD"), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Bar 1897–1930 or Baz (c. 1850–1900) or Qux"), ["Bar", "Baz", "Qux"]);
    assert.deepStrictEqual(lead("Bar, later Baz"), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Bar onwards or Baz at the time"), ["Bar", "Baz"]);
  });

  it("drops a whole date with a full stop, a comma or a spaced dash in it", () => {
    assert.deepStrictEqual(lead("Bar from c. 1850 or Baz since Nov. 1897"), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Bar from November 30, 1930, or Baz 1897 – 1930"), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Bar (from 1897), or from 1897 Baz"), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Bar in 79 A.D."), ["Bar"]);
    assert.deepStrictEqual(extractLeadNames("Foo", "Foo, also known as Bar until 300 B.C. It is a city.").aliases, ["Bar"]);
    assert.deepStrictEqual(lead("Bar, later the Baz Corporation"), ["Bar", "Baz Corporation"]);
  });

  it("drops a date in an infobox name and in quotes", () => {
    assert.deepStrictEqual(extractLeadNames("Foo", "Foo is a thing.", { infoboxNames: ["Bar (from 1897)", "“Baz since 1990”"] }).aliases, ["Bar", "Baz"]);
    // The cleaned name is the spelling: the infobox's "Bár" wins over the lead's "Bar".
    assert.deepStrictEqual(extractLeadNames("Foo", "Foo, also known as Bar, is a thing.", { infoboxNames: ["Bár (from 1897)"] }).aliases, ["Bár"]);
  });

  it("keeps names that hold numbers or time words", () => {
    // "in", "after" and the like before a bare year can be part of a name.
    assert.deepStrictEqual(lead("Murder in 1999 or Life after 2000"), ["Murder in 1999", "Life after 2000"]);
    assert.deepStrictEqual(lead("Postcards from 1999 or Windows 2000 — or NT —"), ["Postcards from 1999", "Windows 2000"]);
    assert.deepStrictEqual(
      lead("Apollo 11, Boeing 737-800, Blink-182 or Class of 1984"),
      ["Apollo 11", "Boeing 737-800", "Blink-182", "Class of 1984"]
    );
    assert.deepStrictEqual(lead("Since 1999, See You Later, Two in 1 or Fahrenheit 451"), ["Since 1999", "See You Later", "Two in 1", "Fahrenheit 451"]);
  });

  it("drops the qualifier from a later sentence's names too", () => {
    const extract = "Foo is a thing. It was also known as Bar from 1897 onward.";
    assert.deepStrictEqual(extractLeadNames("Foo", extract).aliases, ["Bar"]);
  });
});

describe("names that start with a number", () => {
  it("reads 7.62×39mm's other names, a former one included", () => {
    // Opening sentence rebuilt from the article (Wikipedia is not reachable from the test
    // sandbox); scripts/check-aliases.js confirms it against the live page.
    const extract = [
      "The 7.62×39mm (also called 7.62 Soviet, formerly .30 Russian Short) is a rimless bottlenecked intermediate cartridge of Soviet origin that was introduced in 1944.",
      "",
      "== History ==",
      "The cartridge was designed during World War II."
    ].join("\n");
    assert.deepStrictEqual(extractLeadNames("7.62×39mm", extract).aliases, ["7.62 Soviet", ".30 Russian Short"]);
  });

  it("matches the title however the article spaces it", () => {
    // The live article's wikitext opens '''7.62×39&nbsp;mm''' (also called '''7.62 Soviet''',
    // formerly '''.30 Russian Short'''): the plain-text lead has a non-breaking space.
    const names = ["7.62 Soviet", ".30 Russian Short"];
    const opening = (title) =>
      `The ${title} (also called 7.62 Soviet, formerly .30 Russian Short) is a rimless bottlenecked intermediate cartridge of Soviet origin.`;
    assert.deepStrictEqual(extractLeadNames("7.62×39mm", opening("7.62×39\u00A0mm")).aliases, names);
    assert.deepStrictEqual(extractLeadNames("7.62×39mm", opening("7.62×39 mm")).aliases, names);
    assert.deepStrictEqual(extractLeadNames("7.62×39mm", opening("7.62×39&nbsp;mm")).aliases, names);
    assert.deepStrictEqual(extractLeadNames("7.62×39mm", opening("7.62 × 39 mm")).aliases, names);
    // A title with a space matches a non-breaking one, in a later sentence too.
    assert.deepStrictEqual(extractLeadNames("Foo Bar", "Foo\u00A0Bar, also known as Baz, is a thing.").aliases, ["Baz"]);
    assert.deepStrictEqual(extractLeadNames("Foo Bar", "It is a thing. Foo\u00A0Bar is also known as Baz.").aliases, ["Baz"]);
    // Between two letters no space is added.
    assert.deepStrictEqual(extractLeadNames("FooBar", "Foo Bar, also known as Baz, is a thing.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Foo Bar", "It is a thing. The&nbsp;Foo&nbsp;Bar is also known as Baz.").aliases, ["Baz"]);
    // Nor between two digits: "1984" is not found in "19 84".
    assert.deepStrictEqual(extractLeadNames("1984", "In 19 84 (also called Bar) it was. 1984 (also called Baz) is a year.").aliases, ["Baz"]);
    // A company's full name is kept with plain spaces.
    assert.deepStrictEqual(
      extractLeadNames("Foo Bar", "Foo&nbsp;Bar Limited is a company.", { extraNames: ["Foo Bar Limited"] }).aliases,
      ["Foo Bar Limited"]
    );
    // The full name written with non-breaking spaces still counts against the abbreviation.
    const fbb = extractLeadNames("Foo Bar Baz", "Foo\u00A0Bar\u00A0Baz (FBB) is a thing. Foo\u00A0Bar\u00A0Baz FBB.");
    assert.strictEqual(fbb.noteTitle, "Foo Bar Baz");
  });

  it("does not end a list of names at the dot of a number", () => {
    const lead = (text) => extractLeadNames("Foo", text).aliases;
    assert.deepStrictEqual(lead("Foo, also called 7.62 Soviet, formerly .30 Russian Short, is a cartridge."), ["7.62 Soviet", ".30 Russian Short"]);
    assert.deepStrictEqual(lead("Foo, also known as .303 British or 9mm Parabellum, is a cartridge."), [".303 British", "9mm Parabellum"]);
    assert.deepStrictEqual(lead("Foo is a cartridge. It is also called the .30 Gov't '06 or .30-06."), [".30 Gov't '06"]);
    assert.deepStrictEqual(lead("Foo, also known as Bar Inc. Baz, is a company."), ["Bar Inc"]);
  });

  it("reads other names in the parenthesis after the title", () => {
    const lead = (text) => extractLeadNames("Foo", text).aliases;
    assert.deepStrictEqual(lead("Foo (also called Bar or Baz) is a thing."), ["Bar", "Baz"]);
    assert.deepStrictEqual(lead("Foo (Russian: Фу; also known as 9mm Luger) is a thing."), ["9mm Luger", "Фу"]);
    assert.deepStrictEqual(lead("Foo (also known as Bar from 1897 onwards) is a thing."), ["Bar"]);
    assert.deepStrictEqual(lead("Foo (called Bar by the Greeks) is a thing."), ["Bar"]);
    assert.deepStrictEqual(lead("Foo (also called Bar after its founder, or Baz among locals) is a thing."), ["Bar", "Baz"]);
    assert.deepStrictEqual(
      lead("Foo (also called Death by Chocolate, The Cat in the Hat or A Man for all Seasons) is a thing."),
      ["Death by Chocolate", "Cat in the Hat", "Man for all Seasons"]
    );
    // A description is not a name.
    assert.deepStrictEqual(lead("Foo (known as the capital of Baz) is a city."), []);
    assert.deepStrictEqual(
      extractLeadNames("9×19mm Parabellum", "The 9×19mm Parabellum (also known as 9mm Luger, 9mm Parabellum or simply 9mm) is a cartridge.").aliases,
      ["9mm Luger", "9mm Parabellum", "9mm"]
    );
    // The abbreviation beside other names is still read for the note title.
    const fbb = extractLeadNames("Foo Bar Baz", "Foo Bar Baz (FBB; also known as Qux) is a thing. FBB FBB FBB.");
    assert.strictEqual(fbb.noteTitle, "FBB (Foo Bar Baz)");
    assert.deepStrictEqual(fbb.aliases, ["Foo Bar Baz", "Qux"]);
  });

  it("keeps a former name only after a name in use", () => {
    const lead = (text) => extractLeadNames("Foo", text).aliases;
    assert.deepStrictEqual(lead("Foo, also known as Bar, formerly known as Qux, is a thing."), ["Bar", "Qux"]);
    // On its own a former name is not read, as before.
    assert.deepStrictEqual(extractLeadNames("Meta Platforms", "Meta Platforms, Inc. (formerly Facebook, Inc.) is an American company.").aliases, ["Meta Platforms, Inc."]);
    assert.deepStrictEqual(lead("Foo, formerly Bar, is a thing."), []);
    // A description after "originally" or "once" is not a name.
    assert.deepStrictEqual(lead("Foo, also known as Bar, originally a fishing village, is a town."), ["Bar"]);
    assert.deepStrictEqual(lead("Foo is a town. It is also called Bar, once the capital of Baz."), ["Bar"]);
    assert.deepStrictEqual(extractLeadNames("Pretzel", "Pretzel, also called Brezel, originally German, is a baked food.").aliases, ["Brezel"]);
    assert.deepStrictEqual(lead("Foo, also known as Bar, formerly the Imperial Bank, is a bank."), ["Bar", "Imperial Bank"]);
    assert.deepStrictEqual(lead("Foo, also known as Bar, originally called Baz, is a town."), ["Bar", "Baz"]);
    // A legal form split off at its comma is not a name of its own.
    assert.deepStrictEqual(lead("Foo, also known as Meta, formerly Facebook, Inc., is a company."), ["Meta", "Facebook"]);
  });

  it("does not turn a number, a date or a measurement into a name", () => {
    const lead = (names) => extractLeadNames("Foo", `Foo, also known as ${names}, is a thing.`).aliases;
    assert.deepStrictEqual(lead("7.62 mm, .303, the 1940s, 1944, March 1944, 4 July 1776, the 19th century or Bar 2"), ["Bar 2"]);
    assert.deepStrictEqual(lead("3M, 5G or 21st Century Fox"), ["3M", "5G", "21st Century Fox"]);
    assert.deepStrictEqual(lead("SE"), ["SE"]);
    assert.deepStrictEqual(lead("Bar or circa 1850"), ["Bar"]);
    // A calibre written as one word, and a month with a day, are names.
    assert.deepStrictEqual(lead("9mm, 20mm, September 11 or May 68"), ["9mm", "20mm", "September 11", "May 68"]);
  });
});

describe("a title the opening writes with accents", () => {
  // Dibba's opening, rebuilt from its shape (Wikipedia is not reachable from the test
  // sandbox; scripts/check-aliases.js confirms it against the live page): the lead writes
  // the title "Dibbā", with the Arabic name after a language label.
  const DIBBA = "Dibbā (Arabic: دبا) is a coastal region at the northern tip of the eastern Arabian Peninsula on the Gulf of Oman.";

  it("finds the title accents aside and keeps the accented spelling (Dibba)", () => {
    assert.deepStrictEqual(extractLeadNames("Dibba", DIBBA), { noteTitle: "Dibba", aliases: ["Dibbā", "دبا"] });
    // The same with the macron as a combining mark.
    assert.deepStrictEqual(extractLeadNames("Dibba", DIBBA.replace("ā", "a\u0304")).aliases, ["Dibbā", "دبا"]);
  });

  it("takes the title's first place, not a later plain spelling", () => {
    const lead = "Dibbā (Arabic: دبا) is a coastal region. Dibbā is also known as Dibba Bay.";
    assert.deepStrictEqual(extractLeadNames("Dibba", lead).aliases, ["Dibbā", "Dibba Bay", "دبا"]);
  });

  it("counts the title once when the opening writes it in lowercase", () => {
    assert.deepStrictEqual(extractLeadNames("Graphics processing unit", "A graphics processing unit (GPU) is a chip. The GPU."), {
      noteTitle: "GPU (Graphics processing unit)",
      aliases: ["Graphics processing unit"]
    });
  });

  it("counts the accented title against an abbreviation", () => {
    assert.strictEqual(extractLeadNames("Dibba", "Dibbā (DBA) is a region. Dibbā and Dibbā, DBA.").noteTitle, "Dibba");
  });

  it("reads a later sentence that writes the title with accents", () => {
    assert.deepStrictEqual(extractLeadNames("Dibba", "Dibbā is a region. Dibbā is also called Daba.").aliases, ["Dibbā", "Daba"]);
  });

  it("takes accents aside only where the opening starts with the title", () => {
    // A look-alike further on is not the title, and its spelling is no alias.
    assert.deepStrictEqual(extractLeadNames("Para", "The state of Pará borders the Para, also known as Foo.").aliases, ["Foo"]);
    assert.deepStrictEqual(extractLeadNames("Para", "Pará, also known as Grão-Pará, is a state.").aliases, ["Pará", "Grão-Pará"]);
    // However the name ends: a space entity, "or", a dash.
    assert.deepStrictEqual(extractLeadNames("Dibba", "Dibbā&nbsp;(Arabic: دبا) is a coastal region.").aliases, ["Dibbā", "دبا"]);
    assert.deepStrictEqual(extractLeadNames("Dibba", "Dibbā or Daba is a coastal region.").aliases, ["Dibbā", "Daba"]);
    // Only where the name ends: "Dibbā Al-Hisn" is another place, and the title as
    // written is looked for further on.
    assert.deepStrictEqual(extractLeadNames("Dibba", "Dibbā Al-Hisn is a town.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Para", "Pará Province was a state. Para, also known as Foo, is a river.").aliases, ["Foo"]);
    assert.deepStrictEqual(extractLeadNames("Sao Tome", "São Tomé. It is a city.").aliases, ["São Tomé"]);
    // After an opening quote mark too.
    assert.deepStrictEqual(extractLeadNames("Sao Paulo", '"São Paulo" is a city.').aliases, ["São Paulo"]);
    // A decomposed page title is not its own alias.
    assert.deepStrictEqual(extractLeadNames("Dibba\u0304", "Dibbā is a region.").aliases, []);
    // Written as separate marks, too.
    assert.deepStrictEqual(extractLeadNames("Para", "Para\u0301 Province was a state. Para, also known as Foo, is a river.").aliases, ["Foo"]);
    assert.strictEqual(extractLeadNames("Dibba", "Dibba\u0304 (DBA) is a region. Dibba\u0304, DBA DBA.").noteTitle, "DBA (Dibba)");
    // A title that starts with an article gets no alias without it.
    assert.deepStrictEqual(extractLeadNames("A Coruna", "A Coruña is a city.").aliases, []);
    // Two subjects, or a later look-alike, are not the title.
    assert.deepStrictEqual(extractLeadNames("Para", "Pará and Amapá are states of Brazil.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Para", "Para is a river in Brazil. The Pará is also known as Grão-Pará State.").aliases, []);
    // Not partway through a Hangul syllable.
    assert.deepStrictEqual(extractLeadNames("서", "선 서, also known as Seo, is a thing.").aliases, ["Seo"]);
  });

  it("adds no spelling with fewer accents, and none that only differs in case", () => {
    assert.deepStrictEqual(extractLeadNames("Montréal", "Montreal is a city.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Montreal", "Montréal, also known as Mount Royal City, is a city.").aliases, ["Montréal", "Mount Royal City"]);
    assert.deepStrictEqual(extractLeadNames("Foo", "The foo is a thing.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("Cafe", "CAFÉ, also called Coffeehouse, is a place.").aliases, ["Coffeehouse"]);
    assert.deepStrictEqual(extractLeadNames("Jalapeno", "The jalapeño is a pepper.").aliases, ["Jalapeño"]);
    // The title is a whole word: "Stra" is not read in "Straße".
    assert.deepStrictEqual(extractLeadNames("Stra", "Straße, also known as Road, is a word.").aliases, []);
    // A Cyrillic letter keeps its mark: й is not и.
    assert.deepStrictEqual(extractLeadNames("Хабаровск", "Хабаровск, also known as Khabarovsk, is a city.").aliases, ["Khabarovsk"]);
  });
});

describe("a company's native name (DP World)", () => {
  const A = "موانئ دبي العالمية";
  const EXTRACT = "DP World is an Emirati multinational logistics company based in Dubai, United Arab Emirates.";
  const aliasesFor = (field) => {
    const wikitext = `{{Short description|Emirati logistics company}}\n{{Infobox company\n| name = DP World\n${field}\n| type = [[Public company|Public]]\n}}\n'''DP World''' is …`;
    const infobox = readInfoboxAliases(wikitext, { business: true });
    return extractLeadNames("DP World", EXTRACT, { extraNames: infobox.names, infoboxNames: infobox.nativeNames }).aliases;
  };

  it("adds the Arabic name from the infobox, however it is written", () => {
    assert.deepStrictEqual(aliasesFor(`| native_name = ${A}\n| native_name_lang = ar`), [A]);
    assert.deepStrictEqual(aliasesFor(`| native_name = {{lang|ar|${A}}}`), [A]);
    assert.deepStrictEqual(aliasesFor(`| native_name = {{rtl-lang|ar|${A}}}`), [A]);
  });

  it("keeps a plain native name beside its transliteration template, first", () => {
    assert.deepStrictEqual(nativeNames(`${A}<br />{{transliteration|ar|Mawāniʾ Dubay al-ʿĀlamiyya}}`), [A, "Mawāniʾ Dubay al-ʿĀlamiyya"]);
    // Latin text beside a template is a label, not a name.
    assert.deepStrictEqual(nativeNames("{{lang|fr|République française}} in French"), ["République française"]);
    assert.deepStrictEqual(nativeNames("{{native name|nl|Nederland}} (Dutch)"), ["Nederland"]);
    // A reading or a romanisation beside the template is not a name.
    assert.deepStrictEqual(nativeNames("{{lang|ja|東京都}}（とうきょうと）"), ["東京都"]);
    assert.deepStrictEqual(nativeNames("{{lang|zh-hans|北京}}<br />''Pinyin'': Běijīng, 北平"), ["北京"]);
    // Beside a templated native name, plain text is a label or a joining word.
    assert.deepStrictEqual(nativeNames("{{lang|he|ירושלים}} {{small|(Hebrew)}} القدس"), ["ירושלים"]);
    assert.deepStrictEqual(nativeNames("{{lang|ar|القدس}}<br />[[Arabic language|العربية]]"), ["القدس"]);
    assert.deepStrictEqual(nativeNames("{{transliteration|ar|Al-Quds}}<br />[[Arabic language|العربية]]"), ["Al-Quds"]);
    assert.deepStrictEqual(nativeNames("{{transliteration|ar|Al-Quds}}<br />[[Modern Standard Arabic|الفصحى]]"), ["Al-Quds"]);
    assert.deepStrictEqual(nativeNames("{{transliteration|ar|Dubayy}}<br />[[Arabic language|عربي]] دبي"), ["Dubayy"]);
    // A direction mark written as an entity is not a Latin letter.
    assert.deepStrictEqual(nativeNames(`${A}&rlm;<br />{{transliteration|ar|Mawani}}`), [A, "Mawani"]);
    // A label or a description in that script is not a name.
    assert.deepStrictEqual(nativeNames("{{transliteration|ar|Dubayy}}<br />[[Arabic language|عربي]]: دبي"), ["Dubayy"]);
    assert.deepStrictEqual(nativeNames("{{lang|ar|دبي}}<br />دبي، الإمارات"), ["دبي"]);
    assert.deepStrictEqual(nativeNames("{{transliteration|zh|Beijing}}<br />北京，北平"), ["Beijing"]);
    // Plain names keep their own order ahead of the transliterations.
    assert.deepStrictEqual(
      nativeNames("{{transliteration|ar|A}} {{transliteration|ar|B}}<br />X1<br />دبي<br />دبي<br />قطر"),
      ["دبي", "قطر", "A", "B"]
    );
    // Markup and entities around the plain name are not Latin letters.
    assert.deepStrictEqual(nativeNames(`{{transliteration|ar|Mawani}}<br />موانئ&nbsp;دبي`), ["موانئ دبي", "Mawani"]);
  });

  it("keeps the company's own name in a name field that also holds its native name", () => {
    const infobox = readInfoboxAliases(`{{Infobox company\n| name = Foo Holdings PLC<br />{{lang|ar|${A}}}\n}}`, { business: true });
    assert.deepStrictEqual(infobox, { kind: "business", names: ["Foo Holdings PLC"], nativeNames: [A] });
  });

  it("reads a native name the infobox puts in its name field", () => {
    const read = (name) => readInfoboxAliases(`{{Infobox company\n| name = ${name}\n}}`, { business: true }).nativeNames;
    assert.deepStrictEqual(read(`DP World<br />{{lang|ar|${A}}}`), [A]);
    assert.deepStrictEqual(read(`DP World<br>${A}`), [A]);
    assert.deepStrictEqual(read("DP World"), []);
    // A name mixing Latin and another script on one line is not read there.
    assert.deepStrictEqual(read("BYD Auto 比亚迪汽车"), []);
    // In any infobox, not only a company's.
    assert.deepStrictEqual(readInfoboxAliases(`{{Infobox settlement\n| name = Tokyo<br />{{lang|ja|東京}}\n}}`).names, ["東京"]);
    assert.deepStrictEqual(readInfoboxAliases("{{Infobox person\n| name = {{lang|ja|宮崎 駿}}\n| birth_date = 1941\n}}").names, ["宮崎 駿"]);
  });
});

// The Volcanism article (Dec 2026): its other names are listed before "is" with nothing to
// introduce them, each in bold. Wikipedia could not be fetched here, so the lead wikitext is
// rebuilt from the article's shape: hatnotes, a picture, then the bolded opening sentence.
const VOLCANISM_EXTRACT = [
  "Volcanism, vulcanism, volcanicity, or volcanic activity is the phenomenon where solids, liquids, gases, and their mixtures erupt onto the surface of a solid-surface astronomical object such as a planet or a moon. It is caused by the presence of a heat source, usually internally generated, inside the body.",
  "",
  "== Causes ==",
  "Volcanism on Earth happens at plate boundaries and hotspots."
].join("\n");
const VOLCANISM_WIKITEXT = [
  "{{Short description|Phenomenon of eruption of molten rock onto the surface}}",
  "{{Redirect|Vulcanism|the philosophy|Vulcan (Star Trek)#Philosophy}}",
  "{{Use dmy dates|date=March 2023}}",
  "[[File:Sarychev Peak eruption on 12 June 2009, oblique satellite view.jpg|thumb|upright=1.2|[[Sarychev Peak]] erupting, seen from the [[International Space Station]]]]",
  "'''Volcanism''', '''vulcanism''', '''volcanicity''', or '''volcanic activity''' is the phenomenon where [[solid]]s, [[liquid]]s, [[gas]]es, and their mixtures [[Types of volcanic eruptions|erupt]] onto the surface of a solid-surface [[astronomical object]] such as a [[planet]] or a [[natural satellite|moon]].<ref>{{cite book |title=Volcanoes |last=Schmincke |first=Hans-Ulrich |year=2003}}</ref> It is caused by the presence of a heat source, usually internally generated, inside the body.",
  "",
  "== Causes =="
].join("\n");

describe("names listed before the verb, in bold (Volcanism)", () => {
  const VOLCANISM_ALIASES = ["Vulcanism", "Volcanicity", "Volcanic activity"];

  it("reads the bold names in the lead's opening paragraph, past hatnotes and a picture", () => {
    assert.deepStrictEqual(leadBoldNames(VOLCANISM_WIKITEXT), ["Volcanism", "vulcanism", "volcanicity", "volcanic activity"]);
    assert.deepStrictEqual(leadBoldNames("{{Infobox thing\n| name = '''Foo'''\n}}\n'''''Bar''''' is a film."), ["Bar"]);
    assert.deepStrictEqual(leadBoldNames(""), []);
  });

  it("makes each bolded name before 'is' an alias", () => {
    assert.deepStrictEqual(
      extractLeadNames("Volcanism", VOLCANISM_EXTRACT, { boldNames: leadBoldNames(VOLCANISM_WIKITEXT) }),
      { noteTitle: "Volcanism", aliases: VOLCANISM_ALIASES }
    );
  });

  it("reads the names from the live query's lead wikitext", async () => {
    const REAL_FETCH = global.fetch;
    global.fetch = async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => JSON.stringify({ query: { pages: [{
        pageid: 6, ns: 0, title: "Volcanism", fullurl: "https://en.wikipedia.org/wiki/Volcanism", extract: VOLCANISM_EXTRACT,
        revisions: [{ slots: { main: { content: VOLCANISM_WIKITEXT } } }]
      }] } })
    });
    try {
      const page = await wiki.getWikipediaPage("Volcanism");
      assert.strictEqual(page.noteTitle, "Volcanism");
      assert.deepStrictEqual(page.aliases, VOLCANISM_ALIASES);
    } finally {
      global.fetch = REAL_FETCH;
    }
  });

  it("reads nothing from the list without the wikitext's bold", () => {
    assert.deepStrictEqual(extractLeadNames("Volcanism", VOLCANISM_EXTRACT).aliases, []);
  });

  it("does not read an ordinary list of things before the verb", () => {
    // Only the title is bold: the others are things, not names of it.
    const lead = "Apples, pears, or plums are fruits often grown in orchards.";
    assert.deepStrictEqual(extractLeadNames("Apples", lead, { boldNames: ["Apples"] }).aliases, []);
    // Only the bolded names of a mixed list are kept.
    assert.deepStrictEqual(
      extractLeadNames("Foo", "Foo, bar, baz, or qux is a thing.", { boldNames: ["Foo", "bar", "qux"] }).aliases,
      ["Bar", "Qux"]
    );
  });

  it("does not read a list joined by 'and', or one that does not reach the verb", () => {
    assert.deepStrictEqual(
      extractLeadNames("Sun", "Sun, Moon, and stars are the bodies seen in the sky.", { boldNames: ["Sun", "Moon", "stars"] }).aliases,
      []
    );
    assert.deepStrictEqual(
      extractLeadNames("Foo", "Foo, bar, or baz. It is a thing.", { boldNames: ["Foo", "bar", "baz"] }).aliases,
      []
    );
  });

  it("keeps the names after a parenthesis after the title", () => {
    const lead = "Volcanism (from Latin vulcanus), vulcanism, or volcanicity is the phenomenon where magma erupts.";
    assert.deepStrictEqual(
      extractLeadNames("Volcanism", lead, { boldNames: ["Volcanism", "vulcanism", "volcanicity"] }).aliases,
      ["Vulcanism", "Volcanicity"]
    );
  });
});

describe("a name followed by why it is used", () => {
  // The article's opening paragraph as served on 2026-12-14.
  const SOUTH_POLE_EXTRACT =
    "The South Pole, also known as the Geographic South Pole or Terrestrial South Pole, is the point in the Southern Hemisphere where the Earth's axis of rotation meets its surface. It is called the True South Pole to distinguish from the south magnetic pole.";
  const later = (sentence) => extractLeadNames("Foo", `Foo is a thing. ${sentence}`).aliases;

  it("reads True South Pole from South Pole's second sentence", () => {
    assert.deepStrictEqual(extractLeadNames("South Pole", SOUTH_POLE_EXTRACT), {
      noteTitle: "South Pole",
      aliases: ["Geographic South Pole", "Terrestrial South Pole", "True South Pole"]
    });
  });

  it("drops the reason in its other wordings", () => {
    assert.deepStrictEqual(later("It is also called Bar to distinguish it from Baz."), ["Bar"]);
    assert.deepStrictEqual(later("It is also called Bar, in order to better differentiate it from Baz."), ["Bar"]);
    assert.deepStrictEqual(later("It is sometimes called Bar or Qux to avoid confusion with Baz."), ["Bar", "Qux"]);
    assert.deepStrictEqual(later("It is also known as Bar, as opposed to Baz."), ["Bar"]);
  });

  it("does not read the other thing's names", () => {
    assert.deepStrictEqual(later("It is also called Bar to distinguish it from Baz, Qux, or Quux."), ["Bar"]);
  });

  it("applies to the opening sentence and the parenthesis too", () => {
    assert.deepStrictEqual(extractLeadNames("Foo", "Foo, also known as Bar to distinguish it from Baz, is a thing.").aliases, ["Bar"]);
    assert.deepStrictEqual(extractLeadNames("Foo", "Foo (also called Bar to distinguish it from Baz) is a thing.").aliases, ["Bar"]);
  });

  it("still leaves out a description, and keeps a name with 'to' in it", () => {
    assert.deepStrictEqual(later("It is called a pole to distinguish it from a point."), []);
    assert.deepStrictEqual(later("It is also called Road to Nowhere."), ["Road to Nowhere"]);
    assert.deepStrictEqual(later("It is also called Learning To Distinguish Birds."), ["Learning To Distinguish Birds"]);
  });
});

describe("a full name before 'known as' the title", () => {
  // The article's opening words as served in September 2026. It has no infobox.
  const PRICE_EXTRACT =
    "Paul Buford Price (1932 – 2021), usually known as P. Buford Price, was a professor in the graduate school at the University of California, Berkeley.";

  it("adds Paul Buford Price and Buford Price to P. Buford Price without an infobox", () => {
    assert.deepStrictEqual(extractLeadNames("P. Buford Price", PRICE_EXTRACT), {
      noteTitle: "P. Buford Price",
      aliases: ["Paul Buford Price", "Buford Price"]
    });
  });

  it("gives the same with a person infobox, and no stray initial", () => {
    assert.deepStrictEqual(extractLeadNames("P. Buford Price", PRICE_EXTRACT, { kind: "person" }).aliases, ["Paul Buford Price", "Buford Price"]);
  });

  it("keeps the names after the title, and reads other wordings", () => {
    const names = (title, lead) => extractLeadNames(title, lead).aliases;
    assert.deepStrictEqual(names("Al Foo", "Albert Foo, better known as Al Foo or Ally Foo, was a singer."), ["Albert Foo", "Ally Foo"]);
    assert.deepStrictEqual(names("Al Foo", "Albert Foo (born Albert Bar; 1 May 1950), known professionally as Al Foo, is a singer."), ["Albert Foo"]);
    assert.deepStrictEqual(names("Al Foo", "Albert Foo, also called \"Al Foo\", is a singer."), ["Albert Foo"]);
  });

  it("does not read a description or a longer name as one", () => {
    const names = (title, lead) => extractLeadNames(title, lead).aliases;
    assert.deepStrictEqual(names("Foo", "The study of tides, commonly known as Foo, is a science."), []);
    assert.deepStrictEqual(names("Foo", "In Kentucky, Big Bar is known as Foo to locals."), []);
    assert.deepStrictEqual(names("Al Foo", "Albert Foo Bar, known as Al Foo Junior, was a singer."), []);
  });
});

describe("a person's name without its leading initial", () => {
  const person = (title, lead) => extractLeadNames(title, lead, { kind: "person" }).aliases;

  it("drops the initial when two names are left", () => {
    assert.deepStrictEqual(
      person("J. Robert Oppenheimer", "J. Robert Oppenheimer (born Julius Robert Oppenheimer; April 22, 1904 – February 18, 1967) was a physicist."),
      ["Robert Oppenheimer", "Julius Robert Oppenheimer"]
    );
    assert.deepStrictEqual(person("F. Scott Fitzgerald", "Francis Scott Key Fitzgerald (September 24, 1896 – December 21, 1940) was a novelist."),
      ["Francis Scott Key Fitzgerald", "Scott Fitzgerald"]);
  });

  it("never leaves a bare surname", () => {
    assert.deepStrictEqual(person("J. R. R. Tolkien", "John Ronald Reuel Tolkien (3 January 1892 – 2 September 1973) was a writer."), ["John Ronald Reuel Tolkien"]);
    assert.deepStrictEqual(person("J.R.R. Tolkien", "John Ronald Reuel Tolkien was a writer."), ["John Ronald Reuel Tolkien"]);
    assert.deepStrictEqual(person("W. E. B. Du Bois", "William Edward Burghardt Du Bois was a sociologist."), ["William Edward Burghardt Du Bois"]);
    assert.deepStrictEqual(person("J. Smith Jr.", "John Smith Jr. was a writer."), ["John Smith Jr."]);
  });

  it("leaves a middle initial alone", () => {
    assert.deepStrictEqual(person("John F. Kennedy", "John Fitzgerald Kennedy was a president."), ["John Fitzgerald Kennedy"]);
  });

  it("knows a person without an infobox by life dates", () => {
    assert.deepStrictEqual(extractLeadNames("J. Edgar Foo", "J. Edgar Foo (born May 1, 1950) is a chemist.").aliases, ["Edgar Foo"]);
    assert.deepStrictEqual(extractLeadNames("J. Edgar Foo", "J. Edgar Foo (1 May 1890 – 3 June 1950) was a chemist.").aliases, ["Edgar Foo"]);
  });

  it("keeps the initial of anything that is not a person", () => {
    assert.deepStrictEqual(extractLeadNames("J. Paul Getty Museum", "The J. Paul Getty Museum, commonly referred to as the Getty, is an art museum.").aliases, ["Getty"]);
    assert.deepStrictEqual(extractLeadNames("J. Crew Group", "J. Crew Group (1947 – 2020) is a retailer.").aliases, []);
    assert.deepStrictEqual(extractLeadNames("J. Foo Company", "John Foo Company, known as J. Foo Company, is a retailer.").aliases, ["John Foo Company"]);
  });
});

describe("names with initials", () => {
  const names = (title, lead, options) => extractLeadNames(title, lead, options).aliases;
  const later = (sentence) => names("Foo", `Foo is a thing. ${sentence}`);

  it("keeps the name after 'known as' whole (JD Vance)", () => {
    const vance = (written) =>
      names("JD Vance", `James David Vance (born James Donald Bowman; August 2, 1984), known as ${written}, is an American politician.`, { kind: "person" });
    assert.deepStrictEqual(vance("J. D. Vance"), ["James David Vance", "James Donald Bowman", "J. D. Vance"]);
    assert.deepStrictEqual(vance("J.D. Vance"), ["James David Vance", "James Donald Bowman", "J.D. Vance"]);
    assert.deepStrictEqual(vance("J. D. Vance or Jay Dee"), ["James David Vance", "James Donald Bowman", "J. D. Vance", "Jay Dee"]);
    // The article's own opening has no such phrase; its aliases stay as they are.
    assert.deepStrictEqual(names("JD Vance", VANCE_EXTRACT, { kind: "person" }), ["James David Vance", "James Donald Bowman"]);
  });

  it("reads initials anywhere in a name, and the names after it", () => {
    assert.deepStrictEqual(names("Foo", "Foo, also known as J. A. Bar, Baz Q. Qux, or J.-P. Quux, was a writer."), ["J. A. Bar", "Baz Q. Qux", "J.-P. Quux"]);
    assert.deepStrictEqual(names("Foo", "Foo, also known as J. van der Bar, was a writer."), ["J. van der Bar"]);
  });

  it("keeps species names and dotted abbreviations whole", () => {
    assert.deepStrictEqual(names("Escherichia coli", "Escherichia coli, also known as E. coli, is a bacterium."), ["E. coli"]);
    assert.deepStrictEqual(names("Foo", "Foo, also known as U.S. Foo or the Bar, is a thing."), ["U.S. Foo", "Bar"]);
    assert.deepStrictEqual(names("Foo", "Foo, also called the U.S., is a thing."), ["U.S."]);
  });

  it("keeps them in a later sentence", () => {
    assert.deepStrictEqual(later("It is also known as J. Crew."), ["J. Crew"]);
    assert.deepStrictEqual(later("It is also known as J. R. R. Bar, J. Crew or Baz. It is big."), ["J. R. R. Bar", "J. Crew", "Baz"]);
    assert.deepStrictEqual(later("It is also known as the John F. Kennedy Center. It is big."), ["John F. Kennedy Center"]);
  });

  it("keeps a real one-letter name, and does not read on into the next sentence", () => {
    assert.deepStrictEqual(names("Twitter", "Twitter, also known as X, is a service."), ["X"]);
    assert.deepStrictEqual(later("It is also known as X. In 2023, the company changed."), ["X"]);
    assert.deepStrictEqual(later("It is also known as X. Elon Musk bought it."), ["X"]);
    assert.deepStrictEqual(later("It is also known as X. Users are many."), ["X"]);
    assert.deepStrictEqual(names("Foo Bar", "Foo Bar (born May 1, 1950) is a singer. Foo Bar is also known as X. Fans are many."), ["X"]);
    assert.deepStrictEqual(later("It is also called vitamin C. It is good."), ["Vitamin C"]);
    assert.deepStrictEqual(later("It is also called vitamin C. Humans, apes, or monkeys cannot make it."), ["Vitamin C"]);
    assert.deepStrictEqual(names("Malcolm Little", "Malcolm Little (born May 19, 1925), also known as Malcolm X. He was a minister."), ["Malcolm X"]);
  });

  it("stays fast on a long run of capitals", () => {
    const started = Date.now();
    later(`It is also known as X. ${"A".repeat(5000)}! ${"A-".repeat(5000)}!`);
    later(`It is also known as X. ${"A. ".repeat(3000)}!`);
    assert.ok(Date.now() - started < 1000);
  });
});

// The wordings below are copied from live articles' lead wikitext (2026-12-28), shortened,
// except where the subject is Foo.
describe("aliases — native names in a footnote on the opening name", () => {
  const cases = [
    ["linked labels with plain names", "'''Johny Srouji'''{{efn|[[Arabic]]: جوني سروجي; [[Hebrew]]: ג'וני סרוג'י; {{IPAc-en|s|ɝː|ˈ|uː|dʒ|iː}} {{respell|sir|oo|jee}}}} (born 1964) is an engineer.", ["جوني سروجي", "ג'וני סרוג'י"]],
    ["{{langx}} with a transliteration", "'''Mary'''{{efn|{{langx|he|מִרְיָם|translit=Mīryām}}; {{langx|syc|ܡܪܝܡ|translit=Maryam}}}} was", ["מִרְיָם", "ܡܪܝܡ"]],
    ["a line break between names", "The '''prime minister of Israel'''{{efn|{{langx|he|רֹאשׁ הַמֶּמְשָׁלָה|Rosh HaMemshala|Head of the Government|engvar=gb}}<br>{{langx|ar|رئيس الحكومة}}}} is", ["רֹאשׁ הַמֶּמְשָׁלָה", "رئيس الحكومة"]],
    ["a footnote all in brackets", "The '''Knesset'''{{efn|({{langx|he|הַכְּנֶסֶת|translit=HaKneset}} {{IPA|he|haˈkneset||knesset.ogg}}, {{lit|gathering}}; {{langx|ar|الكنيست}})}} is", ["הַכְּנֶסֶת", "الكنيست"]],
    ["a font template inside {{langx}}", "'''Muhammad Ali Jinnah'''{{efn|{{langx|ur|{{Nastaliq|محمد علی جناح}}}}; {{IPA|ur|mʊɦəmːəd|}}}} (born) was", ["محمد علی جناح"]],
    ["a font template after a label", "'''Imran Ahmed Khan Niazi'''{{efn|[[Urdu]]: {{nq|عمران احمد خان نیازی}}, {{IPA|ur|ɪmˈɾaːn|pron|small=no}}}} is", ["عمران احمد خان نیازی"]],
    ["{{multiref}}", "'''Ali Hosseini Khamenei'''{{efn|{{multiref |{{langx|pes|{{unq|علی حسینی خامنه‌ای}}|'Ali Hoseyni}}, {{IPA|pes|ʔæˈliː}} |{{langx|az|Əli}}}}}} was", ["علی حسینی خامنه‌ای"]],
    ["a romanisation in brackets", "'''Abdulaziz Al Saud'''{{efn|[[Arabic]]: عَبْدُ الْعَزِيزِ آلِ سُعُود (romanized: ʿAbd al-ʿAzīz Āl Saʿūd)}} (1875) was", ["عَبْدُ الْعَزِيزِ آلِ سُعُود"]],
    ["{{lang-zh}} and a birth name's own footnote", "'''Bruce Lee'''{{efn|{{lang-zh|t=李小龍}}}} (born '''Lee Jun-fan''';{{efn|{{lang-zh|t=李振藩|link=no}}}} 1940) was", ["李小龍", "李振藩"]],
    ["two scripts in one template", "'''Montenegro'''{{efn|{{lang-cnr-Latn-Cyrl|Crna Gora|Црна Гора|separator=\" / \"}}}} is", ["Црна Гора"]],
    ["a link inside the name", "The '''Biblical Magi'''{{efn|{{langx|grc-x-koine|[[wikt:μάγος#Noun|μάγοι]]|mágoi}}; from [[Middle Persian]] {{lang|pal|𐬨}}}} are", ["μάγοι"]],
    ["a bare {{lang}} with its reading and meaning", "the '''fall of al-Andalus'''{{efn|{{lang|ar|سقوط الأندلس}} ''suqūṭ al-Andalus'' 'the fall of [[al-Andalus]]'.<ref>{{cite book|title=كتاب}}</ref>}} was", ["سقوط الأندلس"]],
    ["a grouped <ref>", "'''Seif el-Din el-Zoubi'''<ref group=\"note\">{{langx|ar|سيف الدين الزعبي}}, {{langx|he|סַיִף אֵל־דִּין}}; name</ref> (1913) was", ["سيف الدين الزعبي", "סַיִף אֵל־דִּין"]],
    ["{{refn}}, {{NoteTag}} and {{#tag:ref}}", "'''Foo'''{{refn|group=nb|Arabic: فو}}{{NoteTag|1={{langx|he|פו}}}}{{#tag:ref|{{langx|el|φου}}|group=nb}} is", ["فو", "פו", "φου"]],
    ["a footnote after the parenthesis", "'''Foo''' (born 1964){{efn-ua|{{langx|ar|فو}}}} is", ["فو"]],
    ["direction marks and joiners as entities", "'''Foo'''{{efn|Persian: جلال&zwnj;الدین&rlm;; Hebrew: ג. פו}} is", ["جلال\u200Cالدین", "ג. פו"]]
  ];
  for (const [what, wikitext, expected] of cases) {
    it(`reads ${what}`, () => {
      assert.deepStrictEqual(leadFootnoteNames(wikitext), expected);
    });
  }

  const none = [
    ["an etymology", "referred to as '''[[Afghan (ethnonym)|Afghans]]'''{{efn|From {{langx|fa|افغان}} ({{Transliteration|fa|Afğân}}) or {{langx|xbc|αβγανο}}}} are"],
    ["a name in Latin letters", "'''Denmark'''{{efn|{{langx|da|Danmark}}, {{IPA|da|ˈtænmɑk|pron}}}} is"],
    ["prose about a word", "'''Foo'''{{efn|{{lang|ar|فو}} means \"mouth\"}} is"],
    ["prose that mentions a word", "'''Foo'''{{efn|The Greek word {{lang|el|φου}}, {{lang|el|φους}}}} is"],
    ["Greek letters in a pronunciation", "'''Foo'''{{efn|{{IPA|el|θ}}}} is"],
    ["a source", "'''Foo'''<ref>{{cite web|title=فو}}</ref><ref>Arabic: فو</ref>{{refn|{{cite web|title=فو}}}} is"],
    ["another place named after the verb", "'''Foo''' is a town in '''Bar'''{{efn|{{langx|ar|بار}}}}."],
    ["a footnote inside the parenthesis", "'''Foo''' (born in Haifa{{efn|{{langx|ar|حيفا}}}}) is"],
    ["a footnote in the infobox", "{{Infobox person|name=Foo{{efn|{{langx|ar|فو}}}}}}\n'''Foo''' is"],
    ["a footnote defined elsewhere, or never closed", "'''Foo'''{{efn|name=n}}{{efn|{{langx|ar|فو}} is"]
  ];
  for (const [what, wikitext] of none) {
    it(`does not read ${what}`, () => {
      assert.deepStrictEqual(leadFootnoteNames(wikitext), []);
    });
  }

  it("stops at prose, keeping the names before it", () => {
    assert.deepStrictEqual(
      leadFootnoteNames("'''Jesus'''{{efn|{{langx|grc|Ἰησοῦς}}, romanized: {{transliteration|grc|Iēsoús}}, likely from {{langx|he|יֵשׁוּעַ|Yēšūaʿ}} or {{langx|arc|ישוע}}}} was"),
      ["Ἰησοῦς"]
    );
  });

  it("reads an infobox name inside templates that only set its look", () => {
    assert.deepStrictEqual(nativeNames("{{nobold|{{small|جوني سروجي}}}}"), ["جوني سروجي"]);
    assert.deepStrictEqual(nativeNames("{{nq|عمران خان}}"), ["عمران خان"]);
    // Beside a name already found it is a label, and Latin small print never is a name.
    assert.deepStrictEqual(nativeNames("{{lang|ar|فو}}<br>{{small|عربي}}"), ["فو"]);
    assert.deepStrictEqual(nativeNames("{{small|(Dutch)}}"), []);
    assert.deepStrictEqual(nativeNames("{{IPA|el|θ}}"), []);
  });
});
