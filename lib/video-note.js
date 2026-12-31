// Reads the video notes this app writes (buildVideoNoteMarkdown in webapp/app.js).
const crypto = require("crypto");
const { plainSummary } = require("../webapp/terms");
const { parseVideoId } = require("./utils");

// A video note, wherever it was moved to. A video called "Concorde" is not a note about
// Concorde, so it never counts as one.
function isVideoNote(body) {
  return /^### Video Link:/m.test(body) && /^## Transcript:?\s*$/m.test(body);
}

function summaryOf(body) {
  const start = /^## Summary:?[^\S\n]*$/m.exec(body);
  if (!start) return "";
  const rest = body.slice(start.index + start[0].length);
  const end = /^## /m.exec(rest);
  return (end ? rest.slice(0, end.index) : rest).trim();
}

// The [[links]] in a summary: → [{ target, text }]
function linksOf(summary) {
  const links = [];
  for (const m of summary.matchAll(/\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]/g)) {
    const target = m[1].split("#")[0].split("/").pop().trim();
    if (target) links.push({ target, text: (m[2] || target).trim() });
  }
  return links;
}

// Identity of a note for the term finder: its video, which nothing done to the note's text
// changes. "" when the note has no YouTube link.
function videoId(body) {
  const at = body.lastIndexOf("### Video Link:");
  // the line under the heading, not a link further down in somebody's own notes
  const line = /^### Video Link:\s*(.*)/.exec(at < 0 ? "" : body.slice(at))?.[1] || "";
  const link = /https?:\/\/[^\s<>()\]]+/.exec(line);
  const id = link ? parseVideoId(link[0]) : "";
  return /^[\w-]{6,20}$/.test(id || "") ? `yt:${id}` : "";
}

// The identity before 1.14.0, and still the one of a note without a YouTube link: the
// summary's plain words. Linking can change those ("the Crickets" -> [[The Crickets]]).
function summaryId(summary) {
  const text = plainSummary(summary).replace(/\s+/g, " ");
  return text ? crypto.createHash("sha256").update(text).digest("hex").slice(0, 20) : "";
}

// `body` is the note without frontmatter, with "\n" line endings.
function readVideoNote(body) {
  const summary = summaryOf(body);
  return {
    id: videoId(body) || summaryId(summary),
    summaryId: summaryId(summary),
    date: /^####\s+(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?)/m.exec(body)?.[1].replace(/\s+/, " ") || "",
    channel: /^###### Channel:\s*(.*)$/m.exec(body)?.[1].trim() || "",
    summary,
    links: linksOf(summary)
  };
}

module.exports = { isVideoNote, readVideoNote, summaryId };
