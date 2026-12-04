// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE HEADLINE ASSESSES ONLY THE TITLES THE CLIENT ORDERED.
//
// A delivered headline rated two titles, "both the plural and the singular present Medium risk", where the client had
// ordered the plural alone. The singular was a store search term: evidence about the ordered title, which the writer
// carried into the verdict as a title of its own. Another order named one title in two word orders, and the matter frame
// recorded both as ratified forms; both are ordered.
//
// The writer and the overview are now handed the ordered titles as data, and the overview's save refuses, once in a
// run, a caption naming a near form of an ordered title that is neither ordered nor a conflicting mark in the record. A
// repeat is accepted as sent and the run's record says so. Every mark and owner here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { orderedTitles, unorderedTitleForms, oneEditApart, compactOf, MIN_COMPACT } from "../ordered-titles.mjs";
import { recordReportOverview, runOrderedTitles, unorderedTitleRefusal, PROSE_FILE } from "../report-overview-record.mjs";
import { ACCEPTED_ORDER_FILE } from "../accepted-order.mjs";
import { STAGES, paths } from "../stages.mjs";
import { messageCtxFor } from "../pipeline.mjs";

const PLURAL = "Quillfern Harbors";
const ORDER = { markName: PLURAL, marks: [{ ref: "TMP-0101", name: PLURAL, classes: [9, 41] }], classes: [9, 41] };
const TWO_ORDERS = ["Ember: Torchline", "Torchline: Ember"];
const CAPTION_AS_DELIVERED = `Both ${PLURAL} and Quillfern Harbor present Medium risk, driven by Lantern Bay's Harbors world sold through a store.`;
const CAPTION_FIXED = `${PLURAL} presents Medium risk, driven by Lantern Bay's Harbors world sold through a store.`;
const ACTIONS = [{ text: "Use-check across the stores: the earlier Harbors world is on sale", source_link: "https://store.example/harbors" }];

