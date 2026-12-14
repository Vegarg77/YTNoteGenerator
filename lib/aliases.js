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
  /^\s*,?\s*(?:or\s+(?:simply\s+|just\s+)?|(?:also|otherwise|commonly|sometimes|often)\s+(?:known\s+as|called|referred\s+to\s+as|termed)\s+|(?:known\s+as|called)\s+|(?:trading|doing\s+business)\s+as\s+|d\/b\/a\s+)/i;

// A parenthesis after the title that names what the company trades as:
// "Meta Platforms, Inc. (doing business as Meta)".
const TRADE_NAME_PAREN_RE = /^(?:doing\s+business\s+as|trading\s+as|d\/b\/a|dba|also\s+known\s+as|known\s+as)\s+(.+)$/i;

// Legal-form words that can follow a company's name: "Breville Group Limited",
// "Meta Platforms, Inc.", "Samsung Electronics Co., Ltd.".
const LEGAL_SUFFIX_WORD =
  "(?:Limited|Ltd\\.?|Incorporated|Inc\\.?|Corporation|Corp\\.?|Company|Co\\.|LLC|L\\.L\\.C\\.|LLP|plc|PLC|AG|SE|S\\.A\\.|SA|S\\.p\\.A\\.|SpA|N\\.V\\.|NV|B\\.V\\.|BV|GmbH|KGaA|Pty|Oyj|ASA|AB|K\\.K\\.|Holdings|Group)";
const LEGAL_SUFFIX_RE = new RegExp(`^(?:,?\\s+${LEGAL_SUFFIX_WORD}(?![\\w-]))+`);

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
//   options.extraNames - names found elsewhere (a company's infobox); they come first
function extractLeadNames(title, extract, options = {}) {
  const articleTitle = String(title || "").trim();
  const result = { noteTitle: articleTitle, aliases: [] };
  const name = bareTitle(articleTitle);
  if (!name) return result;

  const aliases = [];
  const seen = new Set([name.toLowerCase(), articleTitle.toLowerCase()]);
  const add = (value) => {
    const alias = cleanAlias(value);
    if (!alias || seen.has(alias.toLowerCase())) return;
    seen.add(alias.toLowerCase());
    aliases.push(alias);
  };
  const finish = () => {
    result.aliases = aliases.slice(0, MAX_ALIASES);
    return result;
  };

  for (const extra of Array.isArray(options.extraNames) ? options.extraNames : []) add(extra);

  const lead = leadParagraph(extract);
  if (!lead) return finish();

  const match = new RegExp(`(?<![\\w-])${escapeRegExp(name)}(?![\\w-])`, "i").exec(lead);
  if (!match) return finish();
  let rest = lead.slice(match.index + match[0].length);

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
    add(lead.slice(match.index, match.index + match[0].length) + suffix[0]);
    rest = rest.slice(suffix[0].length);
  }

  // Up to two parentheses straight after the title: a pronunciation or a date can come
  // before the abbreviations. Only items that look like abbreviations are kept, plus a
  // name the company trades as ("(doing business as Meta)").
  const abbreviations = [];
  for (let i = 0; i < 2; i += 1) {
    const paren = /^\s*\(([^()]*)\)/.exec(rest);
    if (!paren) break;
    const tradeName = TRADE_NAME_PAREN_RE.exec(paren[1].trim());
    if (tradeName) {
      for (const part of splitNameList(tradeName[1])) add(part);
    } else {
      for (const item of splitNameList(paren[1])) {
        if (isAbbreviation(item) && !abbreviations.includes(item)) abbreviations.push(item);
      }
    }
    rest = rest.slice(paren[0].length);
  }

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

  return finish();
}

// ---- Company infobox ---------------------------------------------------------------
// The name above the logo (`name`) and the trade name (`trade_name`) in a company
// infobox, from the article's wikitext. Former names and tickers are not read.
const INFOBOX_NAME_FIELDS = ["name", "trade_name", "trading_name"];

// The text of the first {{Infobox …}} template, braces balanced.
function infoboxText(wikitext) {
  const text = String(wikitext || "");
  const start = text.search(/\{\{\s*Infobox\b/i);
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

// Split "Infobox company | name = X | trade_name = Y" on top-level pipes only, so the
// pipes inside [[links|labels]] and {{templates|…}} stay with their field.
function infoboxFields(body) {
  const fields = Object.create(null);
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
  for (const part of parts.slice(1)) {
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
  if (/\{\{\s*(?:lang|nihongo|zh|ko-hhrm|native[ _]name|transl)\b/i.test(text)) return "";
  text = text.split(/<br\s*\/?>|\{\{\s*(?:br|plainlist|ubl|unbulleted list|hlist)\b/i)[0];
  text = text
    .replace(/\{\{\s*(?:nowrap|nobr|nobreak)\s*\|([^{}|]*)\}\}/gi, "$1")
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

module.exports = { extractLeadNames, extractInfoboxNames, isAbbreviation, leadParagraph };
