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
// Works on the plain-text extract the app already fetches, so it costs no extra request.
// Bold markup is lost in plain text, so the opening sentence's structure is what is read.

const MAX_ALIASES = 6;
const MAX_ALIAS_WORDS = 6;
const MAX_ALIAS_CHARS = 60;
const MIN_TITLE_ABBREVIATION_LETTERS = 3;

// "BOS", "ICC", "TC", "R&D", "U.S." — uppercase-led, at least two capitals, no spaces.
const ABBREVIATION_RE = /^[A-Z][A-Z0-9&.\-]*[A-Z0-9.]$/;

// What introduces spelled-out other names right after the title (and its parentheses).
const ALT_NAME_INTRO_RE =
  /^\s*,?\s*(?:or\s+|(?:also|otherwise|commonly|sometimes|often)\s+(?:known\s+as|called|referred\s+to\s+as|termed)\s+|(?:known\s+as|called)\s+)/i;

// Where that run of names ends: the sentence's verb, a full stop, a semicolon or a parenthesis.
const ALT_NAME_END_RE =
  /,?\s+(?:is|are|was|were|has|have|refers?|describes?|denotes?|means)\b|[.;:(]|\s+-\s+|$/;

// A later sentence naming the subject's other names. Only a sentence whose subject is the
// article itself counts: "It/They/This/The <title> is (also) known as / called / …".
const ADVERBS = "(?:also|alternatively|commonly|sometimes|often|otherwise|widely|more\\s+commonly|usually|formerly|informally|colloquially)";
function laterNamesRe(name) {
  const subject = `(?:it|they|this|(?:the\\s+)?${escapeRegExp(name)})`;
  return new RegExp(
    `(?:^|[.!?]\\s+)(?:(?:alternatively|also|commonly|sometimes|often)\\s*,?\\s+)?${subject}\\s+` +
      `(?:is|are|was|were|has\\s+been|have\\s+been)\\s+(?:${ADVERBS}\\s+){0,2}` +
      `(?:known\\s+as|referred\\s+to\\s+as|termed|called)\\s+`,
    "gi"
  );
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

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

function splitNameList(text) {
  return String(text || "")
    .split(/\s*,\s*(?:or\s+|and\s+)?|\s+or\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function cleanAlias(value) {
  let text = String(value || "")
    .replace(/^["'“‘]+|["'”’]+$/g, "")
    .replace(/^(?:the|a|an)\s+/i, "")
    .trim();
  if (!text) return "";
  // Notes are titled in sentence case ("Oxygen converter process"), so aliases are too.
  text = text.charAt(0).toUpperCase() + text.slice(1);
  if (text.length > MAX_ALIAS_CHARS) return "";
  if (text.split(/\s+/).length > MAX_ALIAS_WORDS) return "";
  if (!/[A-Za-zÀ-ɏ]/.test(text)) return "";
  // A clause, not a name: "also known as a thing that is made …" stops at "is" and leaves
  // "thing that". Real other names do not contain these words.
  if (/\b(?:that|which|who|whose|where|when)\b/i.test(text)) return "";
  return text;
}

function countWord(haystack, needle, flags) {
  if (!needle) return 0;
  const re = new RegExp(`(?<![\\w-])${escapeRegExp(needle)}(?![\\w-])`, flags);
  return (String(haystack || "").match(re) || []).length;
}

// Read the opening sentence and return { noteTitle, aliases }.
//   title   - the article title as Wikipedia resolved it
//   extract - the plain-text article extract (exsectionformat=wiki)
function extractLeadNames(title, extract) {
  const articleTitle = String(title || "").trim();
  const result = { noteTitle: articleTitle, aliases: [] };
  const name = bareTitle(articleTitle);
  const lead = leadParagraph(extract);
  if (!name || !lead) return result;

  const match = new RegExp(`(?<![\\w-])${escapeRegExp(name)}(?![\\w-])`, "i").exec(lead);
  if (!match) return result;
  let rest = lead.slice(match.index + match[0].length);

  // Up to two parentheses straight after the title: a pronunciation or a date can come
  // before the abbreviations. Only items that look like abbreviations are kept.
  const abbreviations = [];
  for (let i = 0; i < 2; i += 1) {
    const paren = /^\s*\(([^()]*)\)/.exec(rest);
    if (!paren) break;
    for (const item of splitNameList(paren[1])) {
      if (isAbbreviation(item) && !abbreviations.includes(item)) abbreviations.push(item);
    }
    rest = rest.slice(paren[0].length);
  }

  const aliases = [];
  const seen = new Set([name.toLowerCase(), articleTitle.toLowerCase()]);
  const add = (value) => {
    const alias = cleanAlias(value);
    if (!alias || seen.has(alias.toLowerCase())) return;
    seen.add(alias.toLowerCase());
    aliases.push(alias);
  };

  const intro = ALT_NAME_INTRO_RE.exec(rest);
  if (intro) {
    const tail = rest.slice(intro[0].length);
    const end = ALT_NAME_END_RE.exec(tail);
    const run = tail.slice(0, end ? end.index : tail.length);
    for (const part of splitNameList(run)) add(part);
  }

  // Later sentences of the opening paragraph: "Alternatively, it is known as X, Y or Z."
  const laterRe = laterNamesRe(name);
  let later;
  while ((later = laterRe.exec(lead)) !== null) {
    const tail = stripParentheses(lead.slice(later.index + later[0].length));
    const end = /[.;:!?]|\s+-\s+|$/.exec(tail);
    const run = tail.slice(0, end.index);
    for (const part of splitNameList(run)) {
      // "known as a hub for trade" describes the subject; a name takes no lowercase
      // "a"/"an". A capitalised "An Inconvenient Truth" is a title and is kept.
      if (/^(?:a|an)\s/.test(part)) continue;
      if (isAbbreviation(part)) continue;
      add(part);
    }
  }

  // The one abbreviation people actually use becomes the note title.
  if (abbreviations.length === 1 && !/[()]/.test(articleTitle)) {
    const abbreviation = abbreviations[0];
    const abbreviationUses = countWord(extract, abbreviation, "g");
    const fullNameUses = countWord(extract, name, "gi");
    if (letterCount(abbreviation) >= MIN_TITLE_ABBREVIATION_LETTERS && abbreviationUses > fullNameUses) {
      result.noteTitle = `${abbreviation} (${articleTitle})`;
      aliases.unshift(articleTitle);
    }
  }

  result.aliases = aliases.slice(0, MAX_ALIASES);
  return result;
}

module.exports = { extractLeadNames, isAbbreviation, leadParagraph };