const dirs = [];
test.after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
/** A run holding the accepted order, the frame's ratified forms when given, and a record with the conflicting marks. */
function run({ order = ORDER, ratified = null, marks = ["HARBORS", "Lantern Bay Harbors"] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ordered-titles-"));
  dirs.push(dir);
  mkdirSync(driverDir(dir), { recursive: true });
  if (order) writeFileSync(driverDir(dir, ACCEPTED_ORDER_FILE), JSON.stringify({ ts: "2026-12-04T00:00:00Z", from: "intake", order }) + "\n");
  if (ratified) {
    mkdirSync(driverDir(dir, "matter-frame-calls"), { recursive: true });
    writeFileSync(driverDir(dir, "matter-frame-calls", "accepted.json"), JSON.stringify({ acceptedAt: "2026-12-04T00:00:00Z", params: { ratified_forms: ratified } }) + "\n");
  }
  writeFileSync(paths(dir).findings, JSON.stringify({ findings: marks.map((mark, i) => ({ ordinal: i + 1, mark, disposition: "adversarial" })) }) + "\n");
  return dir;
}
const logRows = (dir, event) => (existsSync(driverDir(dir, "run.jsonl")) ? readFileSync(driverDir(dir, "run.jsonl"), "utf8") : "")
  .split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((o) => o.event === event);

test("the ordered titles are the frame's ratified forms when it froze more than one, else the order's names", () => {
  assert.deepEqual(orderedTitles({ job: ORDER }), [PLURAL]);
  assert.deepEqual(orderedTitles({ job: { markName: TWO_ORDERS.join(" / ") }, ratifiedForms: TWO_ORDERS }), TWO_ORDERS);
  // One ratified form is the ordinary matter: the order's name decides.
  assert.deepEqual(orderedTitles({ job: ORDER, ratifiedForms: ["Quillfern"] }), [PLURAL]);
  // A form the frame derived and the request does not carry is not commissioned; one the request carries is.
  assert.deepEqual(orderedTitles({ job: ORDER, ratifiedForms: [PLURAL, "Quillfern Harbor"] }), [PLURAL]);
  assert.deepEqual(orderedTitles({ job: { ...ORDER, rawRequest: `Please clear ${PLURAL}, or Quillfern Harbor if the plural is taken.` },
    ratifiedForms: [PLURAL, "Quillfern Harbor"] }), [PLURAL, "Quillfern Harbor"]);
  // A batch orders every name; the same name twice is one title.
  assert.deepEqual(orderedTitles({ job: { marks: ["Velbrook", { name: "Ostrine" }, { name: "VELBROOK" }] } }), ["Velbrook", "Ostrine"]);
  // An order's own punctuation is its text: a slash is not split without the frame.
  assert.deepEqual(orderedTitles({ job: { markName: TWO_ORDERS.join(" / ") } }), [TWO_ORDERS.join(" / ")]);
  assert.deepEqual(orderedTitles({ job: { name: "Ostrine" } }), ["Ostrine"]);
  assert.deepEqual(orderedTitles({}), []);
});

test("a near form is one edit from an ordered title, or its words reordered; an ordered title or a conflicting mark is not", () => {
  const titles = [PLURAL];
  assert.deepEqual(unorderedTitleForms(CAPTION_AS_DELIVERED, { titles, marks: ["HARBORS"] }), ["Quillfern Harbor"]);
  assert.deepEqual(unorderedTitleForms(CAPTION_FIXED, { titles, marks: ["HARBORS"] }), []);
  // A possessive is the title, not a form of it.
  assert.deepEqual(unorderedTitleForms(`${PLURAL}'s rights and ${PLURAL}’s audience`, { titles }), []);
  assert.deepEqual(unorderedTitleForms("Harbors Quillfern is not ordered", { titles }), ["Harbors Quillfern"]);
  // A conflicting mark the record names, whole or in part, is that mark.
  assert.deepEqual(unorderedTitleForms("Quillfern Harbor Ltd's registration would probably succeed", { titles, marks: ["QUILLFERN HARBOR"] }), []);
  assert.deepEqual(unorderedTitleForms("the Quillfern Harbor title", { titles, marks: ["The Quillfern Harbor Company"] }), []);
  // A phrase does not run across the end of a sentence.
  assert.deepEqual(unorderedTitleForms(`The risk sits with ${PLURAL}. Harbors Quillfern-wide coverage is complete.`, { titles }), []);
  // Both word orders ordered: neither is a near form of the other.
  assert.deepEqual(unorderedTitleForms("Both title orders carry Medium risk: Ember: Torchline and Torchline: Ember.", { titles: TWO_ORDERS }), []);
  // A short title is not read for near forms.
  assert.ok(compactOf("Ostra").length < MIN_COMPACT);
  assert.deepEqual(unorderedTitleForms("Ostra and Ostro", { titles: ["Ostra"] }), []);
  assert.equal(oneEditApart("harbors", "harbor"), true);
  assert.equal(oneEditApart("harbor", "harbour"), true);
  assert.equal(oneEditApart("harbor", "harbor"), false);
  assert.equal(oneEditApart("harbor", "arbour"), false);
});

test("the overview's save refuses the delivered caption once, accepts the repeat as sent, and the run's record says so", () => {
  const dir = run();
  const first = recordReportOverview(dir, { overall_caption: CAPTION_AS_DELIVERED, actions: ACTIONS });
  assert.equal(first.written, null, "a caption rating an unordered title was written");
  assert.equal(first.refused, unorderedTitleRefusal(["Quillfern Harbor"], [PLURAL]));
  assert.equal(first.refused, 'reportoverview_unordered_title:Quillfern Harbor — the caption names "Quillfern Harbor", a form of the name '
    + `the client did not order. The ordered titles are: ${PLURAL}. Assess only those in the caption; a search variant is `
    + "evidence for an ordered title, not a title of its own.");
  assert.equal(existsSync(join(dir, PROSE_FILE)), false);

  const again = recordReportOverview(dir, { overall_caption: CAPTION_AS_DELIVERED, actions: ACTIONS });
  assert.equal(again.refused, null, `the repeat was refused: ${again.refused}`);
  assert.ok(readFileSync(join(dir, PROSE_FILE), "utf8").includes(CAPTION_AS_DELIVERED), "the repeat was not written as sent");
  assert.deepEqual(logRows(dir, "unordered-title-kept-on-repeat").map((o) => o.phrases), [["Quillfern Harbor"]]);
});

test("a caption naming only the ordered titles, or both ratified word orders, is accepted at once", () => {
  const dir = run();
  assert.equal(recordReportOverview(dir, { overall_caption: CAPTION_FIXED, actions: ACTIONS }).refused, null);
  const two = run({ order: { markName: TWO_ORDERS.join(" / ") }, ratified: TWO_ORDERS, marks: ["TORCHLINE"] });
  assert.deepEqual(runOrderedTitles(two), TWO_ORDERS);
  const r = recordReportOverview(two, { overall_caption: "Both title orders carry Medium risk: the earlier TORCHLINE game rights would probably succeed.", actions: ACTIONS });
  assert.equal(r.refused, null, r.refused);
  assert.deepEqual(logRows(two, "unordered-title-kept-on-repeat"), []);
});

test("a run that kept no order reads the job it is given, and a run with no name reads nothing", () => {
  const dir = run({ order: null });
  assert.deepEqual(runOrderedTitles(dir), []);
  assert.deepEqual(runOrderedTitles(dir, { job: ORDER }), [PLURAL]);
  assert.equal(recordReportOverview(dir, { overall_caption: CAPTION_AS_DELIVERED, actions: ACTIONS }).refused, null,
    "a run with no name refused a caption");
});

test("the writer and the overview are handed the ordered titles as data", () => {
  const dir = run({ order: { markName: TWO_ORDERS.join(" / ") }, ratified: TWO_ORDERS });
  const ctx = { paths: paths(dir), job: ORDER, run: { slug: "quillfern", codename: "amber-fox", runDir: dir } };
  const overview = STAGES["report-overview"].message(messageCtxFor("report-overview", ctx));
  assert.ok(overview.includes("THE ORDERED TITLES (the only titles the caption assesses): Ember: Torchline; Torchline: Ember. "
    + "overall_caption names no other form of the name as a title; a search variant is evidence for an ordered title, not a title of its own."), overview.slice(0, 200));
  const writer = STAGES.synthesis.message(messageCtxFor("synthesis", ctx));
  assert.ok(writer.includes("THE ORDERED TITLES (from the order and the matter frame; the only titles this verdict assesses): "
    + "Ember: Torchline; Torchline: Ember. A search variant (a singular or plural, a respelling, a reordering the client did "
    + "not order) is evidence for an ordered title, never another title in the verdict."));
  // A run holding no name sends no line.
  const bare = run({ order: null });
  const none = STAGES["report-overview"].message(messageCtxFor("report-overview", { paths: paths(bare), job: {}, run: { slug: "q", codename: "a", runDir: bare } }));
  assert.ok(!none.includes("THE ORDERED TITLES"));
});
