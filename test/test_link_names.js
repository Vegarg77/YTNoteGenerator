const test = require("node:test");
const assert = require("node:assert");
const { fileTitle, answersTo, shortForm, shortTitle } = require("../webapp/link-names");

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

test("shortForm: the part of a title that a name consists of", () => {
  for (const [name, title, short] of [
    ["Colonia", "Colonia del Sacramento", "Colonia"], ["Damen", "Damen Group", "Damen"], ["the Damen", "Damen Group", "Damen"],
    ["Mustang", "Ford Mustang", "Mustang"], ["Corvettes", "Chevrolet Corvette", "Corvette"], ["HEMI", "Chrysler Hemi engine", "Hemi"],
    ["Mach 1", "Ford Mustang Mach 1", "Mach 1"], ["Apple", "Apple Inc.", "Apple"], ["Hollywood", "Hollywood, Los Angeles", "Hollywood"],
    ["iPhone", "Apple iPhone", "iPhone"], ["hot rod", "American hot rod", "Hot rod"],
    // the whole title, other words, or only what follows a comma
    ["Damen Group", "Damen Group", ""], ["Damen Shipyards", "Damen Group", ""], ["Sacramento Colonia", "Colonia del Sacramento", ""],
    ["Texas", "Paris, Texas", ""], ["Col", "Colonia del Sacramento", ""], ["", "Damen Group", ""], ["Damen", "", ""],
    // says what it is, not which one
    ["the Group", "Damen Group", ""], ["University", "University of Kentucky", ""],
    // no second pair of parentheses
    ["Corvette", "Chevrolet Corvette (C3)", ""]
  ]) assert.strictEqual(shortForm(name, title), short, `${name} in ${title}`);
});

test("shortTitle: AutoBacklink reads the short name from it, and the full name is still to add", () => {
  const title = shortTitle("Colonia", "Colonia del Sacramento");
  assert.strictEqual(title, "Colonia (Colonia del Sacramento)");
  check({ title }, ["Colonia"], ["Colonia del Sacramento"]);
  assert.strictEqual(shortTitle("iPhone", "Apple iPhone"), "iPhone (Apple iPhone)");
  assert.strictEqual(shortTitle("", "Damen Group"), "");
  assert.strictEqual(shortTitle("Damen", "Damen Shipyards Group (company)"), "");
  assert.strictEqual(shortTitle("Foo", "Damen Group"), "");
});
