// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A KNOCKOUT NAME WITH ONE BAND SAYS WHICH CLASSES ARE BEHIND IT, AND THE PAGE AND THE EMAIL SAY THE SAME. Where a
// name's record names fewer driving classes than it was searched in, the page printed the classes searched under the
// band and the email once printed the driving ones, so a reader saw one band applied to two different sets. Both
// surfaces now print one line from one function: the classes behind the rating when they are fewer than the classes
// searched, the class list as before when they are the same, and nothing beside the band when the record names none.
// The classes searched stay on the card's line above the title and in the report's About panel. A class outside the
// driving list gets no band of its own. Every name and the framework are invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { markRowsIn } from "./helpers/cover-email.mjs";

const { renderKnockoutHtml, bandClassLines } = await import("../publish/render-knockout.mjs");
const { composeKnockoutEmail } = await import("../publish/knockout.mjs");
const { MANIFEST } = await import("./ko-fixture-invented.mjs");

const FW = { framework_key: "orchard-test", title: "Invented test framework", bands: MANIFEST.bands };
const BAND = MANIFEST.bands[1].label;
const name = (n, classesSearched, classesDriving) => ({ name: n, rating: BAND, classesSearched, classesDriving, basis: "An invented basis.", findings: [] });

const CASES = [
  { why: "fewer driving classes than searched", m: name("QUORVANE", [3, 9, 28, 41], [9, 41]),
    lines: ["Classes behind this rating: 9 and 41"] },
  { why: "one driving class of several searched", m: name("BRELLOWAN", [9, 41, 42], [9]),
    lines: ["Classes behind this rating: 9"] },
  { why: "three driving classes, in the record's order", m: name("CASTRIMEL", [3, 9, 28, 41], [41, 3, 9]),
    lines: ["Classes behind this rating: 41, 3 and 9"] },
  { why: "every searched class drives the band, in another order", m: name("ZELTRIM", [9, 41], [41, 9]),
    lines: ["Classes 9, 41"] },
  { why: "no driving classes recorded", m: name("PELLAQUIN", [9, 41], []), lines: [] },
  { why: "an older record with no driving field at all", m: { ...name("MORVESSA", [12], undefined) }, lines: [] },
  { why: "no classes recorded either way", m: name("TALLOWIN", [], []), lines: [] },
];

// The lines under a name's band on its page: the ko-classes paragraphs of the band column after the name.
function pageLines(html, markName) {
  const at = html.indexOf(`<p class="ko-name">${markName}</p>`);
  assert.ok(at >= 0, `${markName} has no row on its page`);
  const column = html.slice(at, html.indexOf("</div>", at));
  return { lines: [...column.matchAll(/<p class="ko-classes">(.*?)<\/p>/g)].map((x) => x[1]), chips: column.split('class="ko-band"').length - 1 };
}
const pageOf = (m) => renderKnockoutHtml({ marks: [m], batch: { executiveSummary: "One name.", standardCaveats: [] } }, FW,
  { runId: "r", overall: BAND, identity: { identity: "Knockout search" } });
const emailRowOf = (marks) => markRowsIn(composeKnockoutEmail({ findings: { marks, batch: { standardCaveats: [] } }, framework: FW, overall: BAND, job: {} }));

for (const c of CASES) {
  test(`${c.why}: the page and the email print the same lines under the band`, () => {
    assert.deepEqual(bandClassLines(c.m), c.lines);
    const { lines, chips } = pageLines(pageOf(c.m), c.m.name);
    assert.deepEqual(lines, c.lines, "the page's lines under the band");
    assert.equal(chips, 1, "one band, and no band of its own for a class outside the driving list");
    const [row] = emailRowOf([c.m]);
    assert.equal(row.band, BAND);
    assert.equal(row.detail, c.lines.join(" · "), "the email's line under the name is not the page's");
  });
}

test("on a batch each name's email row carries its own page's lines", () => {
  const marks = CASES.map((c) => c.m);
  const rows = new Map(emailRowOf(marks).map((r) => [r.mark, r.detail]));
  const html = renderKnockoutHtml({ marks, batch: { executiveSummary: "Seven names.", standardCaveats: [] } }, FW,
    { runId: "r", overall: BAND, identity: { identity: "Knockout search" } });
  for (const c of CASES) assert.equal(rows.get(c.m.name), pageLines(html, c.m.name).lines.join(" · "), `${c.m.name}: the email and the page disagree`);
});

test("a qualifier still leads the email's line, before the class lines", () => {
  const [row] = emailRowOf([{ ...CASES[0].m, ratingQualifier: "low" }]);
  assert.equal(row.detail, ["at the low end of this band", ...CASES[0].lines].join(" · "));
});

test("a divided name keeps a band and its classes per group, and no line of the classes behind its rating", () => {
  const m = { ...name("QUORVANE", [3, 9, 28, 41], [9, 41]), classGroups: [{ band: BAND, classes: [9, 41] }, { band: MANIFEST.bands[0].label, classes: [3, 28] }] };
  const { lines, chips } = pageLines(pageOf(m), m.name);
  assert.deepEqual(lines, ["Classes 9, 41", "Classes 3, 28"]);
  assert.equal(chips, 2);
  assert.doesNotMatch(emailRowOf([m])[0].detail, /Classes behind this rating/);
});
