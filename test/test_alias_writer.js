const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { addAliases, addNames, hasName } = require("../lib/alias-writer");

test("addNames: only the aliases property changes", () => {
  const cases = [
    // [before, after]
    ["---\naliases:\n  - \"A\"\n  - B\ntags: [x]\n---\nBody\n", "---\naliases:\n  - \"A\"\n  - B\n  - \"N: 1\"\ntags: [x]\n---\nBody\n"],
    ["---\ntags: [x]\naliases:\n- A\n---\nBody", "---\ntags: [x]\naliases:\n- A\n- \"N: 1\"\n---\nBody"],
    ["---\naliases: []\ndate: 2026-01-01\n---\n", "---\naliases:\n  - \"N: 1\"\ndate: 2026-01-01\n---\n"],
    ["---\naliases:\n---\nBody", "---\naliases:\n  - \"N: 1\"\n---\nBody"],
    ["---\naliases: [A, \"b, c\"]\n---\nBody", "---\naliases: [A, \"b, c\", \"N: 1\"]\n---\nBody"],
    ["---\naliases: [\"a]b\"]\n---\nBody", "---\naliases: [\"a]b\", \"N: 1\"]\n---\nBody"],
    ["---\n# mine\ndate: 1\nnested:\n  a: 1\n---\n---\nBody", "---\n# mine\ndate: 1\nnested:\n  a: 1\naliases:\n  - \"N: 1\"\n---\n---\nBody"],
    ["No properties.\n---\n", "---\naliases:\n  - \"N: 1\"\n---\nNo properties.\n---\n"],
    ["", "---\naliases:\n  - \"N: 1\"\n---\n"],
    ["\uFEFF---\r\naliases:\r\n  - A\r\n---\r\nBody\r\nMixed\n", "\uFEFF---\r\naliases:\r\n  - A\r\n  - \"N: 1\"\r\n---\r\nBody\r\nMixed\n"]
  ];
  for (const [before, after] of cases) assert.strictEqual(addNames(before, ["N: 1"]), after);
  assert.strictEqual(addNames("---\naliases: []\n---\n", ['Say "hi"', "C#"]), "---\naliases:\n  - \"Say \\\"hi\\\"\"\n  - \"C#\"\n---\n");
});

test("addNames: a property it can't read for certain is refused", () => {
  for (const text of [
    "---\naliases: A\n---\n",                       // plain text, maybe with commas
    "---\naliases: [A,\n  B]\n---\n",               // a list over two lines
    "---\naliases: [A] # mine\n---\n",
    "---\naliases: [A] # [mine]\n---\n",
    "---\naliases:\n  - A\n    more\n---\n",
    "---\naliases:\n  - A\n  # mine\n  - B\n---\n",
    "---\nalias: [A]\n---\n",
    "---\naliases: [A]\nalias: [B]\n---\n",
    "---\naliases: [A, ]\n---\n",
    "---\nJust a line across the page.\n---\nText", // not properties
    "---\ndate: 1\n"                                // never closed
  ]) assert.throws(() => addNames(text, ["N"]), /propert/, text);
});

test("hasName: case, quotes, hyphens and a plural are the same name", () => {
  const note = { title: "Abrams tank", aliases: ["Sagan’s number", "F-16"] };
  for (const name of ["abrams tank", "Abrams tanks", "Sagan's number", "f 16"]) assert.ok(hasName(note, name), name);
  for (const name of ["Abrams", "F-15", "Abrams tank destroyer"]) assert.ok(!hasName(note, name), name);
});

const NOTE = "---\naliases: []\n---\nBody\n";
const ADDED = "---\naliases:\n  - \"N\"\n---\nBody\n";
function tempNote(text = NOTE, ageMs = 60000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ytng-alias-"));
  const file = path.join(dir, "Note.md");
  fs.writeFileSync(file, text, { mode: 0o640 });
  const at = new Date(Date.now() - ageMs);
  fs.utimesSync(file, at, at);
  return { file, read: () => fs.readFileSync(file, "utf8"), done: () => fs.rmSync(dir, { recursive: true }) };
}
const yes = () => true;

