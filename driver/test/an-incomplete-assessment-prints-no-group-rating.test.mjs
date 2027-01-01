// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REPORT WHOSE ASSESSMENT WAS NOT COMPLETED CARRIES NO GROUP'S RATING.
//
// Where the band shape carries the rule of one entry per later group, each rated group reaches the reader once, as its
// finding among the conflicts, and the workbook's Register Filings sheet lists every band record with the finding that
// answers it. No group table reaches the page, which is also what prints, report.md or the data file, and no decision's
// reason is printed from the record. A run whose assessment was not completed publishes no rating, no finding and no
// verdict word, so its report carries none of the groups either. A completed run prints the sheet, so its absence below is
// the state's and not an empty band's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { writePartNotCompleted } from "../parts-not-completed.mjs";
import { assessmentNotCompletedNote } from "../../shared/client-failure-note.mjs";
import { buildBandShape, deriveRegisterPositions } from "../band-shape.mjs";
import { setAsideKeysOf } from "../placement-form.mjs";
import { groupEntriesMarker } from "../group-entries.mjs";
import { goodsWordCounter, goodsWordsMatched } from "../record-goods.mjs";
import { registerGroupsPrep } from "../register-groups.mjs";
import { buildConcernRecord, applyDecisions } from "../concern-record.mjs";

const RATED_WHY = "Invented reason: these owners sell printers, which no buyer of a joystick connects with the name.";
const SET_ASIDE_WHY = "Invented reason: the names here are for fertiliser.";

// An invented band for an invented mark: one filing identical in the searched class, three of one name in the class for
// other goods, a different name for the client's goods, two with no goods on file and one outside the class.
const r = (id, mark, owner, { cls = "9", status = "registered", goods = "joysticks" } = {}) =>
  ({ record_id: `/mark/eu/${id}`, mark_text: mark, owner_name: owner, classes: [cls], status, jurisdictions: ["EU"], _goods: goods });
const RECORDS = [r("a1", "QUILLAVEN", "Alder Fen Ltd"), r("b1", "QUILLAVEN", "Birch Moor Ltd", { goods: "printers" }),
  r("b2", "QUILLAVEN", "Cedar Holt Ltd", { goods: "printers" }), r("b3", "QUILLAVEN", "Dunmore Ltd", { status: "expired", goods: "printers" }),
  r("d1", "BRENTHALO", "Elm Wick Co"), r("n1", "QUILLAVEN", "Fen Gate Ltd", { goods: null }), r("n2", "BRENTHALQ", "Gorse Hill Ltd", { goods: null }),
  r("o1", "MORVENTH", "Hazel Down Ltd", { cls: "25" })];

function writeRun(t, { notCompleted }) {
  const dir = mkdtempSync(join(tmpdir(), "group-rating-incomplete-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(join(dir, "report.md"), ["---", "type: clearance-clearance", "matter: TMP9002", "title: QUILLAVEN",
    ...(notCompleted ? [`overall_caption: ${assessmentNotCompletedNote()}`] : []), "---", ""].join("\n"));
  writeFileSync(join(dir, "audit.md"), "\n# Negative Results\n\n## NR1\n- source_layer: Register\n- search_term: quillaven\n- result: 0 hits\n");
  writeFileSync(join(dir, "findings.json"), JSON.stringify({ schema_version: 4, rated_under_framework: "house-default", findings: [], coverage: [] }));
  // The band, its shape under the rule and the register's groups, as the run freezes them.
  const band = { enumerated: RECORDS.map(({ _goods, ...x }) => x), crowds: [] };
  const goodsOf = new Map(RECORDS.map((x) => [x.record_id, x._goods]));
  const positions = deriveRegisterPositions(band.enumerated);
  const goods = { of: (x) => (goodsOf.get(x.record_id) ? [{ classes: ["9"], text: goodsOf.get(x.record_id) }] : null),
    hits: goodsWordCounter(["joysticks"]), matched: goodsWordsMatched(["joysticks"]) };
  const { shape } = buildBandShape(band, { targets: ["Quillaven"], inScopeClasses: ["9"], positions, goods, goodsWordCount: 1,
    keysOf: setAsideKeysOf(positions.positions) });
  shape.groups.group_entries = groupEntriesMarker({ product: "global-preliminary-search" });
  const prep = registerGroupsPrep({ shape, positions: positions.positions, records: band.enumerated, product: "global-preliminary-search" });
  writeFileSync(join(dir, "register-named-band.json"), JSON.stringify(band));
  writeFileSync(driverDir(dir, "band-shape.json"), JSON.stringify(shape));
  writeFileSync(driverDir(dir, "register-positions.json"), JSON.stringify({ positions: positions.positions }));
  writeFileSync(driverDir(dir, "register-groups.json"), JSON.stringify(prep));
  // Every group decided through the record tool: group (b) rated Moderate, the others set aside, each with its reason.
  const built = buildConcernRecord({ scale: ["Manageable", "Moderate", "High", "Very High"], groups: prep.groups.map((g) => ({ groupId: g.groupId,
    group: g.group, owners: g.owners ?? [], recordIds: g.recordIds ?? [], lineKeys: g.lineKeys ?? [], goodsToRead: [], reason: g.reason ?? null })) });
  const RUN = { nameAssessment: "Invented: the name is distinctive for the goods.", coverageJudgement: { sufficient: true, reason: "Invented: every group was read.", gaps: [] },
    overallPosition: { third_party_rights: { read: "Invented.", token: "moderate" }, objection_likelihood: { read: "Invented.", token: "possible" },
      registrability: { read: "Invented.", token: "registrable" }, client_enforceability: { read: "Invented.", token: "moderate" } } };
  const { record, refusals } = applyDecisions(built, built.concerns.map((c) => (c.concernKey === "group:b"
    ? { concernKey: c.concernKey, outcome: "finding", band: "Moderate", for: ["g1"], reasons: "r", changesAdvice: { value: false, why: RATED_WHY } }
    : { concernKey: c.concernKey, outcome: "set-aside", against: ["g1"], reasons: "r", changesAdvice: { value: false, why: SET_ASIDE_WHY } })), RUN);
  assert.deepEqual(refusals, [], "guard: the invented decisions were refused");
  assert.ok(record.concerns.some((c) => c.concernKey === "group:b" && c.decision?.band === "Moderate"), "guard: no rated group");
  writeFileSync(join(dir, "concern-record.json"), JSON.stringify(record));
  if (notCompleted) writePartNotCompleted(dir, "assessment", { stage: "synthesis", reason: "decided_finding_undelivered:1" });
  return dir;
}

