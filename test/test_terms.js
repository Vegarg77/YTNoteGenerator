const test = require("node:test");
const assert = require("node:assert");

const { plainSummary, buildNameMessages, parseNames, splitTagReply, markTerms, termLook, MAX_NAMES } = require("../webapp/terms");
const { readVideoNote, summaryId } = require("../lib/video-note");
const { escapeInlineTags } = require("../webapp/tagging");

test("plainSummary: links, highlights, bold and escapes become plain words", () => {
  assert.strictEqual(
    plainSummary('**Boeing** and [[Airbus]] met [[ICC (International Criminal Court)|the ICC]].\r\n\r\n<mark style="background: #FFB86CA6;">Big</mark> ==news== \\#tag [link](https://x.org/a_(b)) *so* 2*3*4'),
    "Boeing and Airbus met the ICC.\n\nBig news #tag link so 2*3*4"
  );
  assert.strictEqual(plainSummary(undefined), "");
});

test("a note is known by its video, however its text was linked", () => {
  const body = (summary, link) => `## Summary:\n\n${summary}\n\n## Transcript:\n\nx\n\n### Video Link:\n\n${link}\n\n#VN`;
  const id = readVideoNote(body("the Crickets", "https://www.youtube.com/watch?v=abc-DEF_123&t=5")).id;
  assert.strictEqual(id, "yt:abc-DEF_123");
  assert.strictEqual(readVideoNote(body("[[The Crickets]]", "https://youtu.be/abc-DEF_123?si=x")).id, id);
  assert.strictEqual(readVideoNote(body("the Crickets", "gone\n\nSee https://youtu.be/otherVideo1")).id, summaryId("the Crickets"));
});

test("a note stays the same note after linking, highlighting and moving", () => {
  const before = summaryId("Boeing's rival Airbus sold **Abrams tanks** #1 #talk.");
  assert.strictEqual(summaryId(escapeInlineTags("Boeing's rival Airbus sold **Abrams tanks** #1 #talk.")), before);
  assert.strictEqual(summaryId("[[Boeing]]'s rival [[Biz/Airbus|Airbus]] sold **[[M1 Abrams|Abrams tanks]]** #1 <mark>#talk</mark>."), before);
  assert.notStrictEqual(summaryId("Boeing's rival Airbus sold tanks."), before);
  assert.strictEqual(summaryId("  "), "");
});

test("readVideoNote: summary, date, channel and links", () => {
  const body = "#### 2026-12-01  10:00\n\n###### Channel: Some One\n\n## Summary:\n\nOn [[a/Boeing#History|Boeing's past]].\n\n### Aside\nMore.\n\n## Transcript:\n\n[[Not this]]\n\n### Video Link:\n\nx\n\n#VN";
  const note = readVideoNote(body);
  assert.strictEqual(note.date, "2026-12-01 10:00");
  assert.strictEqual(note.channel, "Some One");
  assert.strictEqual(note.summary, "On [[a/Boeing#History|Boeing's past]].\n\n### Aside\nMore.");
  assert.deepStrictEqual(note.links, [{ target: "Boeing", text: "Boeing's past" }]);
});

const SUMMARY = "Boeing’s rival Airbus flew past Lou Gehrig's house. McDonald's too.";
const entry = (name, article = name, type = "term") => ({ name, article, type });

test("parseNames: keeps names the summary has, once, and cleans the rest", () => {
  const reply = "```json\n" + JSON.stringify([
    { name: "Boeing", article: "Boeing", type: "Business" },
    { name: "boeing", article: "Other", type: "term" },
    { name: "Invented", article: "Invented", type: "term" },
    { name: "McDonald's", article: "McDonald's", type: "business" },
    { name: "Airbus,", article: "Air#bus" },
    "Lou Gehrig",
    null, 7, { article: "x" }
  ]) + "\n```";
  assert.deepStrictEqual(parseNames(reply, SUMMARY), [
    entry("Boeing", "Boeing", "business"),
    entry("McDonald's", "McDonald's", "business"),
    entry("Airbus"),
    entry("Lou Gehrig")
  ]);
});