test("addAliases: writes once, keeps the file's mode, adds nothing twice", async () => {
  const note = tempNote();
  try {
    const both = await Promise.all([addAliases(note.file, ["N", "n"], yes, { quietMs: 1 }), addAliases(note.file, ["N"], yes, { quietMs: 1 })]);
    assert.deepStrictEqual(both.map((r) => r.added), [["N"], []]);
    assert.strictEqual(note.read(), ADDED);
    assert.strictEqual(fs.statSync(note.file).mode & 0o777, 0o640);
  } finally {
    note.done();
  }
});

test("addAliases: the note is checked as it is on disk; a refused one isn't touched", async () => {
  for (const [text, check, reason] of [
    [NOTE, (now) => now.title === "Other", /no longer looks like/],
    ["---\naliases: A, B\n---\n", yes, /isn't a list/],
    [Buffer.from([0x61, 0xff, 0x62]), yes, /plain text/]
  ]) {
    const note = tempNote(text);
    try {
      const before = fs.readFileSync(note.file);
      await assert.rejects(addAliases(note.file, ["N"], check), reason);
      assert.ok(fs.readFileSync(note.file).equals(before));
    } finally {
      note.done();
    }
  }
});

test("addAliases: waits until a note that is being edited is quiet, and keeps the edit", async () => {
  for (const age of [0, -3600000]) { // just now, or saved by a device whose clock is ahead
    const note = tempNote(NOTE, age);
    try {
      const adding = addAliases(note.file, ["N"], yes, { quietMs: 300 });
      setTimeout(() => fs.writeFileSync(note.file, NOTE + "Typed just now\n"), 150);
      assert.deepStrictEqual((await adding).added, ["N"]);
      assert.strictEqual(note.read(), ADDED + "Typed just now\n");
    } finally {
      note.done();
    }
  }
});

test("addAliases: an edit that lands during the write is kept, and gets the alias too", async () => {
  // swapped: a sync program renames a newer file into place; typed: the same file is written
  for (const how of ["swapped", "typed"]) {
    const note = tempNote();
    const newer = NOTE + "From the phone\n";
    let calls = 0;
    try {
      const check = () => { // runs between reading the note and writing it
        calls += 1;
        if (calls > 1) return true;
        if (how === "typed") fs.writeFileSync(note.file, newer);
        else {
          fs.writeFileSync(`${note.file}.new`, newer);
          fs.renameSync(`${note.file}.new`, note.file);
        }
        return true;
      };
      assert.deepStrictEqual((await addAliases(note.file, ["N"], check, { quietMs: 50 })).added, ["N"]);
      assert.strictEqual(note.read(), ADDED + "From the phone\n", how);
    } finally {
      note.done();
    }
  }
});

test("addAliases: a note that is being edited doesn't hold up another", async () => {
  const [busy, quiet] = [tempNote(NOTE, 0), tempNote()];
  try {
    const order = [];
    await Promise.all([
      addAliases(busy.file, ["N"], yes, { quietMs: 400 }).then(() => order.push("busy")),
      addAliases(quiet.file, ["N"], yes, { quietMs: 400 }).then(() => order.push("quiet"))
    ]);
    assert.deepStrictEqual(order, ["quiet", "busy"]);
  } finally {
    busy.done();
    quiet.done();
  }
});

test("addAliases: gives up on a note that never gets quiet", async () => {
  const note = tempNote(NOTE, 0);
  const typing = setInterval(() => fs.writeFileSync(note.file, NOTE), 10);
  try {
    await assert.rejects(addAliases(note.file, ["N"], yes, { quietMs: 80 }), /being edited/);
  } finally {
    clearInterval(typing);
    assert.strictEqual(note.read(), NOTE);
    note.done();
  }
});
