// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHERE A REGISTERED MARK SITS IN THE TITLE: whole, begins, part, later, none, and unknown where nothing was compared.
// Every name here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { titleForms, formParts, positionIn, prepareForm, titlePositions, positionOf, POSITIONS, UNLISTED } from "../title-position.mjs";

const at = (mark, form) => positionIn(mark, prepareForm(form));

test("a slash with spaces around it separates forms; a bare slash does not", () => {
  assert.deepEqual(titleForms(["Velkoran: Mirrowen / Mirrowen: Velkoran"]), ["Velkoran: Mirrowen", "Mirrowen: Velkoran"]);
  assert.deepEqual(titleForms(["Velkoran/Mirrowen"]), ["Velkoran/Mirrowen"]);
  assert.deepEqual(titleForms(["Velkoran Mirrowen", "  Velkoran Mirrowen  ", ""]), ["Velkoran Mirrowen"], "the same form named twice is one form");
});

test("the closed list sets a part apart: a colon, a spaced dash of any length, a vertical bar, a bracketed tail", () => {
  assert.deepEqual(formParts("Velkoran: Mirrowen"), ["Velkoran", "Mirrowen"]);
  for (const dash of ["-", "–", "—"]) assert.deepEqual(formParts(`Velkoran ${dash} Mirrowen`), ["Velkoran", "Mirrowen"], dash);
  assert.deepEqual(formParts("Velkoran | Mirrowen"), ["Velkoran", "Mirrowen"]);
  assert.deepEqual(formParts("Velkoran (Mirrowen Saffrel)"), ["Velkoran", "Mirrowen Saffrel"]);
  assert.deepEqual(formParts("Velkoran-Mirrowen Saffrel"), ["Velkoran-Mirrowen Saffrel"], "an unspaced hyphen joins, it does not set apart");
  assert.deepEqual(formParts("Velkoran Mirrowen"), ["Velkoran Mirrowen"], "with no mark from the list the form is one part");
});

test("whole, then begins, then part, then later, then none: the first that holds wins", () => {
  assert.equal(at("Velkoran", "Velkoran"), "whole", "a one-word title: the word is the whole title, not only its first word");
  assert.equal(at("Velkoran Mirrowen", "Velkoran Mirrowen"), "whole");
  assert.equal(at("Velkoran", "Velkoran Mirrowen"), "begins");
  assert.equal(at("Mirrowen", "Velkoran Mirrowen"), "later");
  assert.equal(at("Saffrel", "Velkoran Mirrowen"), "none");
});

test("begins is any run of words from the start short of the whole; later is any run inside that does not open it", () => {
  assert.equal(at("Velkoran", "Velkoran Mirrowen Saffrel"), "begins");
  assert.equal(at("Velkoran Mirrowen", "Velkoran Mirrowen Saffrel"), "begins");
  assert.equal(at("Mirrowen", "Velkoran Mirrowen Saffrel"), "later");
  assert.equal(at("Mirrowen Saffrel", "Velkoran Mirrowen Saffrel"), "later", "with no part set apart, a later run is later, not a part");
  assert.equal(at("Velkoran Saffrel", "Velkoran Mirrowen Saffrel"), "none", "words that do not stand together in the title");
});

test("a part set apart: its first part begins the form, a whole later part is a part, a word inside one is later", () => {
  assert.equal(at("Velkoran", "Velkoran: Mirrowen Saffrel"), "begins");
  assert.equal(at("Mirrowen Saffrel", "Velkoran: Mirrowen Saffrel"), "part");
  assert.equal(at("Saffrel", "Velkoran: Mirrowen Saffrel"), "later", "a later word inside a later part is a later word");
  assert.equal(at("Mirrowen", "Velkoran: Mirrowen Saffrel"), "later");
  assert.equal(at("Mirrowen Saffrel", "Velkoran (Mirrowen Saffrel)"), "part", "a bracketed tail is a later part");
  assert.equal(at("Mirrowen", "Velkoran - Mirrowen"), "part", "a one-word later part is a part, not only a later word");
  // A several-word first part begins the form whole, and so does its first word alone (design, 2026-12-08).
  assert.equal(at("Velkoran Dunmere", "Velkoran Dunmere: Mirrowen"), "begins");
  assert.equal(at("Velkoran", "Velkoran Dunmere: Mirrowen"), "begins");
  assert.equal(at("Dunmere", "Velkoran Dunmere: Mirrowen"), "later");
});

test("equality ignores case, spacing, punctuation, styling, accents and full-width letters", () => {
  assert.equal(at("VELKORAN", "Velkoran Mirrowen"), "begins");
  assert.equal(at("VEL KORAN", "Velkoran Mirrowen"), "begins", "held as two words");
  assert.equal(at("Vel-Koran!", "Velkoran Mirrowen"), "begins", "punctuated");
  assert.equal(at("Vélkoràn", "Velkoran Mirrowen"), "begins", "accented");
  assert.equal(at("ＶＥＬＫＯＲＡＮ", "Velkoran Mirrowen"), "begins", "full-width");
  assert.equal(at("velkoran mirrowen", "VELKORAN: MIRROWEN"), "whole", "the whole form, its colon folded away");
});

