// Which names AutoBacklink (the Obsidian plugin) links to a note by itself, so this app
// doesn't write aliases that add nothing. Shared by the browser (loaded before app.js,
// exposes window.YTNGLinkNames), the server and the Node tests. No DOM, no network.
//
// The rules follow the plugin's own code (pipeline/variants.ts and orchestrator.ts, 1.7.0):
//   - the title and every alias, whatever the case, quote style, or hyphen for a space
//   - the title without its words in parentheses: "UK" for "UK (United Kingdom)". The plugin
//     asks its AI whether the context fits, and it asks the same with "UK" as an alias.
//     The words inside ("United Kingdom") are not a name, so they do need an alias.
//   - the plurals of all of these
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.YTNGLinkNames = api;
})(typeof self !== "undefined" ? self : this, function () {
  // A title as the note's file name holds it ("AC/DC" is saved as "AC DC").
  function fileTitle(rawTitle) {
    return String(rawTitle || "")
      .replace(/[\x00-\x1f\x80-\x9f]/g, "")
      .replace(/[\\/:*?"<>|#[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[.\s]+$/g, "");
  }

  // "UK (United Kingdom)" -> "UK"; "" without parentheses at the end.
  function withoutParentheses(title) {
    return /^(.+?)\s*\([^()]+\)\s*$/.exec(title)?.[1].trim() || "";
  }

  // "A-10" and "Sit-in" keep their hyphen: "a 10 percent cut" and "sit in the room" are
  // ordinary words.
  const PARTICLE = /^(?:in|on|off|up|out|by|down|over|through|to|at)$/i;
  function keepsHyphen(s) {
    const m = /^([\p{L}\p{N}]+)[-‐‑–]([\p{L}\p{N}]+)$/u.exec(s);
    return Boolean(m) && (m[1].length === 1 || PARTICLE.test(m[1]) || PARTICLE.test(m[2]));
  }

  // One spelling for names that differ only in case and punctuation.
  function nameKey(raw) {
    const s = String(raw || "").normalize("NFC").trim().toLowerCase()
      .replace(/[‘’ʼ′]/g, "'").replace(/[“”„]/g, '"').replace(/[‐‑]/g, "-");
    if (keepsHyphen(s)) return s.replace(/–/g, "-");
    return s
      .replace(/\s+[-–—]\s+/g, "\0")
      .replace(/(?<=[\p{L}\p{N}])[-–](?=[\p{L}\p{N}])/gu, " ")
      .replace(/–/g, "-")
      .replace(/\s+/g, " ")
      .replace(/\0/g, " - ");
  }

  // The regular plurals of a name ("weapon of war" takes it on the first word). The plugin
  // also knows irregular ones ("mice"); missing one here only means a spare alias.
  function plurals(name) {
    const of = name.search(/\sof\s/i);
    const stem = of < 0 ? name : name.slice(0, of);
    const at = /[\p{L}\p{N}]+$/u.exec(stem);
    if (!at) return [];
    const word = at[0];
    const lower = word.toLowerCase();
    let forms;
    if (/\p{N}/u.test(word)) forms = !/\p{L}/u.test(name) || /^(?:1\d|20)\d\d$/.test(word) ? [] : [`${word}s`];
    else if (/^\p{Lu}{2,}$/u.test(word)) forms = /(?:[SXZ]|CH|SH)$/.test(word) ? [`${word}es`, `${word}s`] : [`${word}s`];
    else if (word === name && word.length < 3) forms = [];
    else if (/sis$/.test(lower)) forms = [`${word.slice(0, -2)}es`];
    else if (/(?:ss|us|as|is|x|z|ch|sh)$/.test(lower)) forms = [`${word}es`];
    else if (lower.endsWith("s")) forms = []; // a plural already, or a name
    else if (/[^aeiou]y$/.test(lower)) forms = [`${word.slice(0, -1)}ies`, `${word}s`];
    else if (/[^aeiou]o$/.test(lower)) forms = [`${word}es`, `${word}s`];
    else if (/man$/.test(lower)) forms = [`${word.slice(0, -2)}en`, `${word}s`];
    else forms = [`${word}s`];
    return forms.map((form) => stem.slice(0, at.index) + form + name.slice(stem.length));
  }

  // Does a note with this title (its file name) and these aliases answer to `name` already?
  function answersTo({ title = "", aliases = [] }, name) {
    const key = nameKey(name);
    return Boolean(key) && [title, withoutParentheses(title), ...aliases]
      .map((known) => String(known || "").trim())
      .some((known) => known && [known, ...plurals(known)].some((form) => nameKey(form) === key));
  }

  return { fileTitle, answersTo };
});