async function publish(t, dir, runId) {
  const pool = mkdtempSync(join(tmpdir(), "group-rating-incomplete-pool-"));
  t.after(() => rmSync(pool, { recursive: true, force: true }));
  const { publishReport } = await import("../publish/index.mjs");
  const res = await publishReport({ runId, codename: "x", reportMd: join(dir, "report.md"), auditMd: join(dir, "audit.md"),
    findingsJson: join(dir, "findings.json"), poolRoot: pool, poolUrl: "https://trademark.test", customerKey: "generic", runDir: dir, skipRegen: true });
  const at = join(pool, runId);
  const wb = new ExcelJS.Workbook();
  assert.ok(res.auditFile, `the workbook was not built: ${res.auditError ?? ""}`);
  await wb.xlsx.readFile(join(at, res.auditFile));
  return { html: readFileSync(join(at, "report.html"), "utf8"), md: readFileSync(join(at, "report.md"), "utf8"),
    data: JSON.parse(readFileSync(join(at, "report-data.json"), "utf8")), sheets: wb.worksheets.map((s) => s.name), wb };
}

const cellsOf = (wb) => wb.worksheets.flatMap((s) => { const out = []; s.eachRow((row) => row.eachCell((c) => out.push(String(c.text ?? c.value ?? "")))); return out; });

test("a completed run prints no group table on any surface, and lists every filing with its finding in the workbook", async (t) => {
  const out = await publish(t, writeRun(t, { notCompleted: false }), "done");
  // The page, which is also what prints, report.md and the data file carry no group table and no decision's reason.
  assert.doesNotMatch(out.html, /id="group-entries"|Group entries/, "the page prints the group table");
  assert.ok(!out.html.includes(RATED_WHY) && !out.html.includes(SET_ASIDE_WHY), "the page prints a decision's reason from the record");
  assert.doesNotMatch(out.md, /Group entries|- rating:/, "report.md carries the group table");
  assert.equal(out.data.groupEntries ?? null, null, "the data file carries the group table");
  assert.equal(out.data.registerFilings ?? null, null, "the data file carries a field its published schema does not describe");
  // The workbook: the four sheets and Register Filings, under the published headers, every band record once.
  assert.ok(!out.sheets.includes("Group Entries"), JSON.stringify(out.sheets));
  assert.ok(out.sheets.includes("Register Filings"), JSON.stringify(out.sheets));
  const ws = out.wb.getWorksheet("Register Filings");
  const head = []; ws.getRow(1).eachCell((c) => head.push(String(c.value)));
  assert.deepEqual(head, ["Trademark", "Owner", "Status", "Classes", "Territory", "Filed", "Registered", "Record", "Finding reference"]);
  const records = []; ws.eachRow((row, n) => { if (n > 1) records.push(String(row.getCell(8).value)); });
  assert.deepEqual(records.sort(), RECORDS.map((x) => x.record_id).sort(), "a band record is missing or listed twice");
  // No finding is written in this fixture, so no filing has a reference; and no engineering label reaches a cell.
  const refs = []; ws.eachRow((row, n) => { if (n > 1) refs.push(String(row.getCell(9).value)); });
  assert.ok(refs.every((v) => v === "\u2014"), JSON.stringify(refs));
  assert.ok(!cellsOf(out.wb).some((c) => c === "no entry" || c === "individual" || c === "Moderate" || c.includes(RATED_WHY)), "an engineering label or a decision's reason reached the workbook");
});

test("a run whose assessment was not completed prints no group, rating or reason on any surface", async (t) => {
  const out = await publish(t, writeRun(t, { notCompleted: true }), "open");
  assert.equal(out.data.rating, null, "guard: the run is not in the state");
  assert.ok(out.html.includes(assessmentNotCompletedNote()) || out.html.includes("assessment is incomplete"), "guard: the page does not state the assessment incomplete");
  // The page, which is also what prints.
  assert.doesNotMatch(out.html, /id="group-entries"/, "the page prints the group section");
  assert.ok(!out.html.includes("Moderate"), "the page prints a group's rating");
  assert.ok(!out.html.includes(RATED_WHY) && !out.html.includes(SET_ASIDE_WHY), "the page prints a decision's reason");
  // report.md
  assert.doesNotMatch(out.md, /Group entries|- rating:/, "report.md carries the groups");
  assert.ok(!out.md.includes(RATED_WHY), "report.md carries a decision's reason");
  // The data file.
  assert.equal(out.data.groupEntries ?? null, null, "the data file carries the groups");
  assert.equal(out.data.registerFilings ?? null, null, "the data file carries each filing's answer");
  // The workbook.
  assert.ok(!out.sheets.includes("Group Entries") && !out.sheets.includes("Register Filings"), JSON.stringify(out.sheets));
  assert.ok(!cellsOf(out.wb).some((c) => c.includes("Moderate") || c.includes(RATED_WHY)), "the workbook carries a group's rating");
});
