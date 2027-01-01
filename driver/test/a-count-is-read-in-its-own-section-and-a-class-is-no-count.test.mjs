// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE COUNT CHECK COMPARES COUNTS OF ONE THING. "N registrations" or "N marks" cited for the same owner must agree, and a
// report that says an owner holds 3 in one place and 5 in another still fails. But a class of goods is not a count, and an
// owner is named in the count's own section, in its own words: a name above a heading belongs to the section above, and a
// word inside a page address is no name. One class takes one number, so a real count after "class 9," is still read. Read across those, one mark was given three counts that counted a class, one
// group's size and another's, and the reader was told a figure disagreed when none did.

import { test } from "node:test";
import assert from "node:assert/strict";
import { countingChecks } from "../predelivery-lint.mjs";

const check = (report) => countingChecks({ report })[0];

test("a class number, a group's size and a section's size are not three counts of one mark", () => {
  const report = [
    "### Full detail",
    "- **Risk assessment.** Manageable (Chile only). The ZORBEX name is the same, but the only Chilean class 9 registration has no goods on file.",
    "",
    "# Also on the register",
    "**Unverified — ZORBEX** — 2 registrations.",
    "- **ZORBEX** — Unverified · Manageable",
    "",
    "Seen at https://store.example.com/app/123/ZORBEX/",
    "# Reasoned negatives",
    "**Distinguished on the mark itself** — 3 marks.",
    "- **ZORBEX FLEX** — Quillon Audio Ltd.",
  ].join("\n");
  const c = check(report);
  assert.equal(c.pass, true, c.detail);
});

test("a class is never read as a count: one class takes one number, and classes take a list", () => {
  for (const words of ["class 9 registration", "Class 41 marks", "class 9/28 marks", "classes 9 and 28 registrations",
    "classes 9, 28 and 41 registrations", "Classes 9 & 28 marks", "classes 9/28 registrations", "classes 9, 28, 41 marks", "classes 9 or 28 marks"]) {
    const report = `Nelvor Trading Ltd holds the ${words} in Chile.\n\nNelvor Trading Ltd holds 4 registrations in all.`;
    const c = check(report);
    assert.equal(c.pass, true, `${words}: ${c.detail}`);
  }
});

test("a real count after a single class is still read, in the singular and the plural", () => {
  for (const [words, n] of [["in class 9, 12 registrations", "12"], ["in class 9, 1 registration", "1"], ["in class 9 and 12 marks", "12"],
    ["in class 41, 7 marks", "7"]]) {
    const report = `Nelvor Trading Ltd holds, ${words}, on the register.\n\nNelvor Trading Ltd holds 3 registrations in all.`;
    const c = check(report);
    assert.equal(c.pass, false, `${words}: the count after the class was skipped`);
    assert.match(c.detail, new RegExp(`\\b${n} vs 3\\b|\\b3 vs ${n}\\b`), words);
  }
  // After a list of classes, closed at its "and" or "or", the number that follows is the count.
  for (const words of ["in classes 9 and 28, 12 registrations", "in classes 9, 28 or 41, 12 marks"]) {
    const listed = `Nelvor Trading Ltd holds, ${words}.\n\nNelvor Trading Ltd holds 3 registrations in all.`;
    assert.equal(check(listed).pass, false, `${words}: the count after a list of classes was skipped`);
    assert.match(check(listed).detail, /\b12 vs 3\b|\b3 vs 12\b/, words);
  }
});

test("two different counts of the same owner still fail, with ordinary labels and links beside them", () => {
  const report = [
    "## Also on the register",
    "**Quillon Audio Ltd** holds 3 live registrations (https://register.example.org/owner/quillon).",
    "",
    "## Quillon Audio Ltd",
    "5 live registrations, the earliest from 2019; see https://register.example.org/mark/AB123.",
  ].join("\n");
  const c = check(report);
  assert.equal(c.pass, false);
  assert.match(c.detail, /counted differently across surfaces: 3 vs 5/);
});

test("an owner named in a section's own heading still owns the count beneath it", () => {
  const agree = "## Quillon Audio Ltd\n- 4 registrations on the register.\n\nLater: Quillon Audio Ltd holds 4 registrations.";
  assert.equal(check(agree).pass, true, check(agree).detail);
  const differ = "## Quillon Audio Ltd\n- 4 registrations on the register.\n\nLater: Quillon Audio Ltd holds 6 registrations.";
  assert.equal(check(differ).pass, false);
  assert.match(check(differ).detail, /4 vs 6/);
});

test("a word inside a page address owns no count, and a name above a heading owns none below it", () => {
  const inAddress = "Listed at https://store.example.com/app/9/ZORBEX/ — 2 marks.\n\nZORBEX — 7 marks in the crowd.";
  assert.equal(check(inAddress).pass, true, check(inAddress).detail);
  const acrossHeading = "Nelvor Trading Ltd is discussed above.\n# Reasoned negatives\n— 3 marks.\n\nNelvor Trading Ltd holds 8 registrations.";
  assert.equal(check(acrossHeading).pass, true, check(acrossHeading).detail);
  // The same two counts in one section still disagree.
  const sameSection = "Nelvor Trading Ltd holds 3 marks.\n\nNelvor Trading Ltd holds 8 registrations.";
  assert.equal(check(sameSection).pass, false);
});
