// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — every manual that rates or reviews, read as text
//
// NO MANUAL SAYS A REGISTRATION OF THE TITLE CANNOT BE LOWERED. The manuals told the writer and the reviewer that others' use
// of the word, its meaning, the client's manner of use and the ordinary defences never lower a registration of the title
// or of its leading word, and asked for a reason only where one was rated low. The evidence decides now, both ways: the
// comparison of the marks, the goods, the territory, the owner's own use and any defence the facts support all stay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const SKILLS = fileURLToPath(new URL("../skills/", import.meta.url));
const manuals = readdirSync(SKILLS, { recursive: true }).filter((f) => f.endsWith(".md")).map((f) => [f.replaceAll("\\", "/"), readFileSync(SKILLS + f, "utf8").replace(/\s+/g, " ")]);
// Windows lists a nested file as `dir\name.md`; the names are compared in the one form this file writes them in.
const of = (f) => manuals.find(([n]) => n === f)[1];

test("no manual rules out lowering a registration of the title, or asks for a reason only when one is lowered", () => {
  assert.ok(manuals.length > 20, "premise: the manuals were read");
  for (const [f, text] of manuals)
    for (const gone of [/does not lower its likelihood/, /do not lower that registration for it/, /not against that registration/, /name the fact specific to that right that explains the result/, /none of those lowers it/,
      /it does not by itself reduce the likelihood/, /not a ceiling for such a registration/, /supplies no automatic ceiling/])
      assert.doesNotMatch(text, gone, `${f} still says: ${gone}`);
});

test("what the evidence has to show stays in each step that rates or reviews", () => {
  for (const f of ["clearance-search/firm-wide-reasoning.md", "clearance-search/synthesis-rules.md", "narrative-refutation/SKILL.md"])
    for (const kept of [/A position is not a rating/, /Judge every registration's goods and services against what the order states/, /never does, whichever word is the more distinctive/]) assert.match(of(f), kept, `${f} lost: ${kept}`);
  for (const f of ["narrative-refutation/SKILL.md", "knockout-assess/SKILL.md"]) assert.match(of(f), /shows that the owner trades in that field\./, f);
  assert.match(of("clearance-search/firm-wide-reasoning.md"), /### The dispute type, where the framework rates one/, "the ruled dispute-type section stays");
});
