// Business notes without their Wikipedia link: finds the article each one was made from and
// adds it under "## References", as the notes this app writes have it. Used by
// scripts/link-business-notes.js.
//
// A company is never guessed. The note's names only say which articles to look at; an
// article counts when the note's own content is in it: the names and numbers of its text,
// and its founder, year and headquarters. Two that fit, or none, leave the note as it is.
// The notes can have another layout than this app's, or none.
// Wikipedia's search isn't used: it answers with the nearest hit, and it is the part that
// says "Search is currently too busy".
const { parseNote, articleKey, splitFrontmatter } = require("./vault-index");
const { inParentheses, withoutParentheses } = require("../webapp/link-names");
const wiki = require("./wiki");

const MAX_TOPICS = 25; // of a list of topics ("Mercury may refer to")
const MIN_SHARE = 0.75; // of the note's names and numbers
const MIN_MARKS = 8;
const MIN_MARKS_ALONE = 12; // when the note gives no founder, year or headquarters

// ---- reading the note ----

// What the note says for a label: "## Founded by: X", the label as a heading with the text
// under it, or a line like "- **Founders**: X". "" when it isn't there or says "N/A".
const FOUNDER = "Founded by|Founders?(?:\\(s\\))?";
const YEAR = "Founded on|Founded in|Founded|Year founded|Established";
const HEADQUARTERS = "Headquarters|Headquartered in|HQ";
function field(body, label) {
  const at = new RegExp(`^(#{1,6} )?[\\s>*_-]*(?:${label})[*_]*(?::|$)[*_]*[^\\S\\n]*(.*)$`, "im").exec(body);
  if (!at) return "";
  const rest = body.slice(at.index + at[0].length);
  const end = rest.search(/^#{1,6}\s/m);
  const text = (at[2] || !at[1] ? at[2] : end < 0 ? rest : rest.slice(0, end)).trim();
  return /^n\/a\.?$/i.test(text) ? "" : text;
}

const isBusinessNote = (body) => ["Founded by", "Founded on", "Headquarters"]
  .every((heading) => new RegExp(`^## ${heading}:`, "im").test(body));

const plain = (text) => String(text || "")
  .replace(/!?\[\[([^\]|\n]*)(?:\|([^\]\n]*))?\]\]/g, (m, target, label) => label || target)
  .replace(/\\([#*_[\]])/g, "$1")
  .normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/[‘’ʼ]/g, "'")
  .replace(/(?<=\d),(?=\d{3})/g, "");

const words = (text) => plain(text).toLowerCase().replace(/'s\b/g, "").match(/[\p{L}\p{N}]+/gu) || [];

// The names and numbers in a text that tell one article from another: capitalized words
// inside a sentence, and numbers of three digits or more. The note's own name doesn't count.
function marksOf(text, title) {
  const own = new Set(words(title));
  const marks = new Set();
  for (const m of plain(text).matchAll(/(^|[.!?:]["')]?\s+|\n\s*(?:[-*]\s+)?)?(?<![\p{L}\p{N}])(\p{Lu}[\p{L}\p{N}]{2,}|\d{3,})/gu)) {
    const word = m[2].toLowerCase();
    const opensSentence = m[1] !== undefined && !/^\d/.test(word);
    if (!opensSentence && !own.has(word)) marks.add(word);
  }
  return [...marks];
}

// ---- does this article fit the note? ----

// → { fits, why }: `why` says what was compared, for the report.
function compare({ title, body }, extract) {
  const article = ` ${words(extract).join(" ")} `;
  const has = (text) => { const w = words(text).join(" "); return Boolean(w) && article.includes(` ${w} `); };
  // the whole text, without headings, labels, links and tags
  const text = body.replace(/^#.*$/gm, "").replace(/^[\s>*_-]*[^:\n]{1,30}:\**/gm, "\n").replace(/https?:\/\/\S+/g, "");
  const marks = marksOf(text, title);
  const found = marks.filter(has);

  const facts = [];
  const founders = field(body, FOUNDER).replace(/\([^)]*\)/g, " ").split(/,|;|&|\n|\band\b/)
    .map((name) => name.trim()).filter((name) => words(name).length > 1);
  if (founders.length) facts.push(["founder", founders.some(has)]);
  const years = field(body, YEAR).match(/\b(?:1\d{3}|20\d{2})\b/g) || [];
  if (years.length) facts.push(["year", years.some(has)]);
  const city = field(body, HEADQUARTERS).replace(/^[-*\s]+/, "").split(/[,;(\n]/)[0].trim();
  if (city) facts.push(["headquarters", has(city)]);

  const wrong = facts.filter(([, ok]) => !ok).map(([name]) => name);
  const share = marks.length ? found.length / marks.length : 0;
  const fits = marks.length >= (facts.length ? MIN_MARKS : MIN_MARKS_ALONE) && share >= MIN_SHARE &&
    wrong.length <= (facts.length === 3 ? 1 : 0);
  const agree = facts.filter(([, ok]) => ok).map(([name]) => name);
  return {
    fits,
    why: `${found.length} of ${marks.length} names and numbers` +
      (agree.length ? `, same ${agree.join(", ")}` : "") + (wrong.length ? `, different ${wrong.join(", ")}` : "")
  };
}

// How Wikipedia titles a company whose plain name is something else ("Adobe" is a brick).
const FORMS = ["Inc.", "Corporation", "Company", "Group", "Ltd.", "plc", "(company)", "(brand)", "(organization)", "(disambiguation)"];

// The article a note is about. `api` has lookupArticles, fetchDisambiguationOptions and
// getWikipediaPage (lib/wiki.js, or a patient version of it).
// → { url, why } or { reason }
async function findArticle({ title, aliases, body }, api = wiki) {
  const linked = (body.match(/https?:\/\/en\.(?:m\.)?wikipedia\.org\/wiki\/[^\s<>\])]+/gi) || [])
    .map((url) => { try { return wiki.wikiLookupFromUrl(url).title; } catch { return ""; } });
  const lists = new Map(); // title of a list of topics -> 1
  const seen = new Map(); // article -> { url, title, fits, why }
  const check = async (titles) => {
    const fitting = new Map();
    const found = await api.lookupArticles(titles.filter(Boolean));
    for (const article of found.values()) {
      if (!article) continue;
      if (article.disambiguation) { lists.set(article.title, 1); continue; }
      if (!seen.has(article.url)) {
        const page = await api.getWikipediaPage(article.title);
        seen.set(article.url, { url: page.url, title: page.title, ...compare({ title, body }, page.extract) });
      }
      const hit = seen.get(article.url);
      if (hit.fits) fitting.set(hit.url, hit);
    }
    return [...fitting.values()];
  };

  // The likeliest names first. One article that fits settles it.
  const name = withoutParentheses(title) || title;
  const steps = [linked, [title], [withoutParentheses(title), inParentheses(title)], aliases, FORMS.map((form) => `${name} ${form}`)];
  for (let i = 0; i <= steps.length; i += 1) {
    let titles = steps[i];
    if (!titles) { // last, the topics behind a name that several things share
      titles = [];
      for (const list of lists.keys()) titles.push(...(await api.fetchDisambiguationOptions(list)).map((o) => o.target));
      if (titles.length > MAX_TOPICS) return { reason: `its name can mean ${titles.length} things` };
    }
    const fitting = titles.length ? await check(titles) : [];
    if (fitting.length === 1) return { url: fitting[0].url, why: fitting[0].why };
    if (fitting.length > 1) return { reason: `several articles fit: ${fitting.map((f) => f.title).join(", ")}` };
  }
  const near = [...seen.values()].map((a) => `${a.title} (${a.why})`);
  return { reason: near.length ? `doesn't fit ${near.slice(0, 3).join("; ")}` : "Wikipedia has no article by its names" };
}

// ---- writing the link ----

const isTagLine = (line) => /^\s*(?:#[^\s#]+\s*)+$/.test(line);

// The note with the link under References. → { text, from, to }: `from` is what stood where
// `to` is now, so that removeLink can put it back. Throws when the note has no clear place.
function addLink(text, url) {
  const eol = /\r\n/.test(text) ? "\r\n" : "\n";
  let bodyAt = 0;
  if (/^\uFEFF?---\r?\n/.test(text)) {
    const close = /\n---\r?(?:\n|$)/g;
    close.lastIndex = 3;
    bodyAt = close.exec(text) ? close.lastIndex : 0;
  }
  const put = (at, from, to) => {
    const out = { text: text.slice(0, at) + to + text.slice(at + from.length), from, to };
    const properties = (note) => splitFrontmatter(note).yaml;
    if (parseNote("", out.text).source !== articleKey(url) || properties(out.text) !== properties(text) || removeLink(out.text, out) !== text) {
      throw new Error("it has no clear place for the link");
    }
    return out;
  };

  const lines = []; // { at, line } of the body
  for (let at = bodyAt; at < text.length;) {
    const end = text.indexOf("\n", at);
    const next = end < 0 ? text.length : end + 1;
    lines.push({ at, line: text.slice(at, next).replace(/\r?\n$/, "") });
    at = next;
  }
  const heading = lines.findLastIndex(({ line }) => /^## References\s*$/.test(line));
  if (heading >= 0) {
    let end = heading + 1;
    while (end < lines.length && !/^#{1,6}\s/.test(lines[end].line) && !isTagLine(lines[end].line)) end += 1;
    const inside = lines.slice(heading + 1, end).filter(({ line }) => line.trim());
    if (!inside.length) {
      const { at, line } = lines[heading];
      return put(at, line, `${line}${eol}- ${url}`);
    }
    // what the app writes when it has no address
    if (inside.length === 1 && /^-\s*https:\/\/en\.wikipedia\.org\/?\s*$/.test(inside[0].line)) {
      return put(inside[0].at, inside[0].line, `- ${url}`);
    }
    throw new Error("its References hold something else");
  }

  if (lines.some(({ line }) => /^\s*(?:#+\s*)?[*_]*(?:References?|Sources?)[*_:]*\s*$/i.test(line))) {
    throw new Error("it has references of its own");
  }
  const section = `## References${eol}- ${url}`;
  const last = lines.findLastIndex(({ line }) => line.trim());
  if (last >= 0 && isTagLine(lines[last].line)) {
    const gap = last > 0 && lines[last - 1].line.trim() ? eol : "";
    return put(lines[last].at, "", `${gap}${section}${eol}${eol}`);
  }
  const ending = /(?:\r?\n)*$/.exec(text)[0];
  const at = text.length - ending.length;
  return put(at, "", `${eol}${eol}${section}`);
}

// Takes the link out again, whatever else changed in the note since. Throws when it can't
// be found as it was added.
function removeLink(text, { from, to }) {
  const at = text.indexOf(to);
  if (at < 0 || text.indexOf(to, at + 1) >= 0) throw new Error("the link isn't there as it was added");
  return text.slice(0, at) + from + text.slice(at + to.length);
}

module.exports = { isBusinessNote, compare, findArticle, addLink, removeLink };
