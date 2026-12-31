// Other names for a Wikipedia article, read from its opening sentence, so a note can carry
// them as Obsidian `aliases` (AutoBacklink links a note by its file name plus its aliases).
//
// Rule (agreed with the vault owner):
//   * Names spelled out right after the title ("…, also known as X or Y, is …",
//     "…, or X, is …") always become aliases.
//   * Abbreviations in the parenthesis after the title are left out — with one exception:
//     when the parenthesis holds exactly one abbreviation, it is at least three letters,
//     and the article uses it more often than the full name, it is the name people
//     actually use. The note is then titled "ABBR (Full name)" and the full name becomes
//     an alias, because AutoBacklink reads the part before the parentheses, not inside.
//
//   International Criminal Court (ICC)            -> "ICC (International Criminal Court)",
//                                                    alias International Criminal Court
//   Basic oxygen steelmaking (BOS, BOP, BOF, OSM),
//     also known as Linz-Donawitz steelmaking or
//     the oxygen converter process                -> title unchanged, aliases Linz-Donawitz
//                                                    steelmaking, Oxygen converter process
//   Curie temperature (TC), or Curie point        -> title unchanged ("TC" is 2 letters),
//                                                    alias Curie point
//   * Inside that run of names, an abbreviation in parentheses ("(MND)") and an aside set
//     off with dashes or commas ("or—in the United States—X", "or, in the United States, X")
//     are skipped, so the names after them are read too.
//
//   Amyotrophic lateral sclerosis (ALS), also known as motor neuron disease (MND) or—in the
//     United States—Lou Gehrig's disease (LGD), is …
//                                                 -> aliases Motor neuron disease,
//                                                    Lou Gehrig's disease
//   * A later sentence of the opening paragraph that says what the subject is also called
//     ("Alternatively, it is known as X, Y or Z.", "It is also called X.") adds those names
//     too. Parentheses inside that list are dropped (explanations and abbreviations), and
//     so are bare abbreviations, by the same rule as above.
//
//   Stainless steel is an iron-based alloy …. Alternatively, it is known as inox (…),
//     corrosion-resistant steel (CRES), Nirosta (…) or rustless steel.
//                                                 -> aliases Inox, Corrosion-resistant
//                                                    steel, Nirosta, Rustless steel
//
//   * Why a name is used ("to distinguish it from X", "to avoid confusion with X") is not
//     part of the name, and X is not a name of the subject.
//
//   The South Pole, also known as …. It is called the True South Pole to distinguish from
//     the south magnetic pole.                   -> alias True South Pole
//
//   * Company articles (business notes) also keep the full company name and the names it
//     trades under. A legal suffix right after the title ("Breville Group Limited"), a
//     full name before an abbreviation title ("International Business Machines Corporation
//     (IBM)"), "or simply X", "trading as X" and "(doing business as X)" all count, and so
//     do the name above the logo and the trade name in the article's infobox (read by
//     lib/wiki.js for business notes only). Former names and stock tickers are left out.
//
//   Breville Group Limited, or simply Breville, is …
//                                                 -> aliases Breville Group Limited, Breville
//   Meta Platforms, Inc. (doing business as Meta) -> aliases Meta Platforms, Inc., Meta
//
//   * People keep the page title as the note title and get their full name and birth name
//     as aliases: the name the opening sentence starts with, a "born X;" in its parenthesis,
//     and the infobox's birth_name / full_name. Read only when the article's infobox is a
//     person's (it has birth or death fields).
//
//   James David Vance (born James Donald Bowman; August 2, 1984) is …   (title "JD Vance")
//                                                 -> aliases James David Vance, James Donald Bowman
//
//     Without a person's infobox, the name the sentence starts with still counts when the
//     sentence says it is known as the title.
//
//   Paul Buford Price (1932 – 2021), usually known as P. Buford Price, was …
//                                                 -> alias Paul Buford Price
//
//   * A person's note whose title starts with an initial also gets the name without it, when
//     at least two names are left ("J. R. R. Tolkien" gets no bare "Tolkien").
//
//   P. Buford Price                               -> alias Buford Price
//
//   * Countries keep the short title and get the official English name (the infobox's
//     conventional_long_name, or "officially the X" in the opening sentence) and every
//     native-language name in the infobox's native_name, one alias per language.
//
//   Chile, officially the Republic of Chile, is … + native_name {{native name|es|República de Chile}}
//                                                 -> aliases Republic of Chile, República de Chile
//
//   * Any article whose infobox gives a native-language name under its title (a person,
//     a city, a company) gets that name as an alias too, in its own script, with any
//     transliteration the infobox gives beside it. Language codes and labels are dropped.
//
//   Moses + native_name {{nobold|{{lang|he|מֹשֶׁה}}}}           -> alias מֹשֶׁה
//
//   * A name in its own script in the parenthesis after the title, after a language label,
//     is an alias too. Only the words in that script are read; a sign-by-sign reading,
//     romanisation or meaning after it is not. Cuneiform ({{cuneiform|…}}) counts in the
//     infobox as well.
//
//   Ziusudra (Sumerian: 𒍣𒌓𒊒𒁺 ZI.UD.SUD.RA2 "life of long days") of Shuruppak …
//                                                 -> alias 𒍣𒌓𒊒𒁺
//
//   * Names joined by a slash are separate names, and who used them ("by Berossos") is not
//     part of them.
//
//   Larsa (…), also referred to as Larancha/Laranchia by Berossos, was …
//                                                 -> aliases Larancha, Laranchia
//
//   * Names can start with a number or a dot. Other names can also sit in the parenthesis
//     after the title, and a former name counts when it follows a name in use in the same
//     list. A bare number, date or measurement is never an alias.
//
//   7.62×39mm (also called 7.62 Soviet, formerly .30 Russian Short) is …
//                                                 -> aliases 7.62 Soviet, .30 Russian Short
//
//   * The title is found in its opening sentence accents aside, and the opening's accented
//     spelling of it is an alias too. A spelling with fewer accents than the title is not.
//
//   Dibbā (Arabic: دبا) is a coastal region …   (title "Dibba")
//                                                 -> aliases Dibbā, دبا
//
//   * A native name written as plain text beside a template, or put under the title in the
//     infobox's name field, counts too, when it is in another script.
//
//   DP World + native_name موانئ دبي العالمية<br />{{transliteration|ar|…}}
//                                                 -> alias موانئ دبي العالمية (then the transliteration)
//
//   * Other names listed before the verb with no "also known as" ("X, Y, or Z is …") count
//     when the article writes each in bold, as Wikipedia does for a subject's names. Bold
//     only shows in the lead wikitext, so an ordinary list ("Apples, pears, or plums are …")
//     is not read, and neither is a list joined by "and": it names several things.
//
//   Volcanism, vulcanism, volcanicity, or volcanic activity is …   (each name in bold)
//                                                 -> aliases Vulcanism, Volcanicity,
//                                                    Volcanic activity
//
//   * The dot of an initial does not end a name, so a name with initials is kept whole.
//
//   James David Vance (…), known as J. D. Vance, is …   (an opening worded this way)
//                                                 -> alias J. D. Vance
//   Escherichia coli, also known as E. coli, is … -> alias E. coli
//
//   * A name in its own script in a footnote on the opening sentence's bold name counts too.
//     The plain text has no footnotes, so it is read from the lead wikitext (leadFootnoteNames).
//     Pronunciations, romanisations, sources and prose in the footnote are not names.
//
//   '''Johny Srouji'''{{efn|[[Arabic]]: جوني سروجي; [[Hebrew]]: ג'וני סרוג'י; {{IPAc-en|…}}}} (born …
//                                                 -> aliases جوني سروجي, ג'וני סרוג'י
//
// Works on the plain-text extract and the lead wikitext the app already fetches in one request.
// Bold markup is lost in plain text, so the opening sentence's structure is what is read.

const MAX_ALIASES = 6;
// Infobox names (a country's names in each of its languages) are kept in full, up to this.
const MAX_INFOBOX_ALIASES = 16;
const MAX_INFOBOX_ALIAS_WORDS = 12;
const MAX_INFOBOX_ALIAS_CHARS = 100;
const MAX_ALIAS_WORDS = 6;
const MAX_ALIAS_CHARS = 60;
const MIN_TITLE_ABBREVIATION_LETTERS = 3;

// "BOS", "ICC", "TC", "R&D", "U.S." — uppercase-led, at least two capitals, no spaces.
const ABBREVIATION_RE = /^[A-Z][A-Z0-9&.\-]*[A-Z0-9.]$/;

// What introduces spelled-out other names right after the title (and its parentheses).
// Up to two of these can come before "known as": "also informally known as Holland",
// "more commonly called X". "Formerly" is left out: a former name is not a name in use.
const INTRO_ADVERB = "(?:also|otherwise|commonly|sometimes|often|informally|colloquially|popularly|usually|widely|more\\s+commonly)";
const ALT_NAME_INTRO_RE = new RegExp(
  "^\\s*,?\\s*(?:or\\s+(?:simply\\s+|just\\s+)?|" +
    `(?:${INTRO_ADVERB}\\s+){1,2}(?:known\\s+as|called|referred\\s+to\\s+as|termed)\\s+|` +
    "(?:known\\s+as|called)\\s+|(?:trading|doing\\s+business)\\s+as\\s+|d\\/b\\/a\\s+)",
  "i"
);
// "The Netherlands, informally Holland, is …": an informal name with no "known as". Only a
// capitalised name counts, so "…, informally a part of …" is not read as one.
const INFORMAL_NAME_INTRO_RE = /^\s*,\s*(?:also\s+)?(?:informally|colloquially|popularly)\s+(?=\p{Lu})/u;

// A parenthesis after the title (or one part of it, between semicolons) that gives other
// names: "Meta Platforms, Inc. (doing business as Meta)", "7.62×39mm (also called 7.62
// Soviet, formerly .30 Russian Short)", "9×19mm Parabellum (also known as 9mm Luger)".
const PAREN_ALT_NAME_RE = new RegExp(
  `^(?:(?:${INTRO_ADVERB}\\s+){0,2}(?:known\\s+as|called|referred\\s+to\\s+as|termed)|` +
    "doing\\s+business\\s+as|trading\\s+as|d\\/b\\/a|dba)\\s+(.+)$",
  "i"
);

// "also called 7.62 Soviet, formerly .30 Russian Short": a former name that follows a
// name in use, in the same list, is still a name people search by and write. On its own
// ("Meta Platforms, Inc. (formerly Facebook, Inc.)") it is not read: no list starts with it.
// Only "by"/"among" before a lowercase word ("by the Greeks", "among locals") and "after"
// before a possessive ("after its founder") are read this way, so "Death by Chocolate",
// "The Cat in the Hat" and "A Man for All Seasons" stay whole.
const PAREN_QUALIFIER_RE = /\s+(?:(?:by|among)\s+\p{Ll}|after\s+(?:its|his|her|their)\s).*$/u;
// "Originally" and "once" need "known as"/"called"/"named": "originally German" is a description.
const FORMER_PART_RE = /^(?:(?:formerly|previously)\s+(?:(?:known|called|named)\s+(?:as\s+)?)?|(?:originally|once)\s+(?:known\s+as|called|named)\s+)(?=\S)/i;
const FORMER_WORD_RE = /^(?:formerly|previously|originally|once)\s/i;

// Legal-form words that can follow a company's name: "Breville Group Limited",
// "Meta Platforms, Inc.", "Samsung Electronics Co., Ltd.".
const LEGAL_SUFFIX_WORD =
  "(?:Limited|Ltd\\.?|Incorporated|Inc\\.?|Corporation|Corp\\.?|Company|Co\\.|LLC|L\\.L\\.C\\.|LLP|plc|PLC|AG|SE|S\\.A\\.|SA|S\\.p\\.A\\.|SpA|N\\.V\\.|NV|B\\.V\\.|BV|GmbH|KGaA|Pty|Oyj|ASA|AB|K\\.K\\.|Holdings|Group)";
const LEGAL_SUFFIX_RE = new RegExp(`^(?:,?\\s+${LEGAL_SUFFIX_WORD}(?![\\w-]))+`);
// "Inc." alone, left when a list of names is split at the comma before it.
const LEGAL_SUFFIX_ONLY_RE = new RegExp(`^${LEGAL_SUFFIX_WORD}$`);

