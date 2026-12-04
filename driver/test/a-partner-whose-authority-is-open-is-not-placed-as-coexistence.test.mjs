// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A PARTNER WHOSE AUTHORITY IS OPEN IS NOT PLACED AS COEXISTENCE.
//
// A title held by the client's apparent partner reached a delivered report among the marks that can coexist. The
// writer's own record said the market overlap was real: the partner's use confirmed, for goods of high proximity, and
// the strongest likelihood the client's framework has. Its first action asked the client to establish its authority to
// use the title, a condition still open. The lawyer rated the same conflict high, subject to the relationship. The
// uncertainty was about rights under an agreement, and the record placed it as if there were no conflict.
//
// The writer's save now refuses that record once in a run: a finding placed as coexistence-partner while a consent or
// senior-clearance action is open on it and its meters record confirmed use for high-proximity goods. A repeat is
// accepted as sent and the run's record says so, so a run always delivers. Every mark and owner here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { recordSynthesis, acceptSynthesis, FINDINGS_FILE } from "../synthesis-record.mjs";
import { partnerConditionFaults, partnerConditionRefusal, AUTHORITY_CONDITION_KINDS, PARTNER_CONDITION_TOKEN } from "../partner-condition.mjs";
import { CONDITION_KINDS } from "../findings-model.mjs";
import { synthesisFindings } from "./mock-stage-fixtures.mjs";

const NARRATIVE = {
  spine: "Dominant-element analysis. The whole title is held by another studio for the same games, and its game is live. "
    + "The shared title carries both offerings, and a register would weigh it first.",
  verdict: "The other studio's registered title drives the read, subject to the client's authority to use it.",
  coverage: { read: "The instructed registers were enumerated to completeness on the named band." },
};
const AUTHORITY = "The client's authority to use the registered TORCHVALE title is not on the record searched.";
const STEP = { id: 1, kind: "senior-clearance", text: "Establish the client's authority to use the registered TORCHVALE title.", ordinals: [1], condition: AUTHORITY };

/** The partner's finding as the delivered record carried it: coexistence, with the market overlap in its own meters. */
function partnerFinding(over = {}) {
  const base = JSON.parse(synthesisFindings(null)).findings[0];
  const f = structuredClone(base);
  Object.assign(f, {
    ordinal: 1, mark: "TORCHVALE", band: "High", disposition: "coexistence-partner",
    owner: { ...f.owner, name: "Brindle Hollow Studio" },
    net: "Without title authority, Brindle Hollow Studio would probably win over the proposed title for online games.",
    manageable: { category: "commercial-partner", reason: "The platform promotes the studio's existing game; the open point is the client's title authority." },
  });
  f.meters.goods_proximity = { token: "high", basis: "verified-from-record", source: f.owner.registrations[0].uri };
  f.meters.use = { token: "confirmed", basis: "verified-from-record", source: "https://torchvale.example/" };
  f.use_check = { source: "https://torchvale.example/", quality: "independent" };
  return Object.assign(f, over);
}
const record = (finding = partnerFinding(), actions = [STEP]) => ({ ...JSON.parse(synthesisFindings(null)), findings: [finding], actions: structuredClone(actions) });

const dirs = [];
test.after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const runDir = () => { const d = mkdtempSync(join(tmpdir(), "partner-condition-")); dirs.push(d); mkdirSync(driverDir(d), { recursive: true }); return d; };
const logRows = (dir, event) => (existsSync(driverDir(dir, "run.jsonl")) ? readFileSync(driverDir(dir, "run.jsonl"), "utf8") : "")
  .split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((o) => o.event === event);

test("the delivered shape is read as a fault: coexistence while the authority step is open and the overlap is in the meters", () => {
  assert.deepEqual(partnerConditionFaults(record()), [{ ordinal: 1, action: 1, kind: "senior-clearance" }]);
  assert.deepEqual(partnerConditionFaults(record(partnerFinding(), [{ ...STEP, kind: "consent" }])), [{ ordinal: 1, action: 1, kind: "consent" }]);
  // The kinds are condition kinds, so the step is one the verdict is conditional on.
  for (const k of AUTHORITY_CONDITION_KINDS) assert.ok(CONDITION_KINDS.includes(k), `${k} is not a condition kind`);
});

