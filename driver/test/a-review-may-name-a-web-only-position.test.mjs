// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REVIEW MAY NAME A WEB-ONLY POSITION, AND THE CORRECTION MAY ADD ITS FINDING.
//
// A common-law candidate carries no register record, so nothing could name it: on a test run the review found such a
// right missing from the report and asked for it, and the save refused the finding four times. Each web-only position
// placement kept now has an id minted from its mark, holder and jurisdiction. Every review is listed the ones no finding
// delivers under those ids, a flag may name one, and the correction may add one finding for it. That finding cites no
// register record and carries the position's mark and holder exactly; a shared mark or one word of the holder's name is
// not identity. Every mark, owner and address below is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";
import { webPositionId, webPositions, deliversWebPosition, webPositionOf, isWebPositionId } from "../web-positions.mjs";
import { writerExclusionBlock } from "../stage-dispatch.mjs";
import { writerExclusionLines, WEB_POSITIONS_INTRO } from "../stages.mjs";
import { acceptRefutation, REVIEW_EXCLUSIONS_FILE } from "../narrative-refutation-record.mjs";
import { recordSynthesis, FINDINGS_FILE } from "../synthesis-record.mjs";
import { synthesisFindings } from "./mock-stage-fixtures.mjs";
import { REPAIR_COMPOSERS, CORRECTION_POSITION_ANSWERS, CORRECTION_WEB_POSITION_ANSWERS } from "../repair-composers.mjs";

const web = (mark, owner, jurisdiction = "EU", tier = "sheet-2") => ({ mark, owner, jurisdiction, tier, records: [], reason: "a shop listing for the same goods" });
const PLACEMENTS = [
  { mark: "QZORVAK", owner: "Alpha Ltd", jurisdiction: "EU", tier: "headline-candidate", records: ["/mark/eu/a1"], reason: "identical, live" },
  web("VELMARRO", "Pellucid Wares Ltd"),
  web("ZEPPRIN", "Ostwind Trading GmbH"),
];

const base = JSON.parse(synthesisFindings(null));
function registered(ordinal, uri, mark, owner) {
  const f = structuredClone(base.findings[0]);
  f.ordinal = ordinal; f.mark = mark; f.owner.name = owner; f.owner.registrations[0].uri = uri;
  if (f.meters?.mark_similarity) f.meters.mark_similarity.source = uri;
  return f;
}
function commonLaw(ordinal, mark, owner) {
  const f = structuredClone(base.findings[0]);
  f.ordinal = ordinal; f.mark = mark; f.owner.name = owner; f.owner.registrations = [];
  f.source = { source_type: "common-law-web", resolved_link: "https://shop.example.test/listing" };
  if (f.meters?.mark_similarity) f.meters.mark_similarity.source = "https://shop.example.test/listing";
  return f;
}

