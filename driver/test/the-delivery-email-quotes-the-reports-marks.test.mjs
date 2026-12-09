// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE DELIVERY EMAIL IS A CARD THAT QUOTES THE REPORT (2026-12-07).
//
// It lists the report's marks with their bands, most serious first, and the first items only the client can close, and
// points to the report for the rest. Every value is the report's own: the band a row prints is the finding's band, as
// the page's chip prints it. The line over the mark names the registers that searched, in the coverage line's words. What
// the search left open is the fixed scope sentence and the driver's coverage line, the latter only where it says something
// was not fully searched. The card keeps its light colours inline and carries its
// dark colours in a style block. Every mark, owner and figure is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { composeEmailBody, composeEmailHtml } from "../publish/index.mjs";
import { coverMarks, shownCount } from "../publish/cover-marks.mjs";
import { coverageLineComplete } from "../scope-facts.mjs";
import { listUnder, ratingIn } from "./helpers/cover-email.mjs";

const BANDS = [{ label: "Very High", tone: "severe" }, { label: "High", tone: "high" }, { label: "Moderate", tone: "medium" }, { label: "Manageable", tone: "low" }];
const finding = (ordinal, mark, band, owner, regs = [], extra = {}) => ({ ordinal, mark, band, owner: { name: owner, registrations: regs }, disposition: "adversarial", ...extra });
const reg = (office, classes) => ({ uri: `/mark/${office}/${office}-${classes.join("-")}`, classes: classes.map(String) });
const FINDINGS = [
  finding(1, "TARNVEL", "Manageable", "Invented Holdings Ltd", [reg("gb", [9])]),
  finding(2, "TARNVALE", "High", "Invented Games AB", [reg("se", [9, 41]), reg("em", [41])]),
  finding(3, "TARNWELL", "Moderate", "Invented Studio", [reg("us", [28])]),
  finding(4, "TARNVELLO", "High", "Invented Toys Inc", [reg("us", [28])]),
  finding(5, "TARNFELL", "Manageable", "Invented Media", [reg("cz", [9])]),
  finding(6, "TARNVEIL", "Moderate", "Invented Labs", [reg("de", [42])]),
  finding(7, "TARNWEAVE", "High", "Invented Weavers", [], { disposition: "withdrawn" }),
];

test("the marks are the report's, most serious band first, the report's order within a band", () => {
  const { rows, total } = coverMarks(FINDINGS, { title: "QUELLMARK", bands: BANDS });
  assert.equal(total, 6, "a withdrawn finding is counted, though the report does not list it");
  assert.deepEqual(rows.map((r) => r.mark), ["TARNVALE", "TARNVELLO", "TARNWELL", "TARNVEIL", "TARNVEL", "TARNFELL"]);
  assert.deepEqual(rows.map((r) => r.band), ["High", "High", "Moderate", "Moderate", "Manageable", "Manageable"]);
  assert.deepEqual(rows.map((r) => r.tone), ["high", "high", "medium", "medium", "low", "low"]);
  assert.equal(rows[0].detail, "Invented Games AB · SE, EU · Class 9/41", "the row is not the holder, the countries and the classes");
});

test("the holder is the saved record's owner, as the page's list binds it", () => {
  const records = new Map([["/mark/gb/gb-9", { owner: "Invented Holdings Limited (record)" }]]);
  const { rows } = coverMarks([FINDINGS[0]], { title: "QUELLMARK", bands: BANDS, recordsByUri: records });
  assert.match(rows[0].detail, /^Invented Holdings Limited \(record\) · /);
});

test("a short list prints the last item rather than point to the report for one", () => {
  assert.equal(shownCount(5, 4), 5);
  assert.equal(shownCount(6, 4), 4);
  assert.equal(shownCount(4, 3), 4);
  assert.equal(shownCount(2, 3), 2);
});

