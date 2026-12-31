// The words a summary uses for an article, as an alias for the note made from it.
//
// A note gets Wikipedia's title, so nothing would link "Galaxie 500 XL" in the summary to
// the note "Ford Galaxie". AutoBacklink links aliases across the whole vault, and an alias
// that only one note has is linked without a second look, so a general word must not become
// one. Wikipedia settles what is too general:
//   - the wording leads to the note's own article ("Second Amendment", "Zuckerberg") -> alias
//   - it leads somewhere else: a list of topics ("Johnson", "Hemi") or another article
//     ("Mustang", the horse; "Cadillac 60 Special", a different car)  -> left out
//   - Wikipedia has nothing by that name ("Packard 726 Standard 8")   -> alias, unless
//     another way of writing it leads somewhere else ("HEMI", "Hemis")
const { articleKey } = require("./vault-index");
const { isNumberOrDate } = require("./aliases");
const { sanitizeObsidianFileName } = require("./utils");

const MAX_CHARS = 120;

const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The ways to save a wording, best first: without "the", like the aliases read from an
// article, or with it when the bare word means something else ("the Crickets").
function forms(name) {
  const text = String(name || "").replace(/\s+/g, " ").replace(/^["'“‘]+|["'”’]+$/g, "").trim();
  const bare = text.replace(/^the\s+/i, "");
  if (!bare || text.length > MAX_CHARS || !/\p{L}/u.test(bare) || isNumberOrDate(bare)) return [];
  return [...new Set([upperFirst(bare), upperFirst(text)])];
}

// Other ways to write a name that Wikipedia doesn't have: the singular, and capitals as words.
function variants(form) {
  const out = [form];
  if (/[^s]s$/i.test(form)) out.push(form.slice(0, -1));
  if (/\p{Lu}{2}/u.test(form) && form === form.toUpperCase()) {
    out.push(...out.map((s) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, gap, letter) => gap + letter.toUpperCase())));
  }
  return out.slice(1);
}

// AutoBacklink matches a title whatever its case, curly quotes and hyphens.
const fileKey = (s) => s.normalize("NFC").toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[-‐‑]/g, " ");

// A note on a whole article covers its sections; a note on a section covers only that.
function isAbout(article, url) {
  const at = article.disambiguation ? "" : articleKey(article.url);
  const own = articleKey(url);
  return Boolean(own) && (at === own || (!own.includes("#") && at.split("#")[0] === own));
}

// → { alias } or { alias: "", reason }. `find(title)` gives the looked-up article or null.
function judge({ name, title, url }, find) {
  const fileName = fileKey(sanitizeObsidianFileName(title).replace(/\.md$/, ""));
  const options = forms(name);
  if (!options.length) return { alias: "", reason: "not a name" };
  if (title && options.some((form) => fileKey(form) === fileName)) return { alias: "", reason: "same as the title" };
  for (const form of options) {
    const article = find(form);
    const fits = article
      ? isAbout(article, url)
      : /[\p{Lu}\d]/u.test(name) && variants(form).every((other) => !find(other) || isAbout(find(other), url));
    if (fits) return { alias: form };
  }
  return { alias: "", reason: "too general: Wikipedia uses it for something else" };
}

// Judge many at once. items: [{ name, title, url }]; `url` is the note's Wikipedia article,
// "" when it isn't chosen yet. `lookup(titles)` resolves to `find`.
async function judgeWordings(items, lookup) {
  const titles = items.flatMap((item) => forms(item.name).flatMap((form) => [form, ...variants(form)]));
  const find = titles.length ? await lookup([...new Set(titles)]) : () => null;
  return items.map((item) => judge(item, find));
}

module.exports = { judgeWordings };