function seedRun(t) {
  const dir = mkdtempSync(join(tmpdir(), "web-position-named-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(paths(dir).placementModel, JSON.stringify({ schema_version: 1, placements: PLACEMENTS }) + "\n");
  return dir;
}
const NARRATIVE = { spine: "Dominant-element analysis. The shared element carries both marks, and a register would weigh it first.",
  verdict: "The identical registration in the searched class drives the read.", coverage: { read: "The instructed registers were enumerated on the named band." } };

test("each web-only position has one id, from its mark, holder and jurisdiction; a register entry and an entry with no holder have none", () => {
  // Placement refuses an entry with no holder; were one read, it could not be identified, so it is not listed either.
  const ps = webPositions([...PLACEMENTS, web("ZEPPRIN", ""), web("velmarro", "pellucid wares ltd.")]);
  assert.deepEqual(ps.map((p) => [p.mark, p.owner]), [["VELMARRO", "Pellucid Wares Ltd"], ["ZEPPRIN", "Ostwind Trading GmbH"]],
    "a register entry, a holderless entry or a second spelling of one position was listed");
  assert.equal(webPositionId(web("VELMARRO", "Pellucid Wares Ltd")), webPositionId(web("Velmarro", "PELLUCID WARES LTD.")), "case and punctuation changed the id");
  assert.notEqual(webPositionId(web("VELMARRO", "Pellucid Wares Ltd")), webPositionId(web("VELMARRO", "Quintor Retail Oy")), "two holders share an id");
  assert.notEqual(webPositionId(web("VELMARRO", "Pellucid Wares Ltd", "EU")), webPositionId(web("VELMARRO", "Pellucid Wares Ltd", "CH")), "two jurisdictions share an id");
  assert.ok(isWebPositionId(ps[0].id) && !isWebPositionId("/mark/eu/a1"));
});

test("a finding delivers a web-only position only with no register record and its exact mark and holder", () => {
  const [p] = webPositions(PLACEMENTS);
  assert.equal(deliversWebPosition(commonLaw(5, "Velmarro", "PELLUCID WARES LTD"), p), true);
  assert.equal(deliversWebPosition(commonLaw(5, "VELMARRO", "Quintor Retail Oy"), p), false, "another holder's finding delivered it");
  assert.equal(deliversWebPosition(commonLaw(5, "VELMARRO", "Pellucid Holdings"), p), false, "one word of the holder's name delivered it");
  assert.equal(deliversWebPosition(commonLaw(5, "VELMARRO MAX", "Pellucid Wares Ltd"), p), false, "a longer mark delivered it");
  assert.equal(deliversWebPosition({ ...commonLaw(5, "VELMARRO", "Pellucid Wares Ltd"), disposition: "withdrawn" }, p), false, "a withdrawn finding delivered it");
  assert.equal(deliversWebPosition(registered(5, "/mark/eu/v1", "VELMARRO", "Pellucid Wares Ltd"), p), false, "a register finding delivered it");
});

test("every review is listed the web-only positions no finding delivers, under their ids, and the record keeps them", (t) => {
  const dir = seedRun(t);
  const P = paths(dir);
  writeFileSync(P.findings, JSON.stringify({ ...base, findings: [registered(1, "/mark/eu/a1", "QZORVAK", "Alpha Ltd"), commonLaw(2, "ZEPPRIN", "Ostwind Trading GmbH")] }));
  const id = webPositionId(web("VELMARRO", "Pellucid Wares Ltd"));
  const block = writerExclusionBlock(P, { review: "full" });
  assert.deepEqual(block.web, [`- VELMARRO — Pellucid Wares Ltd, EU (${id}): placement: sheet-2 — a shop listing for the same goods`],
    "the delivered position was listed, or the undelivered one was not");
  const lines = writerExclusionLines(block);
  assert.deepEqual(lines.slice(-2), [WEB_POSITIONS_INTRO, block.web[0]], "the list does not close the review's exclusions block under its sentence");
  assert.deepEqual(JSON.parse(readFileSync(driverDir(dir, REVIEW_EXCLUSIONS_FILE), "utf8")).web, [{ id, mark: "VELMARRO", owner: "Pellucid Wares Ltd", jurisdiction: "EU" }]);
  assert.equal(writerExclusionLines({ ...block, web: [] }).includes(WEB_POSITIONS_INTRO), false, "the sentence printed over an empty list");
});

test("a review flag may name a web-only position by its id, and no id the run did not mint", (t) => {
  const dir = seedRun(t);
  const id = webPositionId(web("VELMARRO", "Pellucid Wares Ltd"));
  const flag = (positions) => ({ verdict: "CONDITIONAL", flags: [{ kind: "coverage-disposition", on: null,
    text: "register-findings.md places the VELMARRO listing on the secondary list; no finding carries it.", positions }] });
  const rules = { receiptPresent: false, positionsListed: new Map(), withdrawnListed: new Map(), webListed: webPositionOf(dir) };
  const r = acceptRefutation(flag([id]), rules);
  assert.equal(r.ok, true, r.reason);
  assert.ok(r.content.includes(`[positions: ${id}]`), "the review does not render the id it named");
  const unknown = acceptRefutation(flag(["placement-web:000000000000"]), rules);
  assert.match(String(unknown.reason), /^refutation_flag_position_unlisted:0:placement-web:000000000000 — /);
  assert.equal(acceptRefutation(flag([id]), { ...rules, webListed: null }).ok, false, "without the driver's read, a web id was taken");
});

test("the correction's save adds the finding for a named web-only position, once, by its exact mark and holder", (t) => {
  const dir = seedRun(t);
  const id = webPositionId(web("VELMARRO", "Pellucid Wares Ltd"));
  assert.equal(recordSynthesis(dir, { narrative: NARRATIVE, findings: { ...base, findings: [registered(1, "/mark/eu/a1", "QZORVAK", "Alpha Ltd")] } }).refused, null);
  const call = (f) => ({ findings: { corrections: { applied: true, note: "VELMARRO: recorded as a finding" } }, findings_patch: [f] });
  const before = readFileSync(join(dir, FINDINGS_FILE), "utf8");
  assert.match(String(recordSynthesis(dir, call(commonLaw(2, "VELMARRO", "Pellucid Wares Ltd"))).refused), /^synthesis_patch_ordinal_unknown:2 — /,
    "a save that is no correction's added the finding");
  assert.match(String(recordSynthesis(dir, call(commonLaw(2, "VELMARRO", "Quintor Retail Oy")), { correction: [id] }).refused), /^synthesis_patch_ordinal_unknown:2 — /,
    "another holder's finding was added for the position");
  assert.match(String(recordSynthesis(dir, call(registered(2, "/mark/eu/v9", "VELMARRO", "Pellucid Wares Ltd")), { correction: [id] }).refused), /^synthesis_patch_ordinal_unknown:2 — /,
    "a register finding was added for a web-only position");
  assert.equal(readFileSync(join(dir, FINDINGS_FILE), "utf8"), before, "a refused addition changed the record");
  const added = recordSynthesis(dir, call(commonLaw(2, "Velmarro", "Pellucid Wares Ltd")), { correction: [id] });
  assert.equal(added.refused, null, `the correction naming the position refused its finding: ${added.refused}`);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, FINDINGS_FILE), "utf8")).findings.map((f) => [f.ordinal, f.mark]), [[1, "QZORVAK"], [2, "Velmarro"]]);
  assert.match(String(recordSynthesis(dir, call(commonLaw(3, "VELMARRO", "Pellucid Wares Ltd")), { correction: [id] }).refused), /^synthesis_patch_ordinal_unknown:3 — /,
    "a second finding for a delivered position was added");
});