test("each half is the record's own word: drop either and nothing is read", () => {
  const none = (doc, why) => assert.deepEqual(partnerConditionFaults(doc), [], why);
  // The fix: the conflict placed on its evidence, the authority kept as the condition naming it.
  none(record(partnerFinding({ disposition: "adversarial", manageable: undefined })), "the conflict placed on its evidence was read");
  // A documented coexistence carries no authority step.
  none(record(partnerFinding(), []), "a coexistence with no open authority step was read");
  none(record(partnerFinding(), [{ ...STEP, ordinals: [] }]), "a run-level step was read as naming the finding");
  // A coexistence agreement to extend, or its line to keep, can sit beside a documented coexistence.
  for (const kind of ["coexistence-agreement", "territorial-delimitation", "goods-amendment", "client-fact"])
    none(record(partnerFinding(), [{ ...STEP, kind }]), `a ${kind} step was read as an open authority`);
  // The meters are the market overlap; without them there is no contradiction for code to see.
  const f = partnerFinding();
  none(record({ ...f, meters: { ...f.meters, goods_proximity: { token: "medium", basis: "inferred-from-signal" } } }), "medium goods were read");
  none(record({ ...f, meters: { ...f.meters, use: { token: "not-confirmed", basis: "inferred-from-signal" } } }), "unconfirmed use was read");
  none(record(partnerFinding({ disposition: "distinguished", manageable: { category: "large-competitor", reason: "x" } })), "a distinguished finding was read");
});

test("the refusal names each finding and its step, then the evidence and the two ways out", () => {
  const text = partnerConditionRefusal(`synthesis_${PARTNER_CONDITION_TOKEN}`, [{ ordinal: 1, action: 1, kind: "senior-clearance" }]);
  assert.equal(text, "synthesis_partner_condition_open:1 — finding 1 is placed as coexistence-partner while condition action 1 "
    + "(senior-clearance) is open on it, and its own meters record confirmed use for high-proximity goods. The market overlap "
    + "is evidenced and the client's authority for this use is not on the record. Place and rate it on that evidence, and "
    + "keep the condition action linked to it while the condition is genuinely open. If documented coexistence or the "
    + "client's documented authority stands on the record, cite it in the finding, and take the finding off a condition "
    + "that is no longer open.");
});

test("the writer's save refuses the record once, accepts the repeat as sent, and the run's record says so", () => {
  const dir = runDir();
  const first = recordSynthesis(dir, { narrative: NARRATIVE, findings: record() });
  assert.match(String(first.refused), /^synthesis_partner_condition_open:1 — /, `the first save was not refused for the partner: ${first.refused}`);
  assert.equal(existsSync(join(dir, FINDINGS_FILE)), false, "a refused save wrote the record");

  const again = recordSynthesis(dir, { narrative: NARRATIVE, findings: record() });
  assert.equal(again.refused, null, `the repeat was refused: ${again.refused}`);
  const saved = JSON.parse(readFileSync(join(dir, FINDINGS_FILE), "utf8"));
  assert.equal(saved.findings[0].disposition, "coexistence-partner", "code re-placed the writer's finding");
  assert.equal(saved.findings[0].band, "High", "code re-rated the writer's finding");
  assert.deepEqual(logRows(dir, "partner-condition-kept-on-repeat").map((o) => o.ordinals), [[1]]);
});

test("the corrected record is accepted at once, with the authority step kept as the condition", () => {
  const dir = runDir();
  const fixed = record(partnerFinding({ disposition: "adversarial", manageable: undefined }));
  const r = recordSynthesis(dir, { narrative: NARRATIVE, findings: fixed });
  assert.equal(r.refused, null, `the corrected record was refused: ${r.refused}`);
  const saved = JSON.parse(readFileSync(join(dir, FINDINGS_FILE), "utf8"));
  assert.deepEqual(saved.actions.map((a) => [a.kind, a.ordinals, a.condition]), [["senior-clearance", [1], AUTHORITY]]);
  assert.deepEqual(logRows(dir, "partner-condition-kept-on-repeat"), []);
});

test("acceptance reads the partner only when the save asks, so an accepted save rebuilds as it was accepted", () => {
  const params = { narrative: NARRATIVE, findings: record() };
  assert.equal(acceptSynthesis(params).ok, true, "a rebuild of an accepted save read the partner");
  const asked = acceptSynthesis(params, { partnerCondition: true });
  assert.equal(asked.ok, false);
  assert.match(asked.reason, /^synthesis_partner_condition_open:1 — /);
});
