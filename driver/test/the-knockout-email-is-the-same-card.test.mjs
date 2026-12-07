// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE KNOCKOUT'S EMAIL IS THE CLEARANCE'S CARD (2026-12-07), drawn from what the Knockout's record holds: each name's
// headline band and class groups, the names ranked by band, the batch's caveat and what the run left open. A single
// name links its report; a batch links each name on its row and none above them. Every name is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { composeKnockoutEmail } from "../publish/knockout.mjs";
import { headerIn, titleIn, markRowsIn, ratingIn } from "./helpers/cover-email.mjs";

const FW = { bands: [{ label: "High", tone: "high" }, { label: "Moderate", tone: "medium" }, { label: "Low", tone: "minimal" }] };
const mark = (name, rating, extra = {}) => ({ name, rating, classesDriving: [9], classesSearched: [9, 41], ...extra });
const BATCH = { marks: [mark("VELMORA", "Low"), mark("TARNVEL", "High", { classGroups: [{ band: "High", classes: [9] }, { band: "Moderate", classes: [41] }] }), mark("QUELLMARK", "Moderate", { degraded: true, classesDriving: [41], classesSearched: [41, 9, 35] })], batch: { standardCaveats: ["", "An invented caveat for the batch."] } };
const base = "https://reports.example.test/portal/report/";
const reports = BATCH.marks.map((m) => ({ mark: m.name, url: `${base}${m.name.toLowerCase()}/` }));

test("a batch lists every name, most serious band first, each with its own report link and none above them", () => {
  const html = composeKnockoutEmail({ findings: BATCH, framework: FW, overall: "High", reports, auditUrl: `${base}batch/audit.xlsx`, job: { ref: "INV-0002" }, productName: "Knockout search" });
  assert.equal(headerIn(html), "Knockout search · INV-0002");
  assert.equal(titleIn(html), "3 marks");
  assert.equal(ratingIn(html), "High");
  assert.deepEqual(markRowsIn(html).map((r) => [r.mark, r.band]), [["TARNVEL", "High"], ["QUELLMARK", "Moderate"], ["VELMORA", "Low"]]);
  assert.match(markRowsIn(html)[0].detail, /^High — Classes 9; Moderate — Classes 41/, "a divided name does not say each group's band and classes");
  assert.match(markRowsIn(html)[1].detail, /manual verification recommended/, "a name whose research was unavailable does not say so");
  assert.match(markRowsIn(html)[1].detail, /^Driving this rating: classes 41 · Search scope: classes 41, 9, 35 · /,
    "a name with no groups does not print the class lines its page prints: the driving classes, then the classes searched as scope, in the record's order");
  for (const m of BATCH.marks) assert.ok(html.includes(`href="${base}${m.name.toLowerCase()}/"`), `${m.name} has no link of its own`);
  assert.ok(!html.includes('class="ct-btn"'), "a batch carries one report button standing for every name");
  assert.ok(html.includes(">One report per name below<"), "the batch does not say how to read it");
  assert.ok(html.includes(">An invented caveat for the batch.<"), "the first non-blank caveat is not the conclusion");
});

test("a single name links its report and its workbook, and its classes head the card", () => {
  const one = { marks: [mark("VELMORA", "Low")], batch: {} };
  const html = composeKnockoutEmail({ findings: one, framework: FW, overall: "Low", reports: [{ mark: "VELMORA", url: "/portal/report/velmora/" }], auditUrl: "/portal/report/velmora/audit.xlsx", job: {} });
  assert.equal(titleIn(html), "VELMORA");
  assert.match(html, /<a class="ct-btn-a" href="\/portal\/report\/velmora\/"[^>]*>Open the full report<\/a>/, "a path on the report's own site is not a link");
  assert.match(html, /href="\/portal\/report\/velmora\/audit\.xlsx"[^>]*>Download audit \(Excel\)</);
  assert.match(html, />Classes 9 and 41</);
  assert.ok(html.includes(">Ratings reflect our common law assessment. Register analysis may adjust ratings in either direction.<"), "a batch with no caveat lost the default");
});

test("what the run left open is listed once per row, however many names share it", () => {
  const row = { area: "Register", state: "not-searched", note: "An invented reason the listing did not come back." };
  const html = composeKnockoutEmail({ findings: BATCH, framework: FW, overall: "High", reports, job: {}, leftOpen: [row, row, { ...row }] });
  const box = html.slice(html.indexOf(">Left open<"));
  assert.equal(box.split("An invented reason the listing did not come back.").length - 1, 1);
  assert.ok(!composeKnockoutEmail({ findings: BATCH, framework: FW, overall: "High", reports, job: {} }).includes(">Left open<"), "a run with nothing left open draws the box");
});

test("a link that is neither http(s) nor a path on the report's site is not a link", () => {
  const html = composeKnockoutEmail({ findings: { marks: [mark("VELMORA", "Low")], batch: {} }, framework: FW, overall: "Low", reports: [{ mark: "VELMORA", url: "javascript:alert(1)" }], auditUrl: "//elsewhere.example/a.xlsx", job: {} });
  assert.doesNotMatch(html, /javascript:|\/\/elsewhere/);
  assert.ok(!html.includes('class="ct-btn"'));
});