test("the correction is told how a web-only position is answered", () => {
  const composer = REPAIR_COMPOSERS.find((c) => c.trigger === "corrective");
  const text = composer.compose(composer.samples.find((s) => s.name === "no declared scope, a flag on a web-only position").args);
  assert.ok(text.includes("MERVANTIS — Delta AG, EU (placement-web:0a1b2c3d4e5f), web-only at placement."), "the position is not labelled web-only");
  assert.ok(text.includes(CORRECTION_WEB_POSITION_ANSWERS), "the pass is not told how a web-only position is answered");
  assert.ok(!text.includes(CORRECTION_POSITION_ANSWERS), "a pass naming only a web-only position was told to decline it again for its row");
});

test("one holder's mark in two markets is two ambiguous positions: listed, delivered by no finding, and not added by a correction", (t) => {
  const two = [web("VELMARRO", "Pellucid Wares Ltd", "EU"), web("VELMARRO", "Pellucid Wares Ltd", "CH")];
  const ps = webPositions(two);
  assert.deepEqual(ps.map((p) => [p.jurisdiction, p.ambiguous]), [["EU", true], ["CH", true]]);
  assert.equal(deliversWebPosition(commonLaw(5, "VELMARRO", "Pellucid Wares Ltd"), ps[0]), false, "a finding that names no market delivered one of two");
  assert.equal(webPositions([two[0]])[0].ambiguous, false, "control: one market's position is not ambiguous");
  const dir = mkdtempSync(join(tmpdir(), "web-position-ambiguous-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(paths(dir).placementModel, JSON.stringify({ schema_version: 1, placements: [PLACEMENTS[0], ...two] }) + "\n");
  assert.equal(recordSynthesis(dir, { narrative: NARRATIVE, findings: { ...base, findings: [registered(1, "/mark/eu/a1", "QZORVAK", "Alpha Ltd"), commonLaw(2, "VELMARRO", "Pellucid Wares Ltd")] } }).refused, null);
  const P = paths(dir);
  assert.equal(writerExclusionBlock(P, { review: "full" }).web.length, 2, "a finding naming no market took an ambiguous position off the review's list");
  const call = { findings: { corrections: { applied: true, note: "VELMARRO: recorded as a finding" } }, findings_patch: [commonLaw(3, "VELMARRO", "Pellucid Wares Ltd")] };
  assert.match(String(recordSynthesis(dir, call, { correction: [ps[0].id] }).refused), /^synthesis_patch_ordinal_unknown:3 — /,
    "a correction added a finding no reader could tell from its sibling's");
});
