// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WRITER READS EACH OWNER CHECK AS THE DECISION READ IT. The deciding step is shown every owner check the run holds on
// the concern it bears on: the answer, or "no answer" with its cause. The writer was handed the same decisions without
// those lines, so a check that came back with no answer reached it only as whatever the decision's reasons said, and a
// write-up could state an owner's trade the run never established. The writer is now handed the same lines wherever it
// reads a decision: its first pass, every dispatch that reads the decisions from the record, the correction, a repair's
// correction and the owed findings. The lines are the decision's own; nothing is added for a concern no check bears on.
// Every owner, mark and address here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../run-record.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { nonEmpty } from "../../shared/vacuous-pass.mjs";
import { concernRecordForDecision, decisionsForWriter, redecidedForWriter, readConcernRecord, withHeldChecks } from "../concern-record-run.mjs";
import { owedForTheWriter } from "../steps/owed-findings.mjs";

const DRIVER = fileURLToPath(new URL("..", import.meta.url));

const record = (uri, trademark = "QZORVAK") => ({ id: `r-${uri.split("/").pop()}`, uri, why: null, list: null, status: "registered", trademark });
const concern = (key, name, records, decision, aliases = []) => ({
  concernKey: key, owner: { name, aliases, identified: "register" },
  evidence: { pages: [], records, groups: [] }, contrary: [], flags: [], coverage: [], decision,
});
const finding = (band) => ({ outcome: "finding", band, changesAdvice: { value: true, why: "a near mark on near goods" }, reasons: "decided on what the concern holds", for: [], against: [] });
const setAside = { outcome: "set-aside", changesAdvice: { value: false, why: "different goods" }, reasons: "different goods", for: [], against: [] };

const ANSWERED = { owner: "Birch Moor Ltd", recordIds: ["/mark/eu/q1"], ok: true, payloadFile: "owner-birch-moor-ltd.md", source: "https://example.invalid/birch" };
// The shape a check takes when the question was asked and nothing came back: as the saved comparison recorded it, and as a
// service with no result does.
const UNANSWERED = { owner: "Cedar Holt Ltd", recordIds: ["/mark/eu/z1"], ok: false, notRun: true, cause: "replay: no saved answer to this question; nothing was sent" };
const NO_RESULT = { owner: "Cedar Holt Ltd", recordIds: ["/mark/eu/z2"], ok: false, cause: "no result" };
// A check on an owner no concern names, about a filing no concern holds: it bears on nothing in the record.
const OTHER_OWNER = { owner: "Elm Rigg Ltd", recordIds: ["/mark/eu/e1"], ok: false, cause: "no result" };
// A check asked when its filing sat with its owner's concern; the record was built again and the filing now sits in a
// register group. It follows the filing, and it still rides the concern that names its owner.
const MOVED = { owner: "Fallow Crest Ltd", recordIds: ["/mark/eu/f1"], ok: false, cause: "no result" };

