// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WRITER AND THE REVIEWER ARE TOLD WHERE EACH PLACED REGISTRATION SITS IN THE TITLE.
//
// Both read the rows they rate from placement's files, so the positions ride their messages as a block built by the driver:
// every registration in a placement row that is not a computed `none`, per form of the title. A run with no computed
// positions lists every placed registration as unknown, so an absence never reads as `none`. Every name here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { titlePositionBlock, titlePositionExtra, TITLE_POSITION_HEADING } from "../title-position-block.mjs";
import { titlePositions } from "../title-position.mjs";
import { DISPATCH_EXTRAS } from "../stage-context.mjs";
import { composeDispatchExtra } from "../dispatch-extras.mjs";
import { paths } from "../stages.mjs";

const RECORDS = [
  { record_id: "/mark/xx/A1", mark_text: "VELKORAN" },
  { record_id: "/mark/xx/B2", mark_text: "Mirrowen" },
  { record_id: "/mark/xx/C3", mark_text: "Saffrel" },
  { record_id: "/mark/xx/D4", mark_text: "维尔科兰" },
];
const ROWS = [
  { mark: "VELKORAN", owner: "Dunmere Ltd", tier: "direct", records: ["/mark/xx/A1", "/mark/xx/D4"] },
  { mark: "MIRROWEN", owner: "Pellam GmbH", tier: "neighbouring", records: ["/mark/xx/B2"] },
  { mark: "SAFFREL", owner: null, tier: "context", records: ["/mark/xx/C3"] },
];

test("the block lists each placed registration's position, and says an unlisted one is none", () => {
  const doc = titlePositions(RECORDS, ["Velkoran Mirrowen"]);
  const text = titlePositionBlock(doc, ROWS);
  const lines = text.split("\n");
  assert.equal(lines[0], TITLE_POSITION_HEADING, "the heading comes first, character for character");
  assert.deepEqual(lines.slice(1), [
    '- "Velkoran Mirrowen": begins — /mark/xx/A1 "VELKORAN", in the placement row "VELKORAN" (Dunmere Ltd)',
    '- "Velkoran Mirrowen": unknown — /mark/xx/D4 "维尔科兰", in the placement row "VELKORAN" (Dunmere Ltd)',
    '- "Velkoran Mirrowen": later — the placement row "MIRROWEN" (Pellam GmbH), its 1 registration',
  ], "a row whose registrations differ lists each; a row that agrees is one line");
  assert.ok(!text.includes("SAFFREL"), "a row that is none throughout is not listed: the heading says what an unlisted row is");
});

test("each form of the title is listed on its own", () => {
  const doc = titlePositions(RECORDS, ["Velkoran: Mirrowen / Mirrowen: Velkoran"]);
  const lines = titlePositionBlock(doc, ROWS).split("\n").slice(1);
  assert.ok(lines.includes('- "Velkoran: Mirrowen": begins — /mark/xx/A1 "VELKORAN", in the placement row "VELKORAN" (Dunmere Ltd)'));
  assert.ok(lines.includes('- "Mirrowen: Velkoran": part — /mark/xx/A1 "VELKORAN", in the placement row "VELKORAN" (Dunmere Ltd)'));
  assert.ok(lines.includes('- "Mirrowen: Velkoran": begins — the placement row "MIRROWEN" (Pellam GmbH), its 1 registration'));
});

test("a row whose registrations all hold one position is one line with its count", () => {
  const records = [{ record_id: "/mark/xx/A1", mark_text: "VELKORAN" }, { record_id: "/mark/xx/A2", mark_text: "Velkoran" }, { record_id: "/mark/xx/A3", mark_text: "VEL KORAN" }];
  const lines = titlePositionBlock(titlePositions(records, ["Velkoran Mirrowen"]), [{ mark: "VELKORAN", owner: "Dunmere Ltd", records: ["/mark/xx/A1", "/mark/xx/A2", "/mark/xx/A3"] }]).split("\n").slice(1);
  assert.deepEqual(lines, ['- "Velkoran Mirrowen": begins — the placement row "VELKORAN" (Dunmere Ltd), all 3 of its registrations']);
});

test("with no computed positions every placed registration is listed unknown, never left to read as none", () => {
  for (const doc of [null, titlePositions(RECORDS, [])]) {
    const lines = titlePositionBlock(doc, ROWS).split("\n").slice(1);
    assert.equal(lines.length, 3, "every placement row is listed");
    assert.ok(lines.every((l) => /^- unknown — /.test(l)), lines.join("\n"));
    assert.ok(lines.every((l) => !l.includes("no mark text")), "a record whose mark is not known here is not said to have none");
    assert.ok(lines.includes('- unknown — the placement row "VELKORAN" (Dunmere Ltd), all 2 of its registrations'), lines.join("\n"));
  }
});

