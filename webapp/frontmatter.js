// Frontmatter helpers shared by the browser (loaded before app.js, exposes
// window.YTNGFrontmatter) and the Node tests (require). No DOM, no network, no deps.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.YTNGFrontmatter = api;
})(typeof self !== "undefined" ? self : this, function () {
  // The `aliases:` frontmatter lines for a note. No names keeps the existing one-line
  // "aliases: []"; otherwise a YAML block list, each name double-quoted (JSON string
  // escaping is valid YAML), so names with ":", "#", quotes or a leading "-" stay text.
  // Blank and repeated names (case-insensitive) are dropped.
  function formatAliasLines(aliases) {
    const seen = new Set();
    const names = [];
    for (const raw of Array.isArray(aliases) ? aliases : []) {
      const name = String(raw ?? "").replace(/\s+/g, " ").trim();
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
    if (!names.length) return ["aliases: []"];
    return ["aliases:", ...names.map((name) => `  - ${JSON.stringify(name)}`)];
  }

  return { formatAliasLines };
});
