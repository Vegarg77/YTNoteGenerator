const test = require("node:test");
const assert = require("node:assert");
const { fileTitle, answersTo } = require("../webapp/link-names");

const check = (note, yes, no) => {
  for (const name of yes) assert.ok(answersTo(note, name), `${note.title} answers to ${name}`);
  for (const name of no) assert.ok(!answersTo(note, name), `${note.title} doesn't answer to ${name}`);
};

test("answersTo: case, quotes, hyphens and a plural are the same name", () => {
  check({ title: "Abrams tank", aliases: ["Sagan’s number", "F-16", "Colt Single-Action Army"] },
    ["abrams tank", "Abrams tanks", "Sagan's number", "F‑16s", "Colt Single Action Army"],
    ["Abrams", "F-15", "Abrams tank destroyer", ""]);
  // "a 10 percent cut" is not the plane
  check({ title: "A-10" }, ["A‑10", "A–10", "a-10s"], ["A 10"]);
});

test("answersTo: the title without its parentheses, but not the words in them", () => {
  check({ title: "UK (United Kingdom)" }, ["UK", "uk", "UK (United Kingdom)"], ["United Kingdom", "U.K.", "Britain"]);
  check({ title: "Trump (Donald Trump)" }, ["Trump", "Trumps"], ["Donald Trump", "Donald J. Trump"]);
  check({ title: "Sit-in (protest)" }, ["Sit-in", "sit-ins"], ["Sit in"]);
  check({ title: "SUV (sport utility vehicle)" }, ["SUVs"], ["sport utility vehicle"]);
  // parentheses anywhere else are part of the name, as they are for the plugin
  check({ title: "Visa (card) fees" }, [], ["Visa"]);
  check({ title: "(Untitled)" }, ["(Untitled)"], ["Untitled"]);
  // an alias is a name as it stands
  check({ title: "Britain", aliases: ["UK (United Kingdom)"] }, [], ["UK"]);
});

test("answersTo: plurals", () => {
  const plural = (title, ...forms) => check({ title }, forms, []);
  plural("Weapon of mass destruction", "weapons of mass destruction");
  plural("Battery", "Batteries");
  plural("John Kennedy", "John Kennedys");
  plural("Apple Watch", "Apple Watches");
  plural("Fireman", "Firemen");
  plural("Potato", "Potatoes");
  plural("Crisis", "Crises");
  plural("IRS", "IRSes");
  // no plural of a plural or a year, and none in the other direction
  check({ title: "Abrams tanks" }, [], ["Abrams tank", "Abrams tankss", "Abrams tankses"]);
  check({ title: "1980" }, [], ["1980s"]);
});

test("fileTitle: what a file name can hold", () => {
  assert.strictEqual(fileTitle(" Chevrolet C/K: a [test]? "), "Chevrolet C K a test");
  assert.strictEqual(fileTitle("Apple Inc."), "Apple Inc");
  assert.strictEqual(fileTitle(undefined), "");
});