test("a near spelling, a longer mark and a several-name mark are none", () => {
  assert.equal(at("Velkoren", "Velkoran Mirrowen"), "none", "near spelling");
  assert.equal(at("Velkoran Mirrowen Saffrel", "Velkoran Mirrowen"), "none", "longer mark");
  assert.equal(at("Velkoranix", "Velkoran Mirrowen"), "none", "the word with more letters");
  assert.equal(at("VELKORAN & SAFFREL", "Velkoran Mirrowen"), "none", "a mark listing several names is not split");
  assert.equal(at("VELKORAN, SAFFREL", "Velkoran Mirrowen"), "none");
});

test("a mark with text in a script the title does not use is unknown: code cannot tell the word from other words there", () => {
  assert.equal(at("VELKORAN 维尔科兰", "Velkoran Mirrowen"), "unknown", "the word beside another script");
  assert.equal(at("维尔科兰", "Velkoran Mirrowen"), "unknown", "another script alone");
  assert.equal(at("ВЕЛКОРАН", "Velkoran Mirrowen"), "unknown");
  assert.equal(at("维尔科兰", "维尔科兰 Mirrowen"), "begins", "a title in that script compares as written");
  assert.equal(at("VELʼKORAN", "Velkoran Mirrowen"), "begins", "a letter no script owns, a modifier apostrophe, leaves the mark Latin");
  assert.equal(at("ВЕЛКОРАН", "Велкоран Мирровен"), "begins", "case is folded in another script too");
});

test("no letter is dropped from the comparison, and a capital sharp s folds as the small one does (design review, 2026-12-08)", () => {
  assert.equal(at("AẞA", "AßA"), "whole", "ẞ and ß are one letter in two cases");
  assert.equal(at("AẞA", "ASSA"), "whole", "both fold to ss");
  assert.equal(at("AẞA", "AA"), "none", "the sharp s is a letter, not nothing");
  assert.equal(at("AđA", "AA"), "none", "a letter the fold cannot map is kept");
  assert.equal(at("Velkorađ", "Velkorad Mirrowen"), "none");
  assert.equal(at("ÆLKORAN", "aelkoran Mirrowen"), "begins", "a special letter still folds");
});

test("a mark in a script the module does not name is unknown, even against a title in another unnamed script", () => {
  assert.equal(at("ក", "ሀ"), "unknown", "Khmer against Ethiopic: two scripts, now both named");
  assert.equal(at("ក", "ក"), "whole", "the same named script compares as written");
  assert.equal(at("Ꭰ", "Ꮃ"), "unknown", "two letters of a script the list does not name are not known to be one script");
  assert.equal(at("Ꭰ", "Ꭰ"), "unknown", "even the same unnamed letters are left to the writer");
});

test("a record with no mark text is unknown, never none", () => {
  assert.equal(at("", "Velkoran Mirrowen"), "unknown");
  assert.equal(at(null, "Velkoran Mirrowen"), "unknown");
  const doc = titlePositions([{ record_id: "/mark/xx/A1", mark_text: null }], ["Velkoran Mirrowen"]);
  assert.equal(positionOf(doc, "/mark/xx/a1", "Velkoran Mirrowen"), "unknown");
});

test("an order with no title computes nothing: every record is unknown", () => {
  const doc = titlePositions([{ record_id: "/mark/xx/A1", mark_text: "Velkoran" }], []);
  assert.equal(doc.state, "unknown");
  assert.deepEqual(doc.records, {});
  assert.equal(positionOf(doc, "/mark/xx/A1", "Velkoran"), "unknown");
});

test("no position file at all reads unknown, so older data acquires no false 'none'", () => {
  assert.equal(positionOf(null, "/mark/xx/A1", "Velkoran Mirrowen"), "unknown");
  assert.equal(positionOf(undefined, "/mark/xx/A1", "Velkoran Mirrowen"), "unknown");
  assert.equal(positionOf({}, "/mark/xx/A1", "Velkoran Mirrowen"), "unknown");
});

test("each form of the title carries its own position; ids are compared without case", () => {
  const records = [
    { record_id: "/mark/xx/A1", mark_text: "Velkoran" },
    { record_id: "/mark/xx/B2", mark_text: "MIRROWEN" },
    { record_id: "/mark/xx/C3", mark_text: "Saffrel" },
    { record_id: "/mark/xx/D4", mark_text: "" },
  ];
  const doc = titlePositions(records, ["Velkoran: Mirrowen / Mirrowen: Velkoran"]);
  assert.equal(doc.state, "computed");
  assert.deepEqual(doc.forms.map((f) => f.form), ["Velkoran: Mirrowen", "Mirrowen: Velkoran"]);
  assert.deepEqual(doc.records["/mark/xx/a1"].positions, { "Velkoran: Mirrowen": "begins", "Mirrowen: Velkoran": "part" });
  assert.deepEqual(doc.records["/mark/xx/b2"].positions, { "Velkoran: Mirrowen": "part", "Mirrowen: Velkoran": "begins" });
  assert.equal(doc.records["/mark/xx/c3"], undefined, "a record that is none in every form is not listed");
  assert.deepEqual(doc.records["/mark/xx/d4"].positions, { "Velkoran: Mirrowen": "unknown", "Mirrowen: Velkoran": "unknown" });
  assert.equal(positionOf(doc, "/MARK/XX/A1", "Mirrowen: Velkoran"), "part");
  assert.equal(positionOf(doc, "/mark/xx/C3", "Velkoran: Mirrowen"), UNLISTED);
  assert.equal(positionOf(doc, "/mark/xx/A1", "a form the order does not name"), "unknown");
  for (const r of Object.values(doc.records)) for (const p of Object.values(r.positions)) assert.ok(POSITIONS.includes(p), p);
});