// Where that run of names ends: the sentence's verb, a full stop, a semicolon, a parenthesis
// or a dash that opens an aside the list does not come back from ("Y—a rare disease").
// The dot of a number is not a full stop: "7.62 Soviet", ".30 Russian Short", ".303 British".
const ALT_NAME_END_RE =
  /,?\s+(?:is|are|was|were|has|have|refers?|describes?|denotes?|means)\b|\.(?!\d)|[;:(]|\s+-\s+|\s*\u2014\s*|\s+\u2013\s+|$/;

// The same for a later sentence ("It is also known as X, Y or Z."), whose verb has come.
const LATER_NAME_END_RE = /\.(?!\d)|[;:!?]|\s+-\s+|\s*\u2014\s*|\s+\u2013\s+|$/;

// Words that open a new sentence. After a lone capital and a dot they show that the dot was
// a full stop: "also called vitamin C. It is …", "also known as X. In 2023, …".
const SENTENCE_OPENER_RE =
  /^(?:It|Its|He|His|She|Her|They|Their|We|This|That|These|Those|There|The|A|An|In|On|At|As|By|For|From|To|With|Under|Since|After|Before|During|Until|While|When|Where|If|Although|Though|However|Because|Some|Many|Most|Both|Each|Other|Another|One|Today|Now|Later|Originally|Initially|Historically|Currently|Born)(?![\p{L}\p{M}.'’-])/u;
// A capitalised word or initials, as a name goes on after an initial: "D.", "R.R.", "Vance".
const NAME_WORD = "(?:(?:\\p{Lu}\\.-?)+|\\p{Lu}[\\p{L}\\p{M}\\p{N}'’&-]*)";
// The rest of a name, up to where a list goes on or its sentence ends. Not up to a verb:
// "X. Users are …" is a new sentence.
const REST_OF_NAME_RE = new RegExp(`^\\s+${NAME_WORD}(?:\\s+${NAME_WORD})*\\s*(?:[,.;:)]|$|(?:or|and)\\s)`, "u");
const REST_OF_SENTENCE_RE = new RegExp(`^\\s+${NAME_WORD}(?:\\s+${NAME_WORD})*\\s*(?:\\.|$|or\\s)`, "u");

// Whether the dot at `dot` belongs to an initial ("J. D. Vance", "E. coli", "U.S. Steel")
// and not to the end of a sentence ("also called vitamin C. Humans …", "also known as X.").
//   later - the run is in a sentence whose verb has already come, so it can end at any dot;
//           before the verb it can't, and a dot after a lone capital is an initial's
function isInitialDot(text, dot, { later = false } = {}) {
  const before = text.slice(0, dot);
  if (!/(?<![\p{L}\p{M}\p{N}])\p{Lu}$/u.test(before)) return false;
  const after = text.slice(dot + 1);
  // "J.D.", "U.S.", "J.-P.": no sentence starts without a space.
  if (/^(?:\p{Lu}|-\p{L})/u.test(after)) return true;
  // "E. coli", "the U.S., is", "J. D. or": a sentence goes on, not a new one.
  if (/^\s*(?:[,;:)]|\p{Ll})/u.test(after)) return true;
  if (!/^\s+\S/.test(after) || SENTENCE_OPENER_RE.test(after.trimStart())) return false;
  if (!later) return true;
  // "J. D. Vance": two initials in a row, at the first and at the second.
  if (/^\s+\p{Lu}\.(?=\s*\p{L}|-)/u.test(after) || /(?<![\p{L}\p{M}\p{N}])\p{Lu}\.\s+\p{Lu}$/u.test(before)) return true;
  // "J. Crew" opens a name; in "vitamin C. Humans, apes, or …" the letter closes one, so
  // there only a name that ends its sentence ("the John F. Kennedy Center.") goes on.
  const opensName = /(?:^|[,\s]or\s+|,\s*)(?:(?:the|a|an)\s+)?(?:\p{Lu}\.[\s-]*)*\p{Lu}$/u.test(before);
  return (opensName ? REST_OF_NAME_RE : REST_OF_SENTENCE_RE).test(after);
}

// The run of names at the start of text, up to the first end that is not an initial's dot.
function nameRun(text, endRe, options) {
  const re = new RegExp(endRe.source, "g");
  let end;
  while ((end = re.exec(text)) !== null) {
    if (end[0] !== "." || !isInitialDot(text, end.index, options)) break;
  }
  const at = end ? end.index : text.length;
  // "the U.S." at the end of a sentence keeps its last dot: it is the abbreviation's too.
  const dotted = end && end[0] === "." && /(?<![\p{L}\p{M}\p{N}])\p{Lu}\.\s?\p{Lu}$/u.test(text.slice(0, at));
  return { run: text.slice(0, dotted ? at + 1 : at), end: end ? end[0] : "" };
}

// An aside set off with dashes inside a list of names: "or—in the United States—Lou Gehrig's
// disease". An em dash, spaced or not, or a spaced en dash (an unspaced en dash joins a
// compound name, "Linz–Donawitz"), around a short lowercase-led phrase.
const DASH_ASIDE_RE = /\s*\u2014\s*(?=\p{Ll})[^\u2014()]{1,60}?\s*\u2014\s*|\s+\u2013\s+(?=\p{Ll})[^\u2013()]{1,60}?\s+\u2013\s+/gu;

function dropDashAsides(text) {
  return String(text || "").replace(DASH_ASIDE_RE, " ");
}

// A parenthesis inside a list of names ("motor neuron disease (MND) or …") holds an
// abbreviation or a note; it is dropped when the list goes on after it, so the names that
// follow are read too. A parenthesis the list does not go on from still ends it.
function dropListParentheses(text) {
  let out = String(text || "");
  let previous;
  do {
    previous = out;
    out = out.replace(/\s*\([^()]*\)(?=\s*(?:,|or\b|and\b))/g, "");
  } while (out !== previous);
  return out;
}

// "Larancha/Laranchia by Berossos and connected with …": right after slashed names,
// whatever follows "by" is who used them, not part of the names. Only read there, so
// "Death by Chocolate" and "Love/Hate Stand by Me" stay whole.
function dropAttribution(part) {
  const text = String(part || "");
  const slashed = /^(\S+(?:\s*\/\s*\S+)+)\s+by\s+\S/.exec(text);
  return slashed ? slashed[1] : text;
}

// A qualifier left between commas in a list of names ("or, in the United States, Lou
// Gehrig's disease") says where a name is used; it is not a name itself, and neither is
// the "or" the commas leave on its own.
const QUALIFIER_PART_RE = /^(?:(?:in|especially|particularly|chiefly|mainly|mostly|primarily)\s|(?:or|and)$)/;

// Why a name is used, right after it: "It is called the True South Pole to distinguish from
// the south magnetic pole". From there on the run is about the other thing, so the names end
// there: whatever a comma or "or" adds after it can belong to that other thing. Lowercase
// words only, so a title with "To" in it stays whole.
const PURPOSE_CLAUSE_RE =
  /(?<=\S)[\s,]+(?:(?:in\s+order\s+|so\s+as\s+)?to\s+(?:(?:better|clearly|further)\s+)?(?:distinguish|differentiate|disambiguate|avoid\s+(?:any\s+)?(?:confusion|ambiguity|confusing))|as\s+(?:opposed\s+to|distinct\s+from|distinguished\s+from))\b[\s\S]*$/;

// A later sentence naming the subject's other names. Only a sentence whose subject is the
// article itself counts: "It/They/This/The <title> is (also) known as / called / …".
const ADVERBS = "(?:also|alternatively|commonly|sometimes|often|otherwise|widely|more\\s+commonly|usually|formerly|informally|colloquially)";
function laterNamesRe(name) {
  const subject = `(?:it|they|this|(?:the${TITLE_SPACE}+)?${titlePattern(name)})`;
  return new RegExp(
    `(?:^|[.!?]\\s+)(?:(?:alternatively|also|commonly|sometimes|often)\\s*,?\\s+)?${subject}${TITLE_SPACE}+` +
      `(?:is|are|was|were|has\\s+been|have\\s+been)\\s+(?:${ADVERBS}\\s+){0,2}` +
      `(?:known\\s+as|referred\\s+to\\s+as|termed|called)\\s+`,
    "gi"
  );
}

// "Volcanism, vulcanism, volcanicity, or volcanic activity is …": a list of names straight
// after the title, ended by the sentence's verb, with "or" before its last name.
const LISTED_NAMES_START_RE = /^\s*,\s*(?=\S)/;
const LISTED_NAMES_VERB_RE = /\b(?:is|are|was|were|refers?|describes?|denotes?|means)\b/;
const LISTED_NAMES_LAST_OR_RE = /(?:^|,|\s)or\s+[^,]+$/;

// "Chile, officially the Republic of Chile, is …" / "…, officially known as …".
const OFFICIAL_NAME_INTRO_RE = /^\s*,?\s*officially\s+(?:known\s+as\s+|called\s+|named\s+)?/i;
const OFFICIAL_NAME_END_RE = /[,;:(]|\s+(?:is|are|was|were)\b|\.(?:\s|$)|$/;

const MONTH_RE = /^(?:January|February|March|April|May|June|July|August|September|October|November|December|c\.|circa|ca\.)$/i;
// Lowercase words a person's name can hold: "Ludwig van Beethoven", "Leonardo da Vinci".
const NAME_PARTICLE_RE = /^(?:de|da|das|do|dos|del|della|der|den|di|du|la|le|van|von|zu|bin|binti|ibn|al|el|y|e|ben|af|ter|ten|of)$/;

// A run of words that reads as a person's name: two to eight words, each capitalised or a
// name particle, no digits. "James David Vance", "Martin Luther King Jr.".
function looksLikePersonName(value) {
  const text = String(value || "").trim();
  if (!text || text.length > MAX_ALIAS_CHARS || /\d/.test(text)) return false;
  const words = text.split(/\s+/);
  if (words.length < 2 || words.length > 8) return false;
  if (/^(?:the|a|an|in|on|at|for|as|this|it)$/i.test(words[0])) return false;
  return words.every((word, i) => {
    if (NAME_PARTICLE_RE.test(word)) return i > 0 && i < words.length - 1;
    return /^[\p{Lu}"“'‘(]/u.test(word);
  });
}

// The full name a person's article opens with: "James David Vance (born …) is …".
function leadPersonName(lead) {
  const match = /^([^(),;:]+?)\s*(?:\(|,|\s+(?:is|was|are|were)\b)/.exec(String(lead || ""));
  if (!match) return "";
  const text = match[1].trim();
  return looksLikePersonName(text) ? text : "";
}

// The full name an article opens with when its title comes after "known as": "Paul Buford
// Price (1932 – 2021), usually known as P. Buford Price, was …" for "P. Buford Price".
// The sentence itself says both are names of the subject, so no person infobox is needed;
// many short biographies have none. before: the opening sentence up to the title.
// Capitalised names only, so "A theory of tides, known as Foo" gives nothing.
const KNOWN_AS_ADVERB = "(?:[a-z]+ly|also|better|best|more|most|often|sometimes|otherwise)";
const NAME_BEFORE_KNOWN_AS_RE = new RegExp(
  `^([^,;:]+?)\\s*,?\\s+(?:${KNOWN_AS_ADVERB}\\s+){0,3}(?:known\\s+(?:${KNOWN_AS_ADVERB}\\s+){0,2}as|called|referred\\s+to\\s+as)\\s+["“'‘]?$`
);
function nameBeforeKnownAs(before) {
  const match = NAME_BEFORE_KNOWN_AS_RE.exec(stripParentheses(before));
  const text = match ? match[1].trim() : "";
  return looksLikePersonName(text) ? text : "";
}

// "P. Buford Price" -> "Buford Price": people are often written without their leading
// initial. At least two names have to be left, so "J. R. R. Tolkien" gives no bare
// "Tolkien"; a particle, an initial or a suffix is not a name ("W. E. B. Du Bois",
// "J. Smith Jr.").
const LEADING_INITIALS_RE = /^(?:\p{Lu}\.[\s-]*)+(?=\S)/u;
const NAME_SUFFIX_RE = /^(?:Jr|Sr|II|III|IV|V)\.?,?$/;
function withoutLeadingInitials(value) {
  const text = String(value || "").trim();
  const short = text.replace(LEADING_INITIALS_RE, "");
  if (short === text || !looksLikePersonName(short)) return "";
  const names = short.split(/\s+/).filter((word) =>
    !NAME_PARTICLE_RE.test(word.toLowerCase()) && !NAME_SUFFIX_RE.test(word) && !/^(?:\p{Lu}\.-?)+$/u.test(word));
  return names.length >= 2 ? short : "";
}

// "born James Donald Bowman; August 2, 1984" -> "James Donald Bowman". A date, a bare
// surname ("née Rodham") or a pronunciation is not a birth name.
function parenBirthName(parenText) {
  for (const segment of String(parenText || "").split(";")) {
    const born = /^\s*(?:born|n[ée]e?)\s+(.+)$/i.exec(segment);
    if (!born) continue;
    const words = [];
    for (const word of born[1].split(",")[0].trim().split(/\s+/)) {
      if (MONTH_RE.test(word) || /\d/.test(word)) break;
      words.push(word);
    }
    const name = words.join(" ");
    if (looksLikePersonName(name)) return name;
  }
  return "";
}

// Drop "(…)" groups, nested ones included: in a list of names they hold explanations
// ("inox (an abbreviation of the French term …)") or abbreviations ("(CRES)").
function stripParentheses(text) {
  let out = String(text || "");
  let previous;
  do {
    previous = out;
    out = out.replace(/\s*\([^()]*\)/g, "");
  } while (out !== previous);
  return out;
}

// Accents and vowel points that a name can be written with or without: combining
// diacritics (Latin, Greek; not Cyrillic, see splitMarks), Hebrew points and cantillation, Arabic harakat.
// Vowel signs of Indic and other scripts are letters, not optional points, and stay.
const OPTIONAL_MARKS_RE = /[\u0300-\u036F\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

// A name's letters with their optional marks split off (decomposed), and how many marks
// there were. A Cyrillic letter keeps its marks: й and ё are letters of their own, not
// и and е with an accent.
function splitMarks(value) {
  let count = 0;
  const bare = String(value || "")
    .normalize("NFD")
    .replace(/(\P{M})(\p{M}+)/gu, (all, base, marks) => {
      if (/[\u0400-\u052F]/.test(base)) return all.normalize("NFC");
      const kept = marks.replace(OPTIONAL_MARKS_RE, () => {
        count += 1;
        return "";
      });
      return base + kept;
    });
  return { bare, count };
}

// "Mōše" -> "mose", "מֹשֶׁה" -> "משה": a name without its accents and vowel points.
function foldName(value) {
  return splitMarks(value).bare.toLowerCase().trim();
}

function markCount(value) {
  return splitMarks(value).count;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Whitespace as an article can write it: a space, a non-breaking or narrow space, or the
// "&nbsp;" entity left in the text.
const TITLE_SPACE = "(?:[\\s\\u00A0\\u2007\\u202F]|&nbsp;)";

// A pattern for the title as its opening sentence writes it. A space in the title matches
// any run of spaces, and next to a digit or a sign a space may be there or not: the
// article "7.62×39mm" opens with "7.62×39&nbsp;mm", "9×19mm Parabellum" with "9×19 mm".
// Between two letters (or a letter and its accent) nothing is added, so "Foo Bar" does not
// match "FooBar", and between two digits neither, so "1984" does not match "19 84".
function titlePattern(value) {
  const chars = [...String(value).trim()];
  let out = "";
  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i];
    if (/\s/.test(char)) {
      if (!/\s/.test(chars[i - 1] || "")) out += `${TITLE_SPACE}+`;
      continue;
    }
    const prev = chars[i - 1];
    const letter = (c) => /[\p{L}\p{M}]/u.test(c);
    const digit = (c) => /\p{N}/u.test(c);
    const joined = (letter(prev || "") && letter(char)) || (digit(prev || "") && digit(char)) || /\p{M}/u.test(char);
    if (prev && !/\s/.test(prev) && !joined) out += `${TITLE_SPACE}*`;
    out += escapeRegExp(char);
  }
  return out;
}

// Text with its optional marks (see OPTIONAL_MARKS_RE) taken off, and for each code unit
// of the result where it came from in the original, so a match found in the folded text
// can be read back in the original: the article "Dibba" opens with "Dibbā".
function foldWithMap(text) {
  const value = String(text || "");
  let folded = "";
  const start = [];
  const end = [];
  const unitRe = /\P{M}\p{M}*|\p{M}+/gu;
  let unit;
  while ((unit = unitRe.exec(value)) !== null) {
    const piece = /^\p{M}/u.test(unit[0])
      ? unit[0].normalize("NFD").replace(OPTIONAL_MARKS_RE, "")
      : splitMarks(unit[0]).bare;
    for (let i = 0; i < piece.length; i += 1) {
      start.push(unit.index);
      end.push(unit.index + unit[0].length);
    }
    folded += piece;
  }
  return { text: folded, start, end };
}

// The title in its opening sentence: { index, 0 } as RegExp.exec gives it, with the text
// as the sentence writes it, and accented true when it was only found accents aside.
// Accents aside, it counts only where the sentence opens with it ("Dibbā (…) is …" for
// "Dibba", also after "The"), so a look-alike word further on ("the state of Pará" for
// "Para") is not taken for it. Otherwise the title is matched as written, anywhere.
// What can't follow the title: another capitalised word ("Dibbā Al-Hisn", "Pará Province")
// or "and" ("Pará and Amapá are …") means the sentence names something else.
const TITLE_NOT_END_RE = new RegExp(`^${TITLE_SPACE}+(?:\\p{Lu}|and\\b)`, "u");
function findTitle(lead, name) {
  const folded = foldWithMap(lead);
  const atStart = new RegExp(`^[\\s"'“‘]*(?:(?:the|a|an)${TITLE_SPACE}+)?(${titlePattern(splitMarks(name).bare)})(?![\\p{L}\\p{N}\\p{M}_-])`, "iu").exec(folded.text);
  if (atStart && atStart[1]) {
    const first = atStart[0].length - atStart[1].length;
    const last = atStart[0].length - 1;
    // Not partway through a letter that folding split (a Hangul syllable into its jamo).
    const whole = folded.end[last] !== folded.end[last + 1] && folded.start[first] !== folded.start[first - 1];
    const from = folded.start[first];
    const to = folded.end[last];
    // And the name has to end there: "Pará Province was a state" names something longer.
    if (whole && !TITLE_NOT_END_RE.test(lead.slice(to))) return { index: from, 0: lead.slice(from, to), accented: true };
  }
  return new RegExp(`(?<![\\w-])${titlePattern(name)}(?![\\w-])`, "i").exec(lead);
}

// "Mercury (planet)" is written "Mercury" in its own opening sentence.
function bareTitle(title) {
  return String(title || "").replace(/\s*\([^()]*\)\s*$/, "").trim();
}

function isAbbreviation(value) {
  const text = String(value || "").trim();
  if (!ABBREVIATION_RE.test(text)) return false;
  return (text.match(/[A-Z]/g) || []).length >= 2;
}

function letterCount(value) {
  return (String(value || "").match(/[A-Za-z]/g) || []).length;
}

// The opening paragraph: the first non-empty line that is not a "== Heading ==".
function leadParagraph(extract) {
  for (const line of String(extract || "").split("\n")) {
    const text = line.trim();
    if (text && !/^={2,6}.*={2,6}$/.test(text)) return text;
  }
  return "";
}

// "Larancha/Laranchia" and "Bruxelles / Brussel" are two names. A slash between numbers
// ("2001/02", "1990s/2000s"), in an address ("http://…"), or unspaced between words that
// are not two spellings of one name ("Fate/Zero", "AC/DC", "A/S", "and/or") is part of
// one name.
function splitOnSlashes(text) {
  const value = String(text || "");
  if (!value.includes("/") || /:\/\/|www\./i.test(value)) return [value];
  const parts = [];
  let current = "";
  const re = /\s*\/\s*/g;
  let last = 0;
  let m;
  while ((m = re.exec(value)) !== null) {
    const before = value.slice(last, m.index);
    const left = current + before;
    const rightRest = value.slice(m.index + m[0].length);
    const leftWord = (/(\S+)$/.exec(left) || ["", ""])[1];
    const rightWord = (/^(\S+)/.exec(rightRest) || ["", ""])[1];
    const spaced = m[0].trim() !== m[0];
    // A spaced slash ("Bruxelles / Brussel") always parts two names, unless it sits
    // between numbers. An unspaced one only parts two spellings of one name: the same
    // first two letters ("Larancha/Laranchia", "Ur/Urim", "Київ/Киев", accents aside),
    // or two scripts ("משה/موسى"). "Fate/Zero", "Face/Off", "AC/DC", "A/S", "and/or"
    // and "Fate/stay night" stay whole.
    const bare = (w) =>
      foldName(w.replace(/[^\p{L}\p{N}]/gu, ""))
        .replace(/ł/g, "l").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ß/g, "ss");
    const scriptOf = (w) => {
      const letter = /\p{L}/u.exec(w);
      if (!letter) return "";
      for (const script of ["Latin", "Greek", "Cyrillic", "Hebrew", "Arabic", "Han", "Hiragana", "Katakana", "Hangul", "Thai", "Devanagari"]) {
        if (new RegExp(`\\p{sc=${script}}`, "u").test(letter[0])) return script;
      }
      return "other";
    };
    const allCapitals = (w) => /\p{Lu}/u.test(w) && !/\p{Ll}/u.test(w);
    const lowercaseLed = (w) => /^[^\p{L}]*\p{Ll}/u.test(w);
    const spellings = (a, b) => {
      // "Windows/386": a number is not a second spelling.
      if (!scriptOf(a) || !scriptOf(b)) return false;
      if (allCapitals(a) || allCapitals(b) || lowercaseLed(a) || lowercaseLed(b)) return false;
      const x = bare(a);
      const y = bare(b);
      if (x.length < 2 || y.length < 2) return false;
      if (scriptOf(a) !== scriptOf(b)) return true;
      if (/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Thai}]/u.test(a + b)) return false;
      return x.slice(0, 2) === y.slice(0, 2);
    };
    const keep =
      !leftWord || !rightWord ||
      (/\d/.test(leftWord) && /\d/.test(rightWord)) ||
      (!spaced && !spellings(leftWord, rightWord));
    if (keep) {
      current = left + m[0];
    } else {
      parts.push(left);
      current = "";
    }
    last = m.index + m[0].length;
  }
  parts.push(current + value.slice(last));
  return parts.map((part) => part.trim()).filter(Boolean);
}

function splitNameList(text) {
  return String(text || "")
    .split(/\s*,\s*(?:or\s+|and\s+)?|\s+or\s+/i)
    .map(dropAttribution)
    .flatMap(splitOnSlashes)
    .map((part) => part.trim())
    .filter(Boolean);
}

// A time qualifier the sentence puts after a name: "known as Mother Jones from 1897
// onwards", "… since the 1990s", "… in the late 19th century", "… (c. 1850–1900)". It says
// when the name was used; it is not part of it. Only a lowercase preposition before a date
// counts, and a number alone is never one, so "Apollo 11", "Boeing 737-800", "Blink-182",
// "Class of 1984" and titles like "See You Later" stay whole.
const MONTH_WORD =
  "(?:January|February|March|April|May|June|July|August|September|October|November|December|" +
  "Jan\\.|Feb\\.|Mar\\.|Apr\\.|Jun\\.|Jul\\.|Aug\\.|Sept?\\.|Oct\\.|Nov\\.|Dec\\.)";
const ERA = "(?:\\s*(?:AD|BC|BCE|CE)\\b|\\s*(?:A\\.D\\.|B\\.C\\.|B\\.C\\.E\\.|C\\.E\\.))";
const YEAR = "\\d{3,4}";
// A point in time that can only be a date: "c. 1850", "November 30, 1930", "the 1890s",
// "79 AD", "the late 19th century".
const DATE_POINT =
  "(?:the\\s+)?(?:(?:early|mid|late)[\\s-]+)?(?:" +
    `(?:c\\.|ca\\.|circa)\\s*\\d{1,4}(?:'?s)?${ERA}?|` +
    `${MONTH_WORD}\\s+(?:\\d{1,2},?\\s+)?${YEAR}${ERA}?|` +
    `${YEAR}'?s${ERA}?|` +
    `\\d{1,4}${ERA}|(?:AD|A\\.D\\.)\\s+\\d{1,4}|` +
    `\\d{1,2}(?:st|nd|rd|th)\\s+(?:century|centuries|millennium)${ERA}?` +
  ")";
const POINT = `(?:${DATE_POINT}|${YEAR}${ERA}?)`;
// An open span ("1897–") only with the dash right after the year, so a dash that opens an
// aside ("Windows 2000 — or NT 5.0 —") is not read as one.
const SPAN_TAIL = `(?:\\s*[\\u2013\\u2014-]\\s*${POINT}|[\\u2013\\u2014-](?![A-Za-z0-9])|\\s+(?:to|until|till|and)\\s+${POINT})`;
// "since", "until" only say when; after "from", "in", "after", "by" … a bare year can be
// part of a name ("Postcards from 1999", "Murder in 1999", "Life after 2000"), so those need
// a date, a span, or "onwards" ("from 1897 onwards").
const TIME_ONLY_PREPOSITION = "(?:since|until|till|up\\s+to|starting\\s+(?:in|from)|beginning\\s+in)";
const OTHER_PREPOSITION = "(?:from|after|before|by|in|during|around|about|circa|between|through|throughout)";
const ONWARDS = "\\s+(?:on|onwards?|forwards?|and\\s+(?:later|after|beyond))";
const TIME_PHRASE =
  `(?:${TIME_ONLY_PREPOSITION}\\s+${POINT}${SPAN_TAIL}?|` +
  `${OTHER_PREPOSITION}\\s+(?:${DATE_POINT}${SPAN_TAIL}?|${YEAR}${ERA}?(?:${SPAN_TAIL}|(?=${ONWARDS}))))` +
  `(?:${ONWARDS})?`;
// In parentheses, or before a name ("from 1897 Mother Jones"), any of them with a bare year
// is a date: "Bar (from 1897)".
const ANY_TIME_PHRASE = `(?:${TIME_ONLY_PREPOSITION}|${OTHER_PREPOSITION})\\s+${POINT}${SPAN_TAIL}?(?:${ONWARDS})?`;
const PAREN_TIME_PHRASE = `\\(\\s*${ANY_TIME_PHRASE}\\s*\\)`;
// A bare span of years after a name: "… 1897–1930", "(c. 1850–1900)", "(1897)".
const BARE_SPAN =
  `(?:\\(\\s*(?:(?:c\\.|ca\\.|circa)\\s*)?${YEAR}${ERA}?(?:\\s*[\\u2013\\u2014-]\\s*(?:\\d{2,4})?)?\\s*\\)|` +
  `(?:(?:c\\.|ca\\.)\\s*)?${YEAR}(?:\\s*[\\u2013\\u2014]\\s*\\d{2,4}|-\\d{4}))`;
const TRAILING_TIME_RE = new RegExp(
  `(?:,?\\s+\\(?${TIME_PHRASE}\\)?|\\s+${PAREN_TIME_PHRASE}|\\s+${BARE_SPAN}` +
    // A word that only says when: "… onwards", "… later on", "… at the time".
    "|,?\\s+(?:onwards?|later(?:\\s+on)?|thereafter|afterwards|at\\s+the\\s+time|at\\s+first|initially))\\s*$"
);
// "later Mother Jones", "from 1897 Mother Jones": when, before a capitalised name.
const LEADING_TIME_RE = new RegExp(
  `^(?:(?:and|or)\\s+)?(?:(?:later|subsequently|eventually|afterwards|thereafter|then)|${ANY_TIME_PHRASE})` +
    "\\s*,?\\s+(?:(?:known|called)\\s+)?(?:as\\s+)?(?:(?:the|a|an)\\s+)?(?=\\p{Lu}|\\p{Lo})",
  "u"
);
// The same phrases inside a run of names, before the run is cut at full stops and dashes
// and split at commas, so "Bar from c. 1850", "Bar from November 30, 1930, or Baz" and
// "Bar 1897 – 1930" lose the whole date, not a piece of it.
const RUN_TIME_RE = new RegExp(
  `(?<=[\\p{L}\\p{N}.'’)])(?:,?\\s+\\(?${TIME_PHRASE}\\)?|\\s+${PAREN_TIME_PHRASE}|\\s+${BARE_SPAN})` +
    // A date that ends a sentence with its own full stop: "… until 300 B.C. It is …".
    "(?:(?=\\s*(?:[,;:)]|\\.(?:\\s|$)|$|\\s+(?:or|and|is|are|was|were|has|have)\\b))|(?<=\\.)(?=\\s|$))",
  "gu"
);

function dropRunTimeQualifiers(text) {
  return String(text || "").replace(RUN_TIME_RE, (match, offset, whole) => {
    // A date whose own full stop ended the sentence leaves that full stop behind.
    const after = whole.slice(offset + match.length);
    const listGoesOn = /^\s*(?:[,;:)]|$|(?:or|and|is|are|was|were|has|have)\b)/.test(after);
    return match.endsWith(".") && !listGoesOn ? "." : "";
  });
}

function dropTimeQualifiers(value) {
  let text = String(value || "").trim().replace(LEADING_TIME_RE, "");
  let previous;
  do {
    previous = text;
    const match = TRAILING_TIME_RE.exec(text);
    // Something has to be left: "Since 1999" on its own is a name, not a qualifier.
    if (match && match.index > 0) text = text.slice(0, match.index).trim();
  } while (text !== previous);
  return text;
}

// Life dates in the parenthesis after a name: "(born May 1, 1950)", "(January 1, 1895 –
// May 2, 1972)". They tell a person's article that has no infobox. Years alone do not: a
// company or a museum can have those.
const LIFE_DATES_RE = new RegExp(
  `^\\s*(?:born\\s|(?:c\\.\\s*)?(?:${MONTH_WORD}\\s+(?:\\d{1,2},?\\s+)?|\\d{1,2}\\s+${MONTH_WORD}\\s+)\\d{4}\\s*[\\u2013\\u2014-])`
);
function hasLifeDates(rest) {
  const paren = /^\s*\(([^()]*)\)/.exec(rest);
  return Boolean(paren) && paren[1].split(";").some((segment) => LIFE_DATES_RE.test(segment));
}

// Is an article about a person, going by its opening words alone? The first parentheses hold
// the life dates, after a pronunciation at the most.
function opensWithLifeDates(extract) {
  const parens = String(extract || "").slice(0, 600).match(/\([^()]*\)/g) || [];
  return parens.slice(0, 2).some(hasLifeDates);
}

// A bare number with at most an ordinal, an era, or a unit set off by a space after it.
// Units in lowercase only, so "3M" and "5G" stay names; a unit written onto the number
// ("9mm", "20mm") is what a calibre is called, and stays a name too.
const NOT_A_NAME_RE = new RegExp(
  "^(?:(?:[cC]\\.|[cC]a\\.|[cC]irca)\\s*)?[\\d.,]*\\d[\\d.,]*(?:\\s*[\\u2013\\u2014/-]\\s*[\\d.,]*\\d[\\d.,]*)?" +
    "(?:'?s|st|nd|rd|th|%|\\s*(?:AD|BC|BCE|CE|A\\.D\\.|B\\.C\\.)|" +
    "\\s+(?:mm|cm|m|km|in|in\\.|inch|inches|ft|feet|yd|yards?|kg|g|lb|lbs|oz|gr|grains?|mph|km\\/h))?\\.?$"
);
// A month with a year is a date; a month with a day alone can be a name ("September 11",
// "May 68").
const DATE_ONLY_RE = new RegExp(
  `^(?:(?:early|mid|late)[\\s-]+)?(?:${MONTH_WORD}\\s+(?:\\d{1,2},?\\s+)?\\d{3,4}|\\d{1,2}\\s+${MONTH_WORD}\\s+\\d{3,4}|` +
    `\\d{1,2}(?:st|nd|rd|th)\\s+(?:century|centuries|millennium))${ERA}?$`,
  "i"
);

function isNumberOrDate(text) {
  return NOT_A_NAME_RE.test(text) || DATE_ONLY_RE.test(text);
}

// infobox: a name read from an infobox field. Those are names by construction, so they may
// be longer ("United Kingdom of Great Britain and Northern Ireland") and in any script.
// Direction marks Wikipedia puts after a right-to-left name ("מֹשֶׁה\u200E"). Joiners
// (U+200C, U+200D) are part of Persian and Indic spellings and stay.
const BIDI_MARK_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

// native: a name read in its own script from the opening sentence ("Sumerian: 𒍣𒌓𒊒𒁺"); any
// script is kept, at the opening sentence's lengths.
function cleanAlias(value, { infobox = false, native = false } = {}) {
  const unquote = (v) => v.replace(/^["'“‘]+|["'”’]+$/g, "").trim();
  let text = unquote(String(value || "").replace(BIDI_MARK_RE, "")).replace(/^(?:the|a|an)\s+/i, "");
  text = unquote(dropTimeQualifiers(text));
  if (!text) return "";
  // Notes are titled in sentence case ("Oxygen converter process"), so aliases are too.
  // Not in Georgian: a name in capitals (Mtavruli) is not the way it is written.
  if (!/^\p{sc=Georgian}/u.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }
  // Counted in characters, not UTF-16 units: a cuneiform sign is two units.
  if ([...text].length > (infobox ? MAX_INFOBOX_ALIAS_CHARS : MAX_ALIAS_CHARS)) return "";
  if (text.split(/\s+/).length > (infobox ? MAX_INFOBOX_ALIAS_WORDS : MAX_ALIAS_WORDS)) return "";
  if (!(infobox || native ? /\p{L}/u : /[A-Za-zÀ-ɏ]/).test(text)) return "";
  // A number, a date or a measurement is not a name, even with letters in it: "1940s",
  // "March 1944", "the 19th century", "7.62 mm", "9mm". A name that starts with a number
  // keeps it: "7.62 Soviet", ".30 Russian Short", "9mm Parabellum", "Apollo 11".
  if (isNumberOrDate(text)) return "";
  // A clause, not a name: "also known as a thing that is made …" stops at "is" and leaves
  // "thing that". Real other names do not contain these words.
  if (/\b(?:that|which|who|whose|where|when)\b/i.test(text)) return "";
  return text;
}

// pattern: the needle is already a pattern (titlePattern), not text to escape.
function countWord(haystack, needle, flags, { pattern = false } = {}) {
  if (!needle) return 0;
  const re = new RegExp(`(?<![\\w-])${pattern ? needle : escapeRegExp(needle)}(?![\\w-])`, flags);
  return (String(haystack || "").match(re) || []).length;
}

// The title as the lead wrote it, with its spaces made plain ("Foo&nbsp;Bar" -> "Foo Bar").
function plainSpaces(text) {
  return String(text || "").replace(new RegExp(`${TITLE_SPACE}+`, "g"), " ");
}

// Read the opening sentence and return { noteTitle, aliases }.
//   title   - the article title as Wikipedia resolved it
//   extract - the plain-text article extract (exsectionformat=wiki)
//   options.extraNames   - names found elsewhere (a company's infobox); they come first
//   options.kind         - "person" or "country" when the article's infobox says so
//   options.infoboxNames - names from the article's infobox (see readInfoboxAliases): a
//                          country's come first; a person's, and the native names of any
//                          other infobox, follow the names in the opening sentence
//   options.boldNames    - the names the lead wikitext writes in bold (leadBoldNames)
//   options.footnoteNames - names in their own script from the footnotes on those bold
//                          names (leadFootnoteNames); they come last
function extractLeadNames(title, rawExtract, options = {}) {
  // Composed, so an accent written as a separate mark ("Dibba\u0304") reads as "Dibbā"
  // everywhere below. Wikipedia's own text is already composed.
  const extract = String(rawExtract || "").normalize("NFC");
  const articleTitle = String(title || "").trim();
  const result = { noteTitle: articleTitle, aliases: [] };
  const name = bareTitle(articleTitle).normalize("NFC");
  if (!name) return result;
  const kind = options.kind === "person" || options.kind === "country" ? options.kind : "";
  const boldNames = new Set(
    (Array.isArray(options.boldNames) ? options.boldNames : []).map((value) => foldName(value)).filter(Boolean)
  );

  // Each entry remembers whether it came from the infobox: opening-sentence names are
  // capped at MAX_ALIASES, infobox names (up to MAX_INFOBOX_ALIASES) come on top of that.
  const aliases = [];
  let infoboxCount = 0;
  const seen = new Set([name.toLowerCase(), articleTitle.toLowerCase()]);
  // An infobox name that only drops the accents or vowel points of a name already kept
  // (unpointed משה beside מֹשֶׁה, "Mose" beside "Mōse") adds nothing. One that adds them
  // ("Montréal" for the title "Montreal") is a spelling of its own and is kept.
  const folded = new Map();
  for (const value of [name, articleTitle]) {
    const key = foldName(value);
    folded.set(key, Math.max(folded.get(key) ?? 0, markCount(value)));
  }
  // The infobox's spellings, so an opening-sentence name read before them ("Moshe")
  // gives way to the infobox's fuller one ("Mōshe").
  const deferred = [];
  const infoboxMarks = new Map();
  // Keyed by the cleaned name: "Bár (from 1897)" is the spelling "Bár".
  const infoboxKey = (value) => foldName(cleanAlias(value, { infobox: true }) || value);
  for (const value of Array.isArray(options.infoboxNames) ? options.infoboxNames : []) {
    const key = infoboxKey(value);
    infoboxMarks.set(key, Math.max(infoboxMarks.get(key) ?? 0, markCount(value)));
  }
  // "Ziusudra (Sumerian: 𒍣𒌓𒊒𒁺 ZI.UD.SUD.RA₂ …)": names in their own script from the
  // parenthesis after the title. Added after the infobox's, so a fuller infobox spelling
  // wins, and counted with the infobox's names (up to MAX_INFOBOX_ALIASES), not the English ones.
  const leadNative = [];
  const add = (value, { infobox = false, native = false } = {}) => {
    if ((infobox || native) && infoboxCount >= MAX_INFOBOX_ALIASES) return;
    const alias = cleanAlias(value, { infobox, native });
    if (!alias || seen.has(alias.toLowerCase())) return;
    const key = foldName(alias);
    // Any name that only drops accents from one already kept ("Cote d'Ivoire" beside
    // "Côte d'Ivoire").
    if (folded.has(key) && markCount(alias) < folded.get(key)) return;
    if (!infobox && infoboxMarks.has(key) && markCount(alias) < infoboxMarks.get(key)) {
      // Kept back for now; added after the infobox names if no fuller spelling made it.
      deferred.push({ value, native });
      return;
    }
    if (infobox && folded.has(key) && markCount(alias) <= folded.get(key)) return;
    seen.add(alias.toLowerCase());
    folded.set(key, Math.max(folded.get(key) ?? 0, markCount(alias)));
    aliases.push({ alias, infobox, native });
    if (infobox || native) infoboxCount += 1;
  };
  // A list of names after "also known as" / "also called": qualifiers between commas are
  // skipped, and a former name after a name in use ("X, formerly Y") counts.
  // In a parenthesis, who uses a name or where ("called Bar by the Greeks", "also known as
  // Bar in the US") is not part of it.
  const addNameList = (run, keep = () => true, { paren = false } = {}) => {
    splitNameList(String(run || "").replace(PURPOSE_CLAUSE_RE, "")).forEach((part, i) => {
      let name = part;
      if (i > 0) {
        // "…, or simply 9mm"
        name = name.replace(/^(?:simply|just)\s+/i, "");
        if (FORMER_PART_RE.test(name)) {
          name = name.replace(FORMER_PART_RE, "");
          // "formerly a fishing village", "formerly the capital of Baz": a description, not
          // a name. "formerly the Imperial Bank" is one.
          if (!/^(?:(?:the|a|an)\s+)?[\p{Lu}\p{N}.]/u.test(name)) return;
        } else if (FORMER_WORD_RE.test(name)) {
          // "originally German", "once the capital of Baz"
          return;
        }
        // "Facebook, Inc." split at its comma leaves "Inc." on its own.
        if (LEGAL_SUFFIX_ONLY_RE.test(name) && run.includes(`, ${part}`)) return;
      }
      if (paren) {
        name = name.replace(PAREN_QUALIFIER_RE, "");
        // "(known as the capital of Baz)": a description, not a name.
        if (/^(?:(?:the|a|an)\s+\p{Ll}|\p{Ll}[^\p{Lu}]*$)/u.test(name)) return;
      }
      if (QUALIFIER_PART_RE.test(name) || FORMER_PART_RE.test(name) || FORMER_WORD_RE.test(name) || !keep(name)) return;
      add(name);
    });
  };
  // Of infobox names that differ only by accents or points, the fullest is kept, in
  // whichever order the infobox lists them.
  const addInfoboxNames = () => {
    const values = Array.isArray(options.infoboxNames) ? options.infoboxNames : [];
    // Spellings of one name, fullest first; the next is tried only if the fuller one
    // could not be kept (too long, say).
    const groups = new Map();
    for (const value of values) {
      const key = infoboxKey(value);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(value);
    }
    for (const spellings of groups.values()) {
      const ordered = [...spellings].sort((a, b) => markCount(b) - markCount(a));
      for (const value of ordered) {
        const before = aliases.length;
        add(value, { infobox: true });
        if (aliases.length > before) break;
        // Already kept elsewhere (the title, a lead name): the group is done.
        if (seen.has((cleanAlias(value, { infobox: true }) || String(value).trim()).toLowerCase())) break;
      }
    }
  };
  // A person's names, and the native names of any other infobox, follow the opening
  // sentence's; a country's come first (below).
  const finish = () => {
    if (kind !== "country") addInfoboxNames();
    for (const native of leadNative) add(native, { native: true });
    for (const native of Array.isArray(options.footnoteNames) ? options.footnoteNames : []) add(native, { native: true });
    for (const { value, native } of deferred) {
      infoboxMarks.delete(foldName(cleanAlias(value, { native }) || value));
      add(value, { native });
    }
    let leadCount = 0;
    result.aliases = aliases
      .filter((entry) => entry.infobox || entry.native || (leadCount += 1) <= MAX_ALIASES)
      .map((entry) => entry.alias);
    return result;
  };

  for (const extra of Array.isArray(options.extraNames) ? options.extraNames : []) add(extra);
  if (kind === "country") addInfoboxNames();

  const lead = leadParagraph(extract);
  if (!lead) return finish();

  // A person's article opens with their full name, which is often not the page title:
  // "James David Vance (born …)" for "JD Vance". That name is the anchor for the rest.
  const personName = kind === "person" ? leadPersonName(lead) : "";
  let match;
  if (personName) {
    add(personName);
    add(withoutLeadingInitials(name));
    match = { index: 0, 0: personName };
  } else {
    match = findTitle(lead, name);
    // Not when the title is only the start of a longer name ("known as Foo Junior").
    const after = match ? lead.slice(match.index + match[0].length) : "";
    let fullName = "";
    if (match && !TITLE_NOT_END_RE.test(after)) {
      fullName = nameBeforeKnownAs(lead.slice(0, match.index));
      add(fullName);
    }
    // Only for a person: "J. Crew Group" and "J. Paul Getty Museum" keep their initial.
    // Without an infobox, life dates or a full name with the same surname tell one.
    const surname = (/(\S+)$/.exec(name) || ["", ""])[1];
    const sameSurname = fullName.endsWith(` ${surname}`) && !LEGAL_SUFFIX_ONLY_RE.test(surname);
    if (kind === "person" || (!kind && (sameSurname || hasLifeDates(after)))) add(withoutLeadingInitials(name));
  }
  if (!match) return finish();
  // "Dibbā (Arabic: دبا) is …" for the article "Dibba": the opening sentence spells the
  // title with accents the page title leaves off, and that spelling is a name too.
  // A title that starts with "The" or "A" keeps it, and an alias would lose it ("A Coruña").
  if (!personName && match.accented && !/^(?:the|a|an)\s/i.test(name)) {
    const written = plainSpaces(match[0]).trim().normalize("NFC");
    // Only accents may differ, and the case of the first letter: "CAFÉ" for "Cafe" is not
    // a spelling of its own.
    const sentenceCase = (value) => value.charAt(0).toUpperCase() + value.slice(1);
    const title = name.normalize("NFC");
    if (written !== title && sentenceCase(splitMarks(written).bare) === sentenceCase(splitMarks(title).bare)) add(written);
  }
  // "Dibbā&nbsp;(Arabic: …)": a space entity after the title is a plain space.
  let rest = lead.slice(match.index + match[0].length).replace(new RegExp(`^${TITLE_SPACE}+`), " ");

  // "International Business Machines Corporation (IBM) is …" for the article "IBM": the
  // full name written before the title's parenthesis is a name of the subject too.
  const before = lead.slice(0, match.index);
  const fullNameBefore = /^(.+?)\s*\(\s*$/.exec(before);
  // No comma or full stop: "In chemistry, sodium chloride (salt)" is not a name.
  if (fullNameBefore && !/[().,!?;:]/.test(fullNameBefore[1])) {
    const close = rest.indexOf(")");
    if (close !== -1) {
      add(fullNameBefore[1]);
      rest = rest.slice(close + 1);
    }
  }

  // "Breville Group Limited" for the article "Breville Group": the title plus its legal
  // form is the company's full name.
  const suffix = LEGAL_SUFFIX_RE.exec(rest);
  if (suffix) {
    add(plainSpaces(lead.slice(match.index, match.index + match[0].length)) + suffix[0]);
    rest = rest.slice(suffix[0].length);
  }

  // Up to two parentheses straight after the title: a pronunciation or a date can come
  // before the abbreviations. Only items that look like abbreviations are kept, plus a
  // name the company trades as ("(doing business as Meta)").
  const abbreviations = [];
  for (let i = 0; i < 2; i += 1) {
    const paren = /^\s*\(([^()]*)\)/.exec(rest);
    if (!paren) break;
    const segments = paren[1].split(";");
    const altNames = segments.map((segment) => PAREN_ALT_NAME_RE.exec(segment.trim()));
    const birthName = kind === "person" ? parenBirthName(paren[1]) : "";
    // With other names in it, the parenthesis' other parts can still hold the abbreviation
    // ("FBB; also known as Qux"); without, it is read whole, as before.
    const abbreviationText = altNames.some(Boolean)
      ? segments.filter((segment, i) => !altNames[i]).join(", ")
      : paren[1];
    if (birthName) {
      add(birthName);
    } else {
      for (const alt of altNames) if (alt) addNameList(dropRunTimeQualifiers(alt[1]), undefined, { paren: true });
      for (const item of splitNameList(abbreviationText)) {
        if (isAbbreviation(item) && !abbreviations.includes(item)) abbreviations.push(item);
      }
    }
    for (const native of leadNativeNames(paren[1])) leadNative.push(native);
    rest = rest.slice(paren[0].length);
  }

  // "Chile, officially the Republic of Chile, is …": a country's official name.
  const official = kind === "country" ? OFFICIAL_NAME_INTRO_RE.exec(rest) : null;
  if (official) {
    const tail = rest.slice(official[0].length);
    const end = OFFICIAL_NAME_END_RE.exec(tail);
    const run = tail.slice(0, end.index);
    add(run);
    rest = tail.slice(run.length);
  }

  const intro = ALT_NAME_INTRO_RE.exec(rest) || INFORMAL_NAME_INTRO_RE.exec(rest);
  if (intro) {
    // The title itself can come first ("Paul Buford Price, usually known as P. Buford
    // Price, was …"). It is no alias.
    const names = rest.slice(intro[0].length).replace(
      new RegExp(`^${titlePattern(name)}(?=\\s*(?:[,.;:)]|$)|\\s+(?:or|is|are|was|were)\\b)`, "i"),
      ""
    );
    const tail = dropListParentheses(dropDashAsides(dropRunTimeQualifiers(names)));
    addNameList(nameRun(tail, ALT_NAME_END_RE).run);
  } else if (boldNames.size) {
    // "Volcanism, vulcanism, volcanicity, or volcanic activity is …": names listed before
    // the verb with nothing to introduce them. Only names the article writes in bold are
    // read, and only from a list that reaches the verb with "or" before its last name.
    const start = LISTED_NAMES_START_RE.exec(rest);
    if (start) {
      const tail = dropListParentheses(dropRunTimeQualifiers(rest.slice(start[0].length)));
      const { run, end } = nameRun(tail, ALT_NAME_END_RE);
      if (run && LISTED_NAMES_VERB_RE.test(end) && LISTED_NAMES_LAST_OR_RE.test(run)) {
        addNameList(run, (part) => boldNames.has(foldName(part)));
      }
    }
  }

  // Later sentences of the opening paragraph: "Alternatively, it is known as X, Y or Z."
  // Also with the spelling the opening gave the title: "Dibbā is also known as …" for
  // "Dibba". Other accented look-alikes are not read.
  const spellings = [name];
  const writtenTitle = plainSpaces(match[0]).trim();
  // Case aside: the patterns already ignore it, and a second one would count it twice.
  if (match.accented && writtenTitle.toLowerCase() !== name.toLowerCase()) spellings.push(writtenTitle);
  for (const spelling of spellings) {
    const laterRe = laterNamesRe(spelling);
    let later;
    while ((later = laterRe.exec(lead)) !== null) {
      const tail = dropDashAsides(stripParentheses(dropRunTimeQualifiers(lead.slice(later.index + later[0].length))));
      // "known as a hub for trade" describes the subject; a name takes no lowercase
      // "a"/"an". A capitalised "An Inconvenient Truth" is a title and is kept.
      addNameList(nameRun(tail, LATER_NAME_END_RE, { later: true }).run, (part) => !/^(?:a|an)\s/.test(part) && !isAbbreviation(part));
    }
  }

  // The one abbreviation people actually use becomes the note title. A person's or a
  // country's note keeps its page title.
  if (!kind && abbreviations.length === 1 && !/[()]/.test(articleTitle)) {
    const abbreviation = abbreviations[0];
    const abbreviationUses = countWord(extract, abbreviation, "g");
    // The opening's accented spelling is a use of the title too ("Dibbā" for "Dibba").
    const fullNameUses = spellings.reduce((sum, spelling) => sum + countWord(extract, titlePattern(spelling), "gi", { pattern: true }), 0);
    if (letterCount(abbreviation) >= MIN_TITLE_ABBREVIATION_LETTERS && abbreviationUses > fullNameUses) {
      result.noteTitle = `${abbreviation} (${articleTitle})`;
      aliases.unshift({ alias: articleTitle, infobox: false });
    }
  }

  return finish();
}

// ---- Company infobox ---------------------------------------------------------------
// The name above the logo (`name`) and the trade name (`trade_name`) in a company
// infobox, from the article's wikitext. Former names and tickers are not read.
const INFOBOX_NAME_FIELDS = ["name", "trade_name", "trading_name"];

// A template's name the way MediaWiki matches it: first letter in any case, spaces and
// underscores the same. Wikipedia also keeps redirects with no space at all
// ({{nativename|nl|Nederland}} is {{native name|nl|Nederland}}), so the key drops every
// space and underscore: "Native_name", "native name" and "Nativename" all read
// "nativename". Hyphens stay ("lang-fr").
function templateKey(name) {
  return String(name || "").trim().toLowerCase().replace(/[\s_]+/g, "");
}

// The text of the first {{Infobox …}} template, braces balanced.
// Comments, footnotes and <nowiki> are dropped first: a stray brace or pipe inside them
// ("<!-- see {{Names of the Netherlands -->") would otherwise end the infobox early or
// split a field, and a comment between the pipe and the field name
// ("|<!-- -->native_name = …") would hide the field.
function infoboxText(wikitext) {
  const text = dropRefsAndComments(wikitext).replace(/<nowiki\b[^>]*>[\s\S]*?<\/nowiki>|<nowiki\s*\/>/gi, "");
  const start = text.search(/\{\{\s*Infobox(?:\b|_)/i);
  if (start === -1) return "";
  let depth = 0;
  for (let i = start; i < text.length - 1; i += 1) {
    const pair = text.slice(i, i + 2);
    if (pair === "{{") {
      depth += 1;
      i += 1;
    } else if (pair === "}}") {
      depth -= 1;
      i += 1;
      if (depth === 0) return text.slice(start + 2, i - 1);
    }
  }
  return "";
}

// Split "a | b | c" on top-level pipes only, so the pipes inside [[links|labels]] and
// {{templates|…}} stay with their part.
function splitTopLevel(body) {
  let depthBraces = 0;
  let depthLinks = 0;
  let current = "";
  const parts = [];
  for (let i = 0; i < body.length; i += 1) {
    const pair = body.slice(i, i + 2);
    if (pair === "{{") { depthBraces += 1; current += pair; i += 1; continue; }
    if (pair === "}}") { depthBraces = Math.max(0, depthBraces - 1); current += pair; i += 1; continue; }
    if (pair === "[[") { depthLinks += 1; current += pair; i += 1; continue; }
    if (pair === "]]") { depthLinks = Math.max(0, depthLinks - 1); current += pair; i += 1; continue; }
    if (body[i] === "|" && depthBraces === 0 && depthLinks === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += body[i];
  }
  parts.push(current);
  return parts;
}

// Split "Infobox company | name = X | trade_name = Y" into its named fields.
function infoboxFields(body) {
  const fields = Object.create(null);
  for (const part of splitTopLevel(body).slice(1)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim().toLowerCase().replace(/\s+/g, "_");
    if (!(key in fields)) fields[key] = part.slice(eq + 1);
  }
  return fields;
}

// "[[Breville]] Group Limited<ref>…</ref>" -> "Breville Group Limited". A value written
// in another language or script ({{lang|…}}, {{nihongo|…}}) is skipped, like the native
// names in an opening sentence. Only the first line of a <br>-split value is kept.
function cleanInfoboxValue(raw) {
  let text = String(raw || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[\s\S]*?<\/ref>/gi, "");
  // The first line only: "DP World<br />{{lang|ar|…}}" is the name, then its native name.
  text = text.split(/<br\s*\/?>|\{\{\s*(?:br|plain[\s_]*list|ubl|unbulleted[\s_]*list|h[\s_]*list)\s*(?:\||\}\})/i)[0];
  if (/\{\{\s*(?:lang|nihongo|zh|ko-hhrm|native[\s_]*(?:name|phrase)|transl)(?:\b|_)/i.test(text)) return "";
  text = text
    .replace(/\{\{\s*(?:no[\s_]*wrap|nobr|no[\s_]*break)\s*\|([^{}|]*)\}\}/gi, "$1")
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /[{}[\]|]/.test(text)) return "";
  // Latin script only: a name in another script is the native-language name.
  if (/[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]/.test(text)) return "";
  return text;
}

function extractInfoboxNames(wikitext) {
  const body = infoboxText(wikitext);
  if (!body) return [];
  const fields = infoboxFields(body);
  const names = [];
  for (const key of INFOBOX_NAME_FIELDS) {
    const value = cleanInfoboxValue(fields[key]);
    if (value && !names.some((name) => name.toLowerCase() === value.toLowerCase())) names.push(value);
  }
  return names;
}

// ---- Bold names in the opening paragraph ---------------------------------------------

// The names the lead's first paragraph writes in bold: "'''Volcanism''', '''vulcanism''',
// '''volcanicity''', or '''volcanic activity''' is …" -> Volcanism, vulcanism, volcanicity,
// volcanic activity. Templates (the infobox, hatnotes), pictures and footnotes are skipped;
// the first line of prose with bold in it is read.
function leadBoldNames(wikitext) {
  const names = [];
  for (const m of boldLine(dropTemplates(dropRefsAndComments(wikitext))).matchAll(BOLD_RE)) {
    const name = cleanNameText(m[1] || m[2]);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

// Bold italic ("'''''Foo'''''") is bold too.
const BOLD_RE = /'''''(.+?)'''''|'''(.+?)'''/g;

// The first line of prose with bold in it, from wikitext whose templates are gone.
function boldLine(text) {
  for (const line of text.split("\n")) {
    const prose = line.trim();
    if (!prose || /^(?:\[\[\s*(?:File|Image)\s*:|[|!{}=*#:;_<])/i.test(prose)) continue;
    if (prose.includes("'''")) return prose;
  }
  return "";
}

// ---- Footnotes on the opening sentence's names ----------------------------------------

// Templates that make an explanatory footnote, as templateKey gives them: {{efn|…}},
// {{efn-ua|…}}, {{refn|group=note|…}}, {{NoteTag|…}}, {{#tag:ref|…|group=note}}.
const FOOTNOTE_TEMPLATE_RE = /^(?:efn(?:-[a-z]+)?|refn|notetag|#tag:ref)$/;
// <ref group="note">…</ref> is one too; a <ref> without a group is a source, and not read.
const GROUPED_REF_RE = /<ref\b[^>]*\bgroup\s*=[^>]*>([\s\S]*?)<\/ref>/gi;

// Where each closed {{…}} ends, by where it opens. One pass over the text, so a page full
// of templates that never close is no slower to read than any other.
function templateEnds(text) {
  const ends = new Map();
  const opened = [];
  for (const m of text.matchAll(/\{\{|\}\}/g)) {
    if (m[0] === "{{") opened.push(m.index);
    else if (opened.length) ends.set(opened.pop(), m.index + 2);
  }
  return ends;
}

// Where the {{…}} at the start of the text ends, or -1.
function templateEnd(text) {
  return templateEnds(text).get(0) ?? -1;
}

// The arguments of a template's inner text: { key, positional, named }.
function templateArgs(body) {
  const parts = splitTopLevel(body);
  const named = Object.create(null);
  const positional = [];
  for (const part of parts.slice(1)) {
    const eq = /^\s*([\w-]+)\s*=/.exec(part);
    if (eq) named[eq[1].toLowerCase()] = part.slice(eq[0].length);
    else positional.push(part);
  }
  return { key: templateKey(parts[0]), positional, named };
}

// Wikitext with each explanatory footnote taken out to a list, and a mark left where it
// stood, so its place in the sentence is still known once the other templates are dropped.
const NOTE_MARK_RE = /\uE000(\d+)\uE001/g;
function takeFootnotes(wikitext) {
  const notes = [];
  const mark = (note) => `\uE000${notes.push(note) - 1}\uE001`;
  let text = String(wikitext || "")
    .replace(/[\uE000\uE001]/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(GROUPED_REF_RE, (all, note) => mark(note));
  text = dropRefsAndComments(text);
  let out = "";
  let last = 0;
  const ends = templateEnds(text);
  const open = /\{\{([^{}|]*)\|/g;
  let m;
  while ((m = open.exec(text)) !== null) {
    if (!FOOTNOTE_TEMPLATE_RE.test(templateKey(m[1]))) continue;
    const end = ends.get(m.index);
    if (end === undefined) continue;
    const { positional, named } = templateArgs(text.slice(m.index + 2, end - 2));
    out += text.slice(last, m.index) + mark(positional[0] ?? named["1"] ?? named.text ?? "");
    last = end;
    open.lastIndex = end;
  }
  return { text: out + text.slice(last), notes };
}

// Names in their own script from the footnotes on the names the opening sentence writes in
// bold. Only a footnote right after such a name, or after the parenthesis that follows it,
// and before the sentence's verb: one further on is about something else ("a town in
// Bar{{efn|{{langx|ar|…}}}}").
function leadFootnoteNames(wikitext) {
  const { text, notes } = takeFootnotes(wikitext);
  const prose = boldLine(dropTemplates(text));
  if (!notes.length || !prose) return [];
  // A verb inside a name ('''This Is Us''') or a parenthesis is not the sentence's.
  const blank = (all) => " ".repeat(all.length);
  const verb = prose.replace(BOLD_RE, blank).replace(/\([^()]*\)/g, blank).search(LISTED_NAMES_VERB_RE);
  const names = [];
  for (const bold of prose.matchAll(BOLD_RE)) {
    if (verb !== -1 && bold.index > verb) break;
    const after = /^(?:\s|&nbsp;|[,;"”’»]|\([^()]*\)|\uE000\d+\uE001)*/.exec(prose.slice(bold.index + bold[0].length))[0];
    for (const [, n] of (bold[0] + after.replace(/\([^()]*\)/g, "")).matchAll(NOTE_MARK_RE)) {
      for (const name of footnoteNativeNames(notes[Number(n)])) {
        if (!names.includes(name)) names.push(name);
      }
    }
  }
  return names;
}

// Templates that hold a name in its own language: {{langx|he|…}}, {{lang-ar|…}},
// {{lang-zh|t=…|s=…}}, {{Hebrew name|…}}, {{nihongo|Kyoto|京都|Kyōto}}, {{script/Hebrew|…}}.
const NATIVE_TEMPLATE_RE =
  /^(?:lang|langx|lang-.+|lang-rtl|rtl-lang|nativename|nativephrase|hebrewname|zh|zh-.+|nihongo\d?|korean|cuneiform|script|script\/.+)$/;
// Templates whose text is not a name even when it is in another script: IPA uses Greek
// letters, and a source can have a foreign title.
const NOT_NAME_TEMPLATE_RE = /^(?:ipa.*|respell|audio.*|pronunciation|transl.*|lit|literal.*|gloss|cite.*|citation|sfn.*|harv.*|efn.*|refn|notetag|#tag:ref)$/;

// The arguments of a template that are written in another script than Latin.
function otherScriptArgs(body) {
  const { key, positional, named } = templateArgs(body);
  if (NOT_NAME_TEMPLATE_RE.test(key)) return [];
  const written = (value) => value !== undefined && OTHER_SCRIPT_LETTER_RE.test(value);
  // Chinese and Korean templates name their spellings; the rest hold one name, and then
  // its romanisation and meaning.
  const spellings = /^(?:zh|zh-.+|lang-zh.*|korean|lang-ko.*)$/.test(key)
    ? [named.t, named.s, named.c, named.hangul, named.hanja].filter(written)
    : [];
  if (spellings.length) return spellings;
  const all = [...positional, named.text, named["1"], named["2"]].filter(written);
  return NAME_WRAPPER_TEMPLATES.has(key) || /^lang-sh/.test(key) ? all : all.slice(0, 1);
}

// Text with each template replaced by what it holds in another script, inner ones first:
// "{{nobold|{{small|جوني سروجي}}}}" -> "جوني سروجي". Any other template is dropped.
function unwrapOtherScript(text) {
  let out = String(text || "");
  let previous;
  do {
    previous = out;
    out = out.replace(/\{\{([^{}]*)\}\}/g, (all, body) => otherScriptArgs(body).join("<br>"));
  } while (out !== previous);
  return out;
}

// A footnote's text split where one name ends and the next starts: at ";", ",", a line
// break, a full stop, "or" and "and", but not inside a template, a link or a parenthesis.
const FOOTNOTE_SPLIT_RE = /^(?:[;,]|<br\s*\/?>|\n|\.(?=\s|$)|\s(?:or|and)(?=\s))/i;
function footnoteParts(text) {
  const parts = [];
  let current = "";
  let depth = 0;
  for (let i = 0; i < text.length; ) {
    const pair = text.slice(i, i + 2);
    if (pair === "{{" || pair === "[[" || pair === "}}" || pair === "]]") {
      depth = Math.max(0, depth + (pair === "{{" || pair === "[[" ? 1 : -1));
      current += pair;
      i += 2;
      continue;
    }
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") depth = Math.max(0, depth - 1);
    // The dot of an initial ("ג. סרוג'י") ends nothing.
    const initial = text[i] === "." && /(?:^|\s)\p{L}$/u.test(current);
    const split = depth === 0 && !initial ? FOOTNOTE_SPLIT_RE.exec(text.slice(i, i + 12)) : null;
    if (split) {
      parts.push(current);
      current = "";
      i += split[0].length;
      continue;
    }
    current += text[i];
    i += 1;
  }
  parts.push(current);
  return parts;
}

// What a footnote says about a name before the next one: a romanisation, a pronunciation.
const FOOTNOTE_ASIDE_RE = /^(?:romani[sz]|translit|pronounced|pronunciation|IPA\b|ALA-LC|lit\b|literally|DIN\b)/i;
// "{{lang|ar|…}} means …" is prose about a word, not the subject's name.
const FOOTNOTE_PROSE_RE = /^\s*(?:is|was|are|were|means?|meant|refers?|denotes?|derives?|comes?)\b/;

// The names in their own script a footnote opens with:
//   [[Arabic]]: جوني سروجي; [[Hebrew]]: ג'וני סרוג'י; {{IPAc-en|…}}  -> both names
//   {{langx|he|מִרְיָם|translit=Mīryām}}; {{langx|syc|ܡܪܝܡ}}           -> both names
//   From {{langx|fa|افغان}} …                                      -> none (an etymology)
// Every part has to be a name, or say how the name before it is read. The first that is
// anything else is prose, and nothing from there on is read.
function footnoteNativeNames(note) {
  const names = [];
  const push = (value) => {
    for (const part of value.split(/<br>|[;,،、]/).flatMap(splitOnSlashes)) {
      const name = part.replace(BIDI_MARK_RE, "").trim();
      if (OTHER_SCRIPT_LETTER_RE.test(name) && !/\p{sc=Latin}/u.test(name) && !names.includes(name)) names.push(name);
    }
  };
  // {{multiref|…|…}} and lists hold one name to an argument.
  let text = decodeMarks(decodeEntities(dropRefsAndComments(note))).trim();
  const list = /^\{\{([^{}|]*)\|/.exec(text);
  if (list && (templateKey(list[1]) === "multiref" || NAME_WRAPPER_TEMPLATES.has(templateKey(list[1])))) {
    const end = templateEnd(text);
    if (end !== -1) text = templateArgs(text.slice(2, end - 2)).positional.join("\n") + text.slice(end);
  }
  // "({{langx|he|…}} …)": the whole footnote in brackets.
  text = text.replace(/^\(/, "");
  for (const raw of footnoteParts(text)) {
    const part = raw.trim().replace(/^(?:also|or|and)\s+(?=\{\{|\[\[|\p{Lu})/iu, "");
    if (!part) continue;
    if (part.startsWith("{{")) {
      const end = templateEnd(part);
      const body = end === -1 ? "" : part.slice(2, end - 2);
      if (NATIVE_TEMPLATE_RE.test(templateKey(body.split("|")[0]))) {
        if (FOOTNOTE_PROSE_RE.test(part.slice(end))) break;
        push(cleanNativeText(unwrapOtherScript(part.slice(0, end))));
        continue;
      }
    }
    // "[[Urdu]]: {{nq|…}}", "Arabic: جوني سروجي (romanized: …)"
    const label = LEAD_LANGUAGE_LABEL_RE.exec(unlink(part));
    if (label && isLanguageLabel(label[1])) {
      for (const name of leadNativeNames(cleanNativeText(unwrapOtherScript(unlink(part))))) push(name);
      continue;
    }
    // Only a pronunciation, a romanisation in italics or a meaning in quotes is left.
    const prose = stripParentheses(dropTemplates(unlink(part)))
      .replace(/''.*?''|["“'‘].*?["”'’](?!\p{L})/gu, "")
      .replace(/^[\p{P}\s]+/u, "");
    if (/\p{L}/u.test(prose) && !FOOTNOTE_ASIDE_RE.test(prose)) break;
  }
  return names;
}

function unlink(text) {
  return text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1");
}

// cleanNameText, with the breaks between several names kept.
function cleanNativeText(text) {
  return text.split("<br>").map(cleanNameText).filter(Boolean).join("<br>");
}

// ---- Person and country infoboxes ---------------------------------------------------

// The top-level {{…}} templates in a piece of wikitext, as their inner text.
function templatesIn(text) {
  const value = String(text || "");
  const found = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < value.length - 1; i += 1) {
    const pair = value.slice(i, i + 2);
    if (pair === "{{") {
      if (depth === 0) start = i;
      depth += 1;
      i += 1;
    } else if (pair === "}}" && depth > 0) {
      depth -= 1;
      i += 1;
      if (depth === 0) found.push(value.slice(start + 2, i - 1));
    }
  }
  return found;
}

// Remove every {{…}} template, nested ones included (footnotes, pronunciations, labels).
function dropTemplates(text) {
  let out = String(text || "");
  let previous;
  do {
    previous = out;
    out = out.replace(/\{\{[^{}]*\}\}/g, "");
  } while (out !== previous);
  return out;
}

function dropRefsAndComments(text) {
  return String(text || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[\s\S]*?<\/ref>/gi, "");
}

// "''[[Nederland]]''&nbsp;(Dutch)" -> "Nederland". Any script is kept: a native name is
// written in its own. Language labels in parentheses are dropped.
function safeCodePoint(n, fallback) {
  try {
    return n > 0 ? String.fromCodePoint(n) : fallback;
  } catch {
    return fallback;
  }
}

function decodeEntities(text) {
  return text
    .replace(/&#(\d+);/g, (all, n) => safeCodePoint(Number(n), all))
    .replace(/&#x([0-9a-f]+);/gi, (all, n) => safeCodePoint(parseInt(n, 16), all))
    .replace(/&(amp|ndash|mdash|quot|apos|lt|gt);/gi, (all, name) =>
      ({ amp: "&", ndash: "\u2013", mdash: "\u2014", quot: '"', apos: "'", lt: "<", gt: ">" })[name.toLowerCase()])
    .replace(/&nbsp;|&thinsp;|&ensp;|&emsp;/gi, " ")
    .replace(/\u00A0/g, " ");
}

// Direction marks and joiners written as entities, which Wikipedia puts after Arabic,
// Hebrew and Persian names, are not Latin letters.
function decodeMarks(text) {
  return text
    .replace(/&(?:rlm|lrm);/gi, "")
    .replace(/&zwnj;/gi, "\u200C")
    .replace(/&zwj;/gi, "\u200D");
}

function cleanNameText(raw) {
  // Entities are decoded first, so a "&lt;b&gt;" tag is taken off with the others and
  // "&#32;" does not leave a ";" to split on.
  let text = decodeEntities(dropTemplates(dropRefsAndComments(raw)))
    // [[File:Flag.svg|100px]] is a picture, not a name.
    .replace(/\[\[\s*(?:File|Image)\s*:[^\]]*\]\]/gi, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/<[^>]+>/g, " ");
  text = stripParentheses(text)
    .replace(/^[\s*:;,]+|[\s*:;,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /[{}[\]|=]/.test(text)) return "";
  return text;
}

// Wrapper templates whose positional arguments hold the names themselves.
// Keys as templateKey gives them (no spaces or underscores).
const NAME_WRAPPER_TEMPLATES = new Set([
  "nobold", "nowrap", "nobr", "nobreak", "small", "big", "resize", "center", "centre",
  "unbulletedlist", "ubl", "plainlist", "flatlist", "hlist", "vunblist", "collapsiblelist",
  "nativenamelist"
]);
// Templates whose second positional argument is the name: {{native name|nl|Nederland}}.
// {{transliteration|he|Mōše}} gives the name in Latin letters, shown beside it.
const LANG_NAME_TEMPLATES = new Set([
  "nativename", "nativephrase", "lang", "langx", "lang-rtl", "rtl-lang", "transliteration", "transl", "translit"
]);
// {{langx|he|מֹשֶׁה|Mōše}}: the third positional argument (or translit=) is the
// transliteration.
const TRANSLIT_TEMPLATES = new Set(["langx"]);
// Templates that set a name in its script, with the name as the first positional
// argument: {{script/Hebrew|מֹשֶׁה}}, {{Hebrew|מֹשֶׁה}}.
const SCRIPT_TEMPLATE_RE = /^(?:script\/[a-z-]+|hebrew|arabic|syriac|coptic|polytonic)$/;
// "Hebrew: מֹשֶׁה" or "Old Church Slavonic: Мѡѵсей" in a plain-text value: a language
// label, not part of the name. Only taken off when the name after it is in another
// script or the label ends in a language's name, so "Mission: Impossible" and
// "Titanic: The Musical" stay whole.
const LANGUAGE_LABEL_RE = /^\s*(\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+){0,2})\s*:\s+(?=\S)/u;
const LANGUAGE_WORD_RE = /^(?:Latin|Greek|Hebrew|Arabic|Aramaic|Syriac|Coptic|Akkadian|Sumerian|Egyptian|Persian|Farsi|Turkish|Kurdish|Armenian|Georgian|Russian|Ukrainian|Belarusian|Bulgarian|Serbian|Croatian|Bosnian|Slovene|Slovenian|Macedonian|Polish|Czech|Slovak|Hungarian|Romanian|German|Dutch|Flemish|Frisian|Danish|Swedish|Norwegian|Icelandic|Finnish|Estonian|Latvian|Lithuanian|French|Italian|Spanish|Catalan|Galician|Basque|Portuguese|Irish|Gaelic|Welsh|Breton|Cornish|Manx|Albanian|Maltese|English|Chinese|Mandarin|Cantonese|Japanese|Korean|Mongolian|Tibetan|Vietnamese|Thai|Lao|Khmer|Burmese|Malay|Indonesian|Tagalog|Filipino|Hindi|Urdu|Bengali|Punjabi|Marathi|Gujarati|Tamil|Telugu|Kannada|Malayalam|Nepali|Sinhala|Sanskrit|Pali|Pashto|Amharic|Swahili|Yoruba|Zulu|Hausa|Somali|Maori|Hawaiian|Yiddish|Ladino|Esperanto|Afrikaans|Bokmål|Nynorsk|Luxembourgish|Lëtzebuergesch|Sami|Faroese|Greenlandic|Kazakh|Uzbek|Azerbaijani|Tatar|Bashkir|Chuvash|Kyrgyz|Turkmen|Tajik|Romansh|Scots|Occitan|Corsican|Sardinian|Friulian|Walloon|Asturian|Aragonese|Sorbian|Slavonic|Frisian|Quechua|Guarani|Aymara|Nahuatl|Inuktitut|Cherokee|Navajo|Samoan|Tongan|Fijian|Malagasy|Igbo|Xhosa|Tigrinya|Berber|Tamazight|Kabyle|Uyghur)$/u;
function dropLanguageLabel(text) {
  const label = LANGUAGE_LABEL_RE.exec(text);
  if (!label) return text;
  const rest = text.slice(label[0].length);
  const lastWord = label[1].split(/\s+/).pop();
  // A letter of another script, not punctuation like "–" or "’".
  const otherScript = /(?!\p{scx=Latin})(?!\p{scx=Common})\p{L}/u.test(rest);
  if (otherScript || LANGUAGE_WORD_RE.test(lastWord)) return rest;
  return text;
}

// A letter of a script other than Latin (cuneiform, Hebrew, Greek, Han, …), not
// punctuation or a combining mark.
const OTHER_SCRIPT_LETTER_RE = /(?![\p{scx=Latin}\p{scx=Common}\p{scx=Inherited}])\p{L}/u;

// Names in their own script from the parenthesis after an article's title, each after a
// language label: "Sumerian: 𒍣𒌓𒊒𒁺 ZI.UD.SUD.RA₂ "life of long days"" -> 𒍣𒌓𒊒𒁺,
// "Hebrew: מֹשֶׁה, romanized: Mōše" -> מֹשֶׁה. Only the words in that script are read: the
// sign-by-sign reading, the romanisation and the meaning that follow are not names, and a
// label that is not a language's ("romanized:", "lit.") is passed over.
// The label may start with one of a few lowercase words ("originally Sumerian:",
// "traditional Chinese:"), but not an etymology's ("from Arabic:", "via Latin:"), whose
// word is the origin of the title, not a name of the subject. It may end in a script
// ("Serbian Cyrillic:") and hold a hyphen ("Judeo-Arabic:").
const LEAD_LANGUAGE_LABEL_RE = new RegExp(
  "^\\s*((?:(?:originally|simplified|traditional|ancient|old|classical|modern|biblical|standard|early|late|middle|literary|colloquial)\\s+)?" +
    "(?:\\p{Lu}[\\p{L}'-]*\\s+){0,2}\\p{Lu}[\\p{L}'-]*)\\s*:\\s+(?=\\S)",
  "u"
);
function isLanguageLabel(label) {
  const words = label.split(/[\s-]+/);
  const last = words[words.length - 1];
  if (LANGUAGE_WORD_RE.test(last)) return true;
  // "Serbian Cyrillic", "Mongolian script": a language, then its script.
  return /^(?:Cyrillic|script)$/.test(last) && words.slice(0, -1).some((word) => LANGUAGE_WORD_RE.test(word));
}
function leadNativeNames(parenText) {
  const names = [];
  for (const segment of String(parenText || "").split(/\s*[;,]\s*/)) {
    const label = LEAD_LANGUAGE_LABEL_RE.exec(segment);
    if (!label || !isLanguageLabel(label[1])) continue;
    const words = [];
    for (const word of segment.slice(label[0].length).replace(BIDI_MARK_RE, "").trim().split(/\s+/)) {
      // A Latin letter ends the name; a middle dot (伊力哈木·土赫提) or a Vedic accent,
      // shared with Latin, does not.
      if (/\p{sc=Latin}/u.test(word) || !OTHER_SCRIPT_LETTER_RE.test(word)) break;
      words.push(word);
    }
    const name = words.join(" ").replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "");
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

// Every native-language name in an infobox's native_name value, one per language:
//   {{native name|es|República de Chile}}                       -> República de Chile
//   {{nativename|nl|Nederland}} (the redirect spelling)          -> Nederland
//   {{native name|nl|Nederland}}<br>{{native name|fy|Nederlân}} -> Nederland, Nederlân
//   {{native name list |tag1=de |name1=Schweiz |tag2=fr |name2=Suisse}}
//   {{lang|ja|日本国}}, {{lang-fr|République française}}, or plain "''Nederland''".
// Footnotes ({{efn}}, <ref>), pronunciations and "(Dutch)" labels are dropped.
function nativeNames(raw) {
  const names = [];
  // plain: a value written as text, not read from a language template, so it may carry a
  // language label and several names.
  const push = (value, { plain = false } = {}) => {
    // A name wrapped in its own template ({{lang|…}} inside {{native name|…}}) is read
    // from that template; otherwise the text itself, with footnote templates dropped.
    if (/\{\{/.test(value) && visit(value)) return;
    // "Hebrew: מֹשֶׁה; Arabic: مُوسَىٰ" and "Bruxelles / Brussel" hold one name per part.
    const cleaned = cleanNameText(value);
    // A ";" that ends an entity left undecoded ("Caf&eacute;") is not a separator.
    const parts = plain ? cleaned.split(/(?<!&#?[A-Za-z0-9]+)\s*;\s*/).flatMap(splitOnSlashes) : [cleaned];
    for (const part of parts) {
      const text = (plain ? dropLanguageLabel(part) : part).trim();
      if (text && !names.some((name) => name.toLowerCase() === text.toLowerCase())) names.push(text);
    }
  };
  // Returns whether any name-bearing template was found.
  function visit(text) {
    let found = false;
    for (const body of templatesIn(text)) {
      const parts = splitTopLevel(body);
      const templateName = templateKey(parts[0]);
      const named = Object.create(null);
      const positional = [];
      for (const part of parts.slice(1)) {
        const eq = /^\s*([\w-]+)\s*=/.exec(part);
        if (eq) named[eq[1].toLowerCase()] = part.slice(eq[0].length);
        else positional.push(part);
      }
      if (LANG_NAME_TEMPLATES.has(templateName)) {
        // {{transl|Mōše}} with no language code holds the name alone, and
        // {{transl|ar|ALA|Mūsā}} names its romanisation scheme before it.
        const isTransl = /^transl/.test(templateName);
        const nameAt = isTransl ? Math.min(positional.length - 1, 2) : 1;
        // {{transliteration|he}} with no text: a language code is no name.
        const value = positional[nameAt];
        const languageCode = isTransl && nameAt === 0 && /^\s*[a-z]{2,3}(?:-[A-Za-z0-9]+)*\s*$/.test(value ?? "");
        const codeOnly = languageCode;
        if (value !== undefined && !codeOnly) push(value);
        if (TRANSLIT_TEMPLATES.has(templateName)) {
          const translit = named.translit ?? named.tr ?? positional[2];
          if (translit !== undefined) push(translit);
        }
        found = true;
      } else if (SCRIPT_TEMPLATE_RE.test(templateName)) {
        if (positional[0] !== undefined) push(positional[0]);
        found = true;
      } else if (templateName === "script") {
        // {{Script|Hebr|מֹשֶׁה}}: the script code comes first.
        if (positional[1] !== undefined) push(positional[1]);
        found = true;
      } else if (/^lang-[a-z]/.test(templateName)) {
        // {{lang-he|מֹשֶׁה|Mōše}}: the older form of {{langx}}, transliteration second.
        if (positional[0] !== undefined) push(positional[0]);
        const translit = named.translit ?? named.tr ?? positional[1];
        if (translit !== undefined) push(translit);
        found = true;
      } else if (templateName === "cuneiform") {
        // {{cuneiform|𒍣𒌓𒊒𒁺}}, also with a language code first ({{cuneiform|sux|𒌓𒀕𒆠}}):
        // the text argument, the one written in another script, is the name; a code is not.
        const value = [named.text, named["2"], named["1"], ...[...positional].reverse()]
          .find((v) => v !== undefined && OTHER_SCRIPT_LETTER_RE.test(dropTemplates(v) || v));
        if (value !== undefined) push(value);
        found = true;
      } else if (templateName === "nihongo") {
        // {{nihongo|Kyoto|京都|Kyōto}}: the English name, then the kanji, then the romaji.
        if (positional[1] !== undefined) push(positional[1]);
        if (positional[2] !== undefined) push(positional[2]);
        found = true;
      } else if (templateName === "nativenamelist") {
        const keys = Object.keys(named).filter((key) => /^name\d+$/.test(key));
        keys.sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
        for (const key of keys) push(named[key]);
        found = true;
      } else if (NAME_WRAPPER_TEMPLATES.has(templateName)) {
        for (const part of positional) if (visit(part)) found = true;
        if (!found && templateName !== "small") {
          for (const part of positional) {
            for (const line of part.split(/<br\s*\/?>|\n/i)) push(line, { plain: true });
          }
          found = positional.length > 0;
        }
      }
    }
    return found;
  }

  const text = dropRefsAndComments(raw);
  const lines = (value) => dropTemplates(value).split(/<br\s*\/?>|\n|\s*\*\s*/i);
  const written = () => names.some((name) => OTHER_SCRIPT_LETTER_RE.test(name));
  if (!visit(text)) {
    for (const line of lines(text)) push(line, { plain: true });
  } else {
    // "موانئ دبي العالمية<br />{{transliteration|ar|…}}": when the templates gave only a
    // transliteration or a Latin name, a name written as plain text beside them, in another
    // script, is the real spelling and comes first. Beside a templated name in another
    // script, plain text is a label or a joining word ("[[Arabic language|العربية]]", "أو"),
    // so it is not read then.
    if (!written()) names.unshift(...plainNames(lines(text)));
  }
  // "{{nobold|{{small|جوني سروجي}}}}", "{{nq|عمران خان}}": when no name in another script
  // was found, one inside a template that only sets how it looks is the real spelling.
  if (!written()) names.unshift(...plainNames(lines(unwrapOtherScript(text))));
  return names;

  // The lines wholly in another script than Latin.
  function plainNames(values) {
    const found = [];
    for (const line of values) {
      // A link is a label ("[[Modern Standard Arabic|الفصحى]]", "[[Arabic language|عربي]] دبي"),
      // so a line with one is not read.
      if (/\[\[/.test(line)) continue;
      // Only a line wholly in that script counts: a reading in brackets ("（とうきょうと）"),
      // a romanisation beside it ("Pinyin: Běijīng, 北平"), a label ("عربي: دبي") or a
      // description ("دبي، الإمارات") is not a name.
      const bare = cleanNameText(decodeMarks(line.replace(/（[^（）]*）/g, "")));
      if (!OTHER_SCRIPT_LETTER_RE.test(bare) || /\p{sc=Latin}/u.test(bare) || /[:：,，;；؛،、]/.test(bare)) continue;
      const before = names.length;
      push(bare, { plain: true });
      for (const name of names.splice(before)) {
        if (!found.some((n) => n.toLowerCase() === name.toLowerCase())) found.push(name);
      }
    }
    return found;
  }
}

// The infobox fields that hold a native-language name: native_name (person, religious
// biography, settlement, company, country), native_name2…, and a royal's
// native_lang1_name1 and the like. native_name_lang only names the language.
const NATIVE_NAME_FIELD_RE = /^(?:native_name\d*|native_lang\d+_name\d+)$/;

function infoboxNativeNames(fields) {
  const names = [];
  const push = (name) => {
    if (!names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
  };
  for (const key of Object.keys(fields)) {
    if (!NATIVE_NAME_FIELD_RE.test(key)) continue;
    for (const name of nativeNames(fields[key])) push(name);
  }
  // "name = DP World<br />{{lang|ar|موانئ دبي العالمية}}": some infoboxes put the native
  // name under the title in the name field itself. Only a name in another script is read
  // there; the field's Latin name is the title.
  if (fields.name) {
    for (const name of nativeNames(fields.name)) {
      if (OTHER_SCRIPT_LETTER_RE.test(name) && !/\p{sc=Latin}/u.test(name)) push(name);
    }
  }
  return names;
}

const COUNTRY_INFOBOX_RE = /^(?:country|sovereign state|former country|micronation)\b/;
const PERSON_FIELDS = ["birth_date", "birth_name", "birth_place", "death_date", "death_place"];

// What kind of subject the article's infobox describes, and the names it gives:
//   country -> conventional_long_name (the official English name), then each native name
//   person  -> birth_name and full_name, then each native name
//   other   -> each native name (a city, a building, a religious figure's infobox that
//              is not told apart as a person)
// options.business: a company for a business note (name above the logo, trade name);
// its native names come back apart, as nativeNames.
function readInfoboxAliases(wikitext, options = {}) {
  const body = infoboxText(wikitext);
  if (!body) return options.business ? { kind: "business", names: [], nativeNames: [] } : { kind: "", names: [] };
  const fields = infoboxFields(body);
  if (options.business) {
    return { kind: "business", names: extractInfoboxNames(wikitext), nativeNames: infoboxNativeNames(fields) };
  }

  const type = splitTopLevel(body)[0].replace(/^\s*Infobox[\s_]*/i, "").trim().toLowerCase().replace(/[\s_]+/g, " ");
  // A country infobox is told by its type or its fields; a renamed or wrapped country
  // template still has a long name, or a capital beside its common or native name.
  const countryFields = "conventional_long_name" in fields ||
    ("capital" in fields && ("common_name" in fields || "native_name" in fields));
  if (COUNTRY_INFOBOX_RE.test(type) || countryFields) {
    const names = [];
    const official = cleanNameText(fields.conventional_long_name);
    if (official) names.push(official);
    for (const name of infoboxNativeNames(fields)) names.push(name);
    return { kind: "country", names };
  }
  if (PERSON_FIELDS.some((key) => key in fields) || /^(?:person|officeholder)\b/.test(type)) {
    const names = [];
    for (const key of ["birth_name", "full_name", "fullname"]) {
      const value = cleanInfoboxValue(fields[key]);
      if (looksLikePersonName(value)) names.push(value);
    }
    for (const name of infoboxNativeNames(fields)) names.push(name);
    return { kind: "person", names };
  }
  return { kind: "", names: infoboxNativeNames(fields) };
}

module.exports = {
  extractLeadNames,
  opensWithLifeDates,
  leadBoldNames,
  leadFootnoteNames,
  extractInfoboxNames,
  readInfoboxAliases,
  nativeNames,
  isAbbreviation,
  isNumberOrDate,
  leadParagraph
};
