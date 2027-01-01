// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the writer's save and the review after a repair, on invented records, with a resume in a fresh process
//
// THE RUN'S RECORD OF A REPAIRED STEP SURVIVES A RESUME AND IS IN FRONT OF THE REVIEW OF REPAIRS.
//
// A step naming a party no finding identifies goes to the writer's repair, and what the repair did with it is kept for
// whoever audits the run, never for a client (design, 2026-12-31): which step, which names, what the save did, and
// why. The names handed and that record are kept in the run's own folder, so a resumed run, a fresh process with
// nothing in memory, still reads them. The review after the repair keeps the same account in its own record, beside
// the steps it lists before and after. No writer or client sentence is added. Every name here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { driverDir } from "../../shared/driver-dir.mjs";
import { recordSynthesis } from "../synthesis-record.mjs";
import { recordStepNamesHanded } from "../step-names-handed.mjs";
import { snapshotRepairBase } from "../repair-scope.mjs";
import { synthesisFindings } from "./mock-stage-fixtures.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const NARRATIVE = {
  spine: "Dominant-element analysis. The shared element carries both marks, and a register would weigh it first. "
    + "The conflicting registration covers the same distinctive element in the filed class, and the goods overlap.",
  verdict: "The identical registration in the searched class drives the read, and the position is adverse on the current filing.",
  coverage: { read: "The instructed registers were enumerated to completeness on the named band." },
};
const PARTY = "Brenmoor Ventures";
const NAMED = { id: 1, kind: "commercial-decision", text: `Decide whether to approach ${PARTY} before the launch.`, ordinals: [1] };
const REPAIRED = { ...NAMED, text: "Decide whether to approach the owner of finding 1 before the launch." };
const record = (actions) => ({ ...JSON.parse(synthesisFindings(null)), actions });
const dirs = [];
test.after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const events = (dir, name) => {
  const at = driverDir(dir, "run.jsonl");
  return existsSync(at) ? readFileSync(at, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.event === name) : [];
};

test("the save's record of a repaired step, and the names handed, survive a resume and reach the review of repairs", () => {
  const dir = mkdtempSync(join(tmpdir(), "step-trace-")); dirs.push(dir);
  mkdirSync(driverDir(dir), { recursive: true });
  const first = recordSynthesis(dir, { narrative: NARRATIVE, findings: record([NAMED]) });
  assert.equal(first.refused, null, `the writer's first save was refused: ${first.refused}`);
  // The delivery check hands the name to the writer's repair, and the record before the repair is kept for its review.
  recordStepNamesHanded(dir, [PARTY]);
  assert.ok(snapshotRepairBase(dir), "the record before the repair was not kept");
  const repair = recordSynthesis(dir, { narrative: NARRATIVE, findings: record([REPAIRED]) });
  assert.equal(repair.refused, null, `the repair's save was refused: ${repair.refused}`);
  const [row] = events(dir, "uncarded-step-names");
  assert.ok(row, "the save wrote no record of what it did with the step");
  assert.deepEqual(row.steps, [{ id: 1, change: "name-removed", names: [PARTY], reason: "no finding in this report identifies it" }]);
  assert.equal(JSON.stringify(row).includes(REPAIRED.text), false, "the record copied the writer's words");

  // A RESUME: a fresh process, with nothing of the first one in memory, reads the run's folder alone.
  const script = `
    const [dir, here] = process.argv.slice(1);
    const { pathToFileURL } = await import("node:url");
    const { readStepNamesHanded } = await import(pathToFileURL(here + "/../step-names-handed.mjs").href);
    const { postRepairScope } = await import(pathToFileURL(here + "/../repair-review-run.mjs").href);
    const { listForReview } = await import(pathToFileURL(here + "/../repair-scope.mjs").href);
    const { paths } = await import(pathToFileURL(here + "/../stages.mjs").href);
    const { readFileSync } = await import("node:fs");
    const scope = postRepairScope(dir, paths(dir), { changed: [] }, { baseKept: true });
    const rows = readFileSync(dir + "/_driver/run.jsonl", "utf8").split("\\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.event === "uncarded-step-names");
    const steps = scope.changed ? listForReview(scope.changed, []).changes.filter((c) => c.kind === "action") : [];
    console.log(JSON.stringify({ handed: readStepNamesHanded(dir), rows: rows.length, mode: scope.mode, uncardedSteps: scope.uncardedSteps ?? null, steps }));`;
  const out = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script, dir, HERE], { encoding: "utf8" }).trim().split("\n").pop());
  assert.deepEqual(out.handed, [PARTY], "a resumed run no longer knows the names handed");
  assert.equal(out.rows, 1, "a resumed run lost the save's record");
  assert.equal(out.mode, "narrowed", `the review of repairs did not see the change: ${out.mode}`);
  assert.deepEqual(out.uncardedSteps, row.steps, "the review of repairs does not hold the same account of the step");
  assert.equal(out.steps.length, 1, "the review is not shown the changed step");
  assert.equal(out.steps[0].change, "changed");
  assert.equal(out.steps[0].before.text, NAMED.text);
  assert.equal(out.steps[0].after.text, REPAIRED.text);
});