test("parseNames: [] is an answer; an empty, cut-off or chatty reply is a failure", () => {
  assert.deepStrictEqual(parseNames("[]", SUMMARY), []);
  assert.throws(() => parseNames("", SUMMARY), /empty reply/);
  assert.throws(() => parseNames('[{"name": "Boeing", "arti', SUMMARY), /not a JSON list/);
  assert.throws(() => parseNames("I can't help with that.", SUMMARY), /not a JSON list: "I can't help/);
});

test("parseNames: a runaway reply is capped", () => {
  const words = Array.from({ length: MAX_NAMES + 20 }, (_, i) => `Name${i}x`);
  assert.strictEqual(parseNames(JSON.stringify(words), words.join(" ")).length, MAX_NAMES);
});

test("splitTagReply: tags survive a broken name list, and the reverse", () => {
  const good = splitTagReply('{"tags": ["AI", "a]b"], "names": [{"name": "Boeing", "article": "Boeing", "type": "business"}]}', SUMMARY);
  assert.deepStrictEqual(JSON.parse(good.tagText), ["AI", "a]b"]);
  assert.deepStrictEqual(good.names, [entry("Boeing", "Boeing", "business")]);

  const cut = splitTagReply('{"tags": ["AI"], "names": [{"name": "Boeing", "art', SUMMARY);
  assert.strictEqual(cut.tagText, '["AI"]');
  assert.strictEqual(cut.names, null);

  assert.strictEqual(splitTagReply('{"names": []}', SUMMARY).tagText, "", "names are never read as tags");

  // the old bare array: tags still work, the note is just scanned later
  assert.deepStrictEqual(splitTagReply('["AI"]', SUMMARY), { tagText: '["AI"]', names: null });
  assert.deepStrictEqual(splitTagReply("", SUMMARY), { tagText: "", names: null });
});

test("buildNameMessages: sends the plain summary", () => {
  const [, user] = buildNameMessages({ title: "T", summary: "On [[M1 Abrams|Abrams tanks]]." });
  assert.match(user.content, /SUMMARY:\nOn Abrams tanks\.$/);
});

// "[0:Boeing] and ..." for the parts of one block
const show = (parts) => parts.map((p) => (p.term < 0 ? p.text : `[${p.term}:${p.parts ? show(p.parts) : p.text}]`)).join("");

test("markTerms: every place of a term, plurals and all its names", () => {
  const blocks = ["Elon Musk’s Boeing 747s beat Airbus.", "Musk sold a Boeing 747 (C++). Boeings, Airbuses and MuskRat."];
  const marked = markTerms(blocks, [["Elon Musk", "Musk"], ["Boeing 747"], ["Airbus"], ["C++"], ["Tesla"]]);
  assert.deepStrictEqual(marked.map(show), [
    "[0:Elon Musk]’s [1:Boeing 747s] beat [2:Airbus].",
    "[0:Musk] sold a [1:Boeing 747] ([3:C++]). Boeings, Airbuses and MuskRat."
  ]);
  assert.deepStrictEqual(markTerms(["Nothing here"], []), [[{ text: "Nothing here", term: -1 }]]);
});

test("markTerms: the longest name wins, and a name with no place of its own shows inside it", () => {
  const terms = [["Ford"], ["Ford Galaxie"], ["Galaxie 500 XL"], ["Galaxie"]];
  assert.deepStrictEqual(markTerms(["Ford made the Ford Galaxie and the Galaxie 500 XL."], terms).map(show),
    ["[0:Ford] made the [1:Ford [3:Galaxie]] and the [2:[3:Galaxie] 500 XL]."]);
});

test("markTerms: names are matched as written, and in any case only when that finds nothing", () => {
  assert.deepStrictEqual(markTerms(["The US told us: O’Brien’s"], [["US"], ["O'Brien"], ["the"]]).map(show), ["[2:The] [0:US] told us: [1:O’Brien]’s"]);
});

test("termLook: every term of a note has its own look", () => {
  const looks = Array.from({ length: MAX_NAMES }, (_, n) => termLook(n));
  assert.strictEqual(new Set(looks.map((l) => `${l.style}/${l.hue}`)).size, MAX_NAMES);
});