function runDir(t, { checks = [ANSWERED, UNANSWERED, NO_RESULT, OTHER_OWNER, MOVED] } = {}) {
  const d = mkdtempSync(join(tmpdir(), "writer-held-checks-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(driverDir(d), { recursive: true });
  mkdirSync(join(d, "research"), { recursive: true });
  const P = paths(d);
  writeFileSync(join(d, "research", ANSWERED.payloadFile), "Birch Moor Ltd sells printers online.");
  writeFileSync(P.concernRecord, JSON.stringify({ concerns: [
    concern("owner:birch moor ltd", "Birch Moor Ltd", [record("/mark/eu/q1")], finding("Medium")),
    concern("owner:cedar holt ltd", "Cedar Holt Ltd", [record("/mark/eu/z1"), record("/mark/eu/z2")], finding("Medium")),
    concern("owner:dunmore fen ltd", "Dunmore Fen Ltd", [record("/mark/eu/d1")], finding("Low")),
    concern("owner:fallow crest ltd", "Fallow Crest Ltd", [], setAside),
    concern("group:rest", "Group of the register", [record("/mark/eu/f1", "QZORVA")], finding("Low")),
  ], run: { nameAssessment: "a", coverageJudgement: { sufficient: true, reason: "r", gaps: [] }, overallPosition: {} } }));
  writeFileSync(P.ownerChecks, JSON.stringify({ checks }));
  return { d, P };
}

// One concern's block in a rendered text: from its key's line to the next concern's, a heading's or a blank line.
const block = (text, key) => {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith(`[${key}]`));
  assert.ok(at >= 0, `${key} is not in the text`);
  const end = lines.findIndex((l, i) => i > at && (l.startsWith("[") || !l.startsWith(" ")));
  return lines.slice(at, end < 0 ? lines.length : end).join("\n");
};
// Each held check is printed with the id a ground cites it by: the one the run gave it, the same on every concern.
const checkLines = (text) => text.split("\n").filter((l) => /^\s*h\d+ owner check on /.test(l));

test("each concern carries the check that bears on it, answered or not, and no other", (t) => {
  const { P } = runDir(t);
  const writer = decisionsForWriter(withHeldChecks(P, readConcernRecord(P)));
  // Answered: the answer and its source, as the decision read it.
  assert.deepEqual(checkLines(block(writer, "owner:birch moor ltd")),
    ["  h1 owner check on Birch Moor Ltd: Birch Moor Ltd sells printers online. [source: https://example.invalid/birch]"]);
  // Asked and unanswered: "no answer" with its cause, both the saved comparison's cause and a service's.
  assert.deepEqual(checkLines(block(writer, "owner:cedar holt ltd")), [
    "  h2 owner check on Cedar Holt Ltd: no answer — replay: no saved answer to this question; nothing was sent",
    "  h3 owner check on Cedar Holt Ltd: no answer — no result",
  ]);
  // Never asked: nothing at all. No line says a check was not made, so no absence is printed for the writer to lean on.
  assert.deepEqual(checkLines(block(writer, "owner:dunmore fen ltd")), []);
  assert.doesNotMatch(block(writer, "owner:dunmore fen ltd"), /owner check|no answer|not asked|not checked/);
  // A different owner's check rides no concern it does not bear on.
  assert.doesNotMatch(writer, /Elm Rigg/, "a check on an owner no concern names reached a concern");
  assert.doesNotMatch(block(writer, "owner:birch moor ltd"), /Cedar Holt|Fallow Crest/);
  assert.doesNotMatch(block(writer, "owner:cedar holt ltd"), /Birch Moor Ltd sells/);
});

test("a check follows its owner and its filing after the record is built again, and nowhere else", (t) => {
  const { P } = runDir(t);
  const writer = decisionsForWriter(withHeldChecks(P, readConcernRecord(P)));
  // The filing it was asked with now sits in the register group: the check rides the group, by the filing.
  assert.deepEqual(checkLines(block(writer, "group:rest")), ["  h5 owner check on Fallow Crest Ltd: no answer — no result"]);
  // And the concern that names its owner, a set-aside among the writer's decisions, still carries it.
  assert.deepEqual(checkLines(block(writer, "owner:fallow crest ltd")), ["  h5 owner check on Fallow Crest Ltd: no answer — no result"]);
  // Built again without its owner or its filing, the record carries the check on no concern.
  writeFileSync(P.concernRecord, JSON.stringify({ ...JSON.parse(readFileSync(P.concernRecord, "utf8")),
    concerns: JSON.parse(readFileSync(P.concernRecord, "utf8")).concerns.filter((c) => !/fallow|group:rest/.test(c.concernKey)) }));
  assert.doesNotMatch(decisionsForWriter(withHeldChecks(P, readConcernRecord(P))), /Fallow Crest/);
});

test("the writer is handed the decision's own lines: the same text, concern by concern", (t) => {
  const { P } = runDir(t);
  const decision = concernRecordForDecision(P).text;
  const writer = decisionsForWriter(withHeldChecks(P, readConcernRecord(P)));
  for (const key of ["owner:birch moor ltd", "owner:cedar holt ltd", "owner:dunmore fen ltd", "owner:fallow crest ltd", "group:rest"]) {
    assert.deepEqual(checkLines(block(writer, key)), checkLines(block(decision, key)), `${key}: the writer read a check the decision did not, or missed one it did`);
  }
});

test("with no check held, the writer's decisions are as they were", (t) => {
  const { P } = runDir(t, { checks: [] });
  const raw = readConcernRecord(P);
  assert.equal(decisionsForWriter(withHeldChecks(P, raw)), decisionsForWriter(raw));
  rmSync(P.ownerChecks);
  assert.equal(decisionsForWriter(withHeldChecks(P, readConcernRecord(P))), decisionsForWriter(raw), "a run with no checks file is a run with no checks");
});

test("a correction is handed the checks on the concerns decided again, and the owed findings carry theirs", (t) => {
  const { P } = runDir(t);
  // The correction after a return, and a repair's correction: the concerns decided again, as they now stand.
  const redecided = redecidedForWriter(withHeldChecks(P, readConcernRecord(P)), ["owner:cedar holt ltd"]);
  assert.deepEqual(checkLines(redecided), [
    "  h2 owner check on Cedar Holt Ltd: no answer — replay: no saved answer to this question; nothing was sent",
    "  h3 owner check on Cedar Holt Ltd: no answer — no result",
  ]);
  // A decided finding the writer left out is handed with its concern, and with the check that bears on it.
  writeFileSync(P.findings, JSON.stringify({ findings: [
    { ordinal: 1, mark: "QZORVAK", concern_key: "owner:birch moor ltd", band: "Medium" },
    { ordinal: 2, mark: "QZORVAK", concern_key: "owner:dunmore fen ltd", band: "Low" },
    { ordinal: 3, mark: "QZORVA", concern_key: "group:rest", band: "Low" },
  ] }));
  const owed = owedForTheWriter(P);
  assert.deepEqual(owed.keys, ["owner:cedar holt ltd"]);
  assert.match(owed.text, /owner check on Cedar Holt Ltd: no answer — replay: no saved answer/);
});

test("every place the writer reads a decision hands it the record with its checks", () => {
  // The writer's decisions are built in these calls and no others. Each takes the record through withHeldChecks, so a
  // new call that reads the record bare is caught here, not on a run where an unanswered check reached the writer as
  // nothing.
  const skip = new Set(["test", "node_modules", "skills"]), files = [];
  for (const e of nonEmpty(readdirSync(DRIVER, { recursive: true, withFileTypes: true }), "the driver's own entries")) {
    const at = join(e.parentPath ?? e.path, e.name);
    const rel = at.slice(DRIVER.length).split(/[\\/]/);
    if (e.isFile() && e.name.endsWith(".mjs") && !rel.slice(0, -1).some((p) => skip.has(p))) files.push(at);
  }
  const calls = [];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\b(decisionsForWriter|redecidedForWriter|writerDecisions)\(([^)]*\)?)/g)) {
      if (/export (const|function)/.test(src.slice(Math.max(0, m.index - 40), m.index))) continue;   // the definitions
      calls.push({ file: f.slice(DRIVER.length), fn: m[1], arg: m[2] });
    }
    // The owed findings' block renders each concern from the record taken through withHeldChecks, whatever else it is passed.
    for (const m of src.matchAll(/renderConcern\(byKey\.get\(k\)[,)]/g)) calls.push({ file: f.slice(DRIVER.length), fn: "renderConcern", arg: src.slice(Math.max(0, m.index - 400), m.index) });
  }
  assert.ok(calls.length >= 7, `the writer's decision calls were not all found (${calls.length})`);
  for (const c of calls) assert.match(c.arg, /withHeldChecks\(/, `${c.file}: ${c.fn} reads the record without its owner checks`);
});