test("placement with no rows gives no block; a computed run whose rows are all none gives the heading alone", () => {
  const doc = titlePositions(RECORDS, ["Velkoran Mirrowen"]);
  assert.equal(titlePositionBlock(doc, []), "");
  assert.equal(titlePositionBlock(doc, [{ mark: "SAFFREL", records: ["/mark/xx/C3"] }]), TITLE_POSITION_HEADING);
});

test("both stages declare the block with its read set, and the composer builds it from the run's files", (t) => {
  for (const [stage, id] of [["synthesis", "synthesis-title-position"], ["narrative-refutation", "refute-title-position"]]) {
    const x = DISPATCH_EXTRAS.find((e) => e.id === id);
    assert.equal(x?.stage, stage, `${id} is declared for ${stage}`);
    const P = paths("/RUN");
    assert.deepEqual(x.reads(P).map((r) => r.path).sort(), [P.placementModel, P.titlePosition].sort());
  }
  const runDir = mkdtempSync(join(tmpdir(), "titlepos-block-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  const P = paths(runDir);
  mkdirSync(dirname(P.titlePosition), { recursive: true });
  writeFileSync(P.titlePosition, JSON.stringify(titlePositions(RECORDS, ["Velkoran Mirrowen"])));
  writeFileSync(P.placementModel, JSON.stringify({ schema_version: 1, placements: ROWS }));
  const ctx = { paths: P, job: { markName: "Velkoran Mirrowen" } };
  const block = titlePositionExtra(ctx);
  assert.ok(block.startsWith(TITLE_POSITION_HEADING));
  for (const stage of ["synthesis", "narrative-refutation"]) {
    const { text } = composeDispatchExtra(stage, ctx);
    assert.ok(text.includes(block), `${stage}'s composed message carries the block`);
  }
});

// ── KNOCKOUT: each name its own title, the same positions for its rating and its review ──
test("a Knockout name's held filings and the earlier rights handed to it are positioned against that name", async (t) => {
  const { knockoutTitlePositionBlock, KNOCKOUT_TITLE_POSITION_HEADING } = await import("../title-position-block.mjs");
  const held = { marks: [
    { name: "Velkoran Mirrowen", records: [{ recordId: "/mark/xx/A1", mark: "VELKORAN" }, { recordId: "/mark/xx/C3", mark: "Saffrel" }] },
    { name: "Quorbel", records: [{ recordId: "/mark/xx/Q1", mark: "QUORBEL" }] },
  ] };
  const rights = { names: [{ name: "Velkoran Mirrowen", rights: [{ recordId: "/mark/xx/B2", mark: "Mirrowen" }] }] };
  const lines = knockoutTitlePositionBlock(held, rights, ["Velkoran Mirrowen"]).split("\n");
  assert.equal(lines[0], KNOCKOUT_TITLE_POSITION_HEADING);
  assert.deepEqual(lines.slice(1), ['- "Velkoran Mirrowen": begins — /mark/xx/A1 "VELKORAN"', '- "Velkoran Mirrowen": later — /mark/xx/B2 "Mirrowen"'],
    "a computed none is not listed, and another name's filings are not this name's");
  assert.deepEqual(knockoutTitlePositionBlock(held, null, ["Quorbel"]).split("\n").slice(1), ['- "Quorbel": whole — /mark/xx/Q1 "QUORBEL"']);
  assert.equal(knockoutTitlePositionBlock(held, rights, ["Dunmere"]), "", "a name with no filing gets no block");

  const { KO_STAGES, koPaths } = await import("../stages-knockout.mjs");
  const dir = mkdtempSync(join(tmpdir(), "ko-titlepos-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const K = koPaths(dir);
  const block = knockoutTitlePositionBlock(held, rights, ["Velkoran Mirrowen"]);
  const assess = KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: "Velkoran Mirrowen" }], chunkTotal: 1,
    framework: { bands: [{ label: "High" }, { label: "Low" }] }, frameworkPath: null, probeNote: "", titlePositionBlock: block });
  assert.ok(assess.includes(block), "the rating is handed the block");
  assert.ok(!KO_STAGES["knockout-assess"].message({ K, job: {}, chunkNo: 0, chunkMarks: [{ name: "Velkoran Mirrowen" }], chunkTotal: 1,
    framework: { bands: [{ label: "High" }, { label: "Low" }] }, frameworkPath: null, probeNote: "" }).includes(KNOCKOUT_TITLE_POSITION_HEADING), "no block, no heading");
  assert.ok(KO_STAGES["knockout-review"].message({ K, titlePositionBlock: block }).includes(block), "the review is handed the same block");
});
