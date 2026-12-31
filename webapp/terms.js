// Proper-noun helpers for the term finder, shared by the browser (loaded before app.js,
// exposes window.YTNGTerms) and the server and Node tests (require). No DOM, no network.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.YTNGTerms = api;
})(typeof self !== "undefined" ? self : this, function () {
  const MAX_NAMES = 100; // a 3-5 paragraph summary has 40 at the most; this only stops a runaway reply

  // A summary as plain words: links become their text, and highlights, bold and escapes go.
  // Highlighting a note, or linking it with [[Note|its own words]], doesn't change this text:
  // a note without a YouTube link is recognized by it (lib/video-note.js).
  function plainSummary(markdown) {
    return String(markdown || "")
      .replace(/\r\n?/g, "\n")
      .replace(/!?\[\[([^\]|\n]*)(?:\|([^\]\n]*))?\]\]/g, (m, target, text) => text || target)
      .replace(/\[([^\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
      .replace(/<\/?[A-Za-z][^>\n]*>/g, "")
      .replace(/\*\*|__|==|`/g, "")
      .replace(/(^|[^\w*])\*(?=\S)([^*\n]+?)\*(?![\w*])/g, "$1$2")
      .replace(/\\([\\#*_[\]`])/g, "$1")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .trim();
  }

  // What to list, for both the finder's own call and the combined tagging call.
  const NAME_RULES =
    "every proper noun in the summary that could have its own Wikipedia article: people, companies, " +
    "organizations, places, products, vehicles, creative works, events, laws and named technologies. " +
    "Leave out the video's own title and channel, plain dates, and adjectives such as \"American\". " +
    "List each thing once, by the fullest name the summary uses. Each entry is an object with " +
    "\"name\" (copied exactly from the summary, without a possessive 's), " +
    "\"article\" (the title of the English Wikipedia article for what it means HERE, " +
    "e.g. \"Mercury (planet)\" or \"Mercury (automobile)\") and " +
    "\"type\" (\"business\" for a company or other organization, otherwise \"term\")";

  function buildNameMessages({ title, summary }) {
    return [
      { role: "system", content: "You list the proper nouns in a text. Use only names the text contains." },
      {
        role: "user",
        content:
          `List ${NAME_RULES}.\n` +
          "Respond with ONLY a JSON array of those objects, nothing else. If there are none, return [].\n\n" +
          `Video Title: ${title || ""}\n\nSUMMARY:\n${plainSummary(summary).slice(0, 12000)}`
      }
    ];
  }

  const squash = (s) => String(s || "").replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

  // Keep only usable entries: a name the summary really contains, once, with a clean
  // article title and a known type.
  function cleanNames(list, summary) {
    const text = squash(plainSummary(summary)).toLowerCase();
    const seen = new Set();
    const out = [];
    for (const item of Array.isArray(list) ? list : []) {
      const raw = typeof item === "string" ? { name: item } : item || {};
      const name = squash(typeof raw.name === "string" ? raw.name : "").replace(/^[",;:]+|[",;:]+$/g, "").trim();
      const key = name.toLowerCase();
      if (name.length < 2 || name.length > 120 || seen.has(key) || !text.includes(key)) continue;
      seen.add(key);
      // '#', '|', '[' … can't be in a title and would change the lookup
      const article = squash(typeof raw.article === "string" ? raw.article : "").replace(/_/g, " ");
      out.push({
        name,
        article: article && article.length <= 200 && !/[#<>[\]|{}]/.test(article) ? article : name,
        type: String(raw.type || "").toLowerCase() === "business" ? "business" : "term"
      });
      if (out.length >= MAX_NAMES) break;
    }
    return out;
  }

  function stripFences(rawText) {
    return String(rawText || "").replace(/```(?:json)?/gi, "").trim();
  }

  function preview(text) {
    const t = text.replace(/\s+/g, " ").slice(0, 120);
    return t ? `"${t}"` : "(empty reply)";
  }

  // The reply to buildNameMessages. An empty or broken reply throws, so it is never taken
  // for "this note has no proper nouns"; [] is how the model says that.
  function parseNames(rawText, summary) {
    const text = stripFences(rawText);
    const start = text.indexOf("[");
    const end = text.lastIndexOf("]");
    let list = null;
    try {
      if (start >= 0 && end > start) list = JSON.parse(text.slice(start, end + 1));
    } catch { /* reported below */ }
    if (!Array.isArray(list)) throw new Error(text ? `AI reply was not a JSON list: ${preview(text)}` : "the AI sent back an empty reply");
    return cleanNames(list, summary);
  }

  // The array that follows `"key":`, as text, or "". Reads brackets outside strings, so it
  // still finds a complete first list when the rest of the reply was cut off.
  function arrayAfterKey(text, key) {
    const at = new RegExp(`"${key}"\\s*:\\s*\\[`).exec(text);
    if (!at) return "";
    const start = at.index + at[0].length - 1;
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (ch === "\\") i += 1;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === "[") depth += 1;
      else if (ch === "]") {
        depth -= 1;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
    return "";
  }

  // Reply of the combined tagging call: {"tags": [...], "names": [...]}. The two halves
  // stand alone: a bad name list never costs the note its tags. `tagText` goes to
  // validateTagSelection; `names` is null when the note still has to be scanned.
  function splitTagReply(rawText, summary) {
    const text = stripFences(rawText);
    const nameText = arrayAfterKey(text, "names");
    // no "tags" at all: a bare array is still a tag list, but the names must not pass for one
    const tagText = arrayAfterKey(text, "tags") || (nameText ? "" : text);
    if (!nameText) return { tagText, names: null };
    try {
      return { tagText, names: cleanNames(JSON.parse(nameText), summary) };
    } catch {
      return { tagText, names: null };
    }
  }

  return { MAX_NAMES, NAME_RULES, plainSummary, buildNameMessages, cleanNames, parseNames, splitTagReply };
});