test("a coverage line is complete only where every class was searched and no market was left uncovered", () => {
  assert.equal(coverageLineComplete("Classes 9, 41 and 42: searched · registers: Invented Register Service, 186 offices"), true);
  assert.equal(coverageLineComplete("Class 9: searched · 3 oversized result sets were counted rather than listed · registers: US, EU"), true);
  assert.equal(coverageLineComplete("Class 9: 183 of 234 searches completed — the remaining 51 returned more records than could be listed in full"), false);
  assert.equal(coverageLineComplete("Class 9: searched; Class 28: not searched on the registers"), false);
  assert.equal(coverageLineComplete("Class 9: searched · registers: Invented Register Service, 15 offices; Japan and the Philippines not covered"), false);
  assert.equal(coverageLineComplete(""), false);
});

const FRONT = (extra = []) => ["---", "type: clearance-clearance", "matter: INV-0001", "title: QUELLMARK", "overall_label: High",
  "overall_caption: QUELLMARK is High risk in one invented market.", "classes: 9, 41", ...extra, "---", ""];
const ACTIONS = (n) => ["# Actions", "", "### Only you can close these", "", ...Array.from({ length: n }, (_, i) => `- Invented action number ${i + 1}.`), ""];

function email(t, { front = [], actions = 0, opts = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "card-email-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "report.md"), [...FRONT(front), ...ACTIONS(actions)].join("\n"));
  return composeEmailHtml(join(dir, "report.md"), "https://portal.example/portal/report/r1/", "audit.xlsx", [], undefined,
    { verdict: "CONDITIONAL", tier: "High", conditions: [], bands: BANDS, productName: "Invented search", ...opts });
}

test("the email lists four marks and points to the report for the rest", (t) => {
  const html = email(t, { opts: { marks: coverMarks(FINDINGS, { title: "QUELLMARK", bands: BANDS }), offices: 186 } });
  const marks = html.slice(html.indexOf(">Marks</h2>"), html.indexOf(">Only you can close these</h2>"));
  for (const m of ["TARNVALE", "TARNVELLO", "TARNWELL", "TARNVEIL"]) assert.ok(marks.includes(`>${m}<`), `${m} is missing`);
  assert.ok(!marks.includes(">TARNVEL<") && !marks.includes(">TARNFELL<"), "more than four marks were listed");
  assert.match(marks, /<a class="ct-link" href="https:\/\/portal\.example\/portal\/report\/r1\/"[^>]*>2 more marks in the report →<\/a>/);
  assert.match(marks, /class="ct-chip-high"[^>]*>High</, "a High row does not carry the High chip");
  assert.match(html, />Classes 9 and 41 · 186 offices</, "the line over the mark is not the classes and offices");
  assert.equal(ratingIn(html), "High");
});

test("a run with no marks to read lists none, and the email still carries its rating and items", (t) => {
  const html = email(t, { actions: 2 });
  assert.ok(!html.includes(">Marks</h2>"), "a Marks heading with nothing under it");
  assert.equal(ratingIn(html), "High");
  assert.deepEqual(listUnder(html, "Only you can close these"), ["Invented action number 1.", "Invented action number 2."]);
});

test("the items list stops at three, and prints a fourth rather than point to the report for one", (t) => {
  const five = email(t, { actions: 5 });
  assert.deepEqual(listUnder(five, "Only you can close these"), ["Invented action number 1.", "Invented action number 2.", "Invented action number 3."]);
  assert.match(five, />2 more in the report →</);
  const four = email(t, { actions: 4 });
  assert.equal(listUnder(four, "Only you can close these").length, 4);
  assert.doesNotMatch(four, /more in the report/);
});

test("what the search left open is the fixed scope sentence and an incomplete coverage line, never a complete one", (t) => {
  const complete = "Classes 9 and 41: searched · registers: Invented Register Service, 186 offices";
  const partial = "Class 9: 183 of 234 searches completed — the remaining 51 returned more records than could be listed in full";
  const none = email(t, { front: [`coverage_line: ${complete}`], opts: { offices: 186 } });
  assert.ok(!none.includes(">Left open<"), "a complete search was listed as left open");
  assert.match(none, />Classes 9 and 41 · registers: Invented Register Service, 186 offices</, "the line over the mark does not name the service that searched");
  const uncovered = `${partial} · registers: Invented Register Service, 15 offices; Japan and the Philippines not covered`;
  const open = email(t, { front: [`coverage_line: ${uncovered}`, "envelope_note: invented-axis / invented open floor"] });
  assert.match(open, />Classes 9 and 41 · registers: Invented Register Service, 15 offices</, "the line over the mark carries more than the registers");
  const box = open.slice(open.indexOf(">Left open<"));
  assert.ok(box.includes(">Some scoped searches remained open at delivery.<"), "the scope sentence is missing");
  assert.ok(box.includes(uncovered), "the incomplete coverage line is missing");
  assert.ok(!open.includes("invented-axis"), "the raw envelope note reached the email");
});

// THE PLAIN-TEXT FALLBACK STATES THE SCOPE SENTENCE AS THE CARD DOES: under the card's own "Left open" label and after the
// report link. It headed the fallback under a label of its own, so the two renderings of one email disagreed.
test("the plain-text fallback carries the scope sentence under the card's label, after the report link, as the card does", (t) => {
  const front = ["envelope_note: invented-axis / invented open floor"];
  const html = email(t, { front });
  const dir = mkdtempSync(join(tmpdir(), "card-email-md-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "report.md"), FRONT(front).join("\n"));
  const md = composeEmailBody(join(dir, "report.md"), "https://portal.example/portal/report/r1/", "audit.xlsx");
  const sentence = "Some scoped searches remained open at delivery.";
  assert.ok(html.indexOf(">Left open<") > html.indexOf("Open the full report"), "the card's box is not under the report link");
  assert.ok(html.slice(html.indexOf(">Left open<")).includes(`>${sentence}<`), "the card's box lost the scope sentence");
  assert.ok(md.includes(`**Left open**\n\n${sentence}`), "the fallback does not carry the sentence under the card's label");
  assert.ok(md.indexOf("**Left open**") > md.indexOf("Open the full report"), "the fallback states it before the report link");
  assert.doesNotMatch(md, /Search scope/, "the fallback still carries a label the card does not use");
  assert.ok(!md.includes("invented-axis"), "the raw envelope note reached the fallback");
});

test("the card carries a dark set for every colour it sets inline, and keeps its light set inline", (t) => {
  const html = email(t, { front: ["handling_note: An invented handling note."], actions: 1, opts: { marks: coverMarks(FINDINGS, { title: "QUELLMARK", bands: BANDS }) } });
  assert.ok(html.startsWith("<"), "the fragment does not begin with a tag");
  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  const css = html.match(/<style>(.*?)<\/style>/)[1];
  const dark = css.match(/@media \(prefers-color-scheme:dark\)\{(.*?)\}\}/)[1];
  const classes = new Set([...html.replace(/<style>.*?<\/style>/, "").matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(" ")));
  for (const c of classes) {
    if (["ct-pad", "ct-wide", "ct-narrow", "ct-h1", "ct-cta", "ct-second", "ct-outer"].includes(c)) continue;   // layout only
    assert.ok(dark.includes(`.${c}{`), `${c} has no dark-mode colour`);
  }
  assert.match(css, /@media screen and \(max-width:520px\)/, "no phone layout");
});

test("a hostile value in a mark row stays text", (t) => {
  const hostile = [finding(1, "<img src=x onerror=alert(1)>", "High", "Invented \"Owner\" <b>Ltd</b>", [reg("us", [9])])];
  const html = email(t, { opts: { marks: coverMarks(hostile, { title: "QUELLMARK", bands: BANDS }) } });
  assert.ok(!html.includes("<img"), "a mark reached the email as markup");
  assert.ok(!html.includes("<b>Ltd</b>"), "an owner reached the email as markup");
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
});
