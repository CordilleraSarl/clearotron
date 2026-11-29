// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// an-archived-record-log-reads-as-the-plain-one.test.mjs — a run's register record log reads the same whether it is the
// plain `register-record-bodies.jsonl` or the `.gz` an archived run keeps (design, 2026-11-29: a lossless gzip of the
// same bytes, with `.gz` appended to the name, and every reader handling both before any archive is compressed).
//
// Every reader of the log's contents is asked the same questions of the plain log and of its compressed form, and must
// give the same answers: the index lookups (`recordBodyFromLog`, `heldRecordBodies`), the line walk
// (`forEachLedgerLine`), the run-scoped fold (`collectRecordBodiesAndReceipts`) and the whole-text read. Then the one
// rule that keeps two forms safe: nothing is appended while the `.gz` exists, so a write to an archived run unpacks it
// first, and wherever both forms are present the plain one is the whole log.
//
// NO VENDOR RECORD AND NO REAL MARK live here. Bodies are invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { makeLedger, recordBodyFromLog, heldRecordBodies } from "../ledger.mjs";
import { RUN_RECORD_LOG_FILE } from "../ledger-path.mjs";
import { archiveRecordLog, readRecordLogText, recordLogForms, unpackRecordLog, statRecordLog } from "../record-log-file.mjs";
import { forEachLedgerLine, collectRecordBodiesAndReceipts } from "../../../driver/registry-fidelity.mjs";
import { heldRecordProvenance, heldBodiesOf } from "../../../driver/goods-evidence.mjs";
import { bandGoodsIndex } from "../../../driver/record-goods.mjs";

const PREFIX = "clearance-quillmere-amber-lattice-";
const row = (id, body, extra = {}) => ({ ts: "2026-11-29T10:00:00.000Z", provider: "fixture", agentId: "a", sessionKey: `${PREFIX}unit`,
  sessionId: null, target: `/mark/em/${id}`, body, ...extra });
const ROWS = [
  row("qm-001", { id: "qm-001", mark: "QUILLMERE", goods: "Software" }),
  row("qm-002", { id: "qm-002", mark: "QUILLMARE", goods: "Games" }),
  row("qm-003", null),
  row("qm-002", { id: "qm-002", mark: "QUILLMARE", goods: "Games and toys" }, { refreshed: true }),
  { ...row("other-9", { id: "other-9", mark: "ELSEWHERE" }), sessionKey: "clearance-someone-else-x" },
];

function runLog() {
  const dir = mkdtempSync(join(tmpdir(), "archived-record-log-"));
  mkdirSync(join(dir, "_driver"), { recursive: true });
  const path = join(dir, "_driver", RUN_RECORD_LOG_FILE);
  writeFileSync(path, ROWS.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { dir, path };
}
const plainOf = (v) => (v instanceof Map ? [...v.entries()].map(([k, x]) => [k, plainOf(x)]) : v instanceof Set ? [...v].sort()
  : Array.isArray(v) ? v.map(plainOf) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainOf(x)])) : v);

/** Every reader's answer about the log at `path`, in one comparable value. */
function answers(path) {
  const lines = [];
  const walk = forEachLedgerLine(path, (l) => lines.push(l));
  return {
    walk: { lines: walk.lines, error: walk.error, text: lines },
    one: ["qm-001", "qm-002", "qm-003", "other-9", "nope"].map((id) => recordBodyFromLog(path, `/mark/em/${id}`)),
    held: plainOf(heldRecordBodies(path, ["qm-001", "qm-002", "qm-003", "nope"])),
    fold: plainOf(collectRecordBodiesAndReceipts(path, PREFIX)),
    text: readRecordLogText(path),
    size: statRecordLog(path).size,
  };
}

test("an archived log answers every reader exactly as the plain one did", () => {
  const { dir, path } = runLog();
  try {
    const before = answers(path);
    assert.equal(before.one[0]?.mark, "QUILLMERE", "premise: the plain log is read");
    const plainBytes = readFileSync(path);
    const r = archiveRecordLog(path);
    assert.equal(r.outcome, "compressed");
    assert.deepEqual(recordLogForms(path), { plain: false, gz: true });
    assert.ok(gunzipSync(readFileSync(`${path}.gz`)).equals(plainBytes), "the .gz is not the same bytes in the same order");
    assert.deepEqual(answers(path), before, "a reader answers differently from the compressed log");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("archiving twice, or with nothing to archive, leaves a readable log and says so", () => {
  const { dir, path } = runLog();
  try {
    const before = answers(path);
    assert.equal(archiveRecordLog(path).outcome, "compressed");
    assert.equal(archiveRecordLog(path).outcome, "already-compressed");
    assert.deepEqual(answers(path), before);
    rmSync(`${path}.gz`);
    assert.equal(archiveRecordLog(path).outcome, "absent");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("with both forms present the plain log is the whole log: an interrupted archive, then a re-archive", () => {
  const { dir, path } = runLog();
  try {
    assert.equal(archiveRecordLog(path).outcome, "compressed");
    // An archive interrupted after its .gz was renamed into place and before the plain log was removed; and a plain
    // log that has since gained a line the .gz does not hold.
    writeFileSync(path, gunzipSync(readFileSync(`${path}.gz`)));
    appendFileSync(path, JSON.stringify(row("qm-004", { id: "qm-004", mark: "QUILLMORE" })) + "\n");
    assert.deepEqual(recordLogForms(path), { plain: true, gz: true });
    assert.equal(recordBodyFromLog(path, "/mark/em/qm-004")?.mark, "QUILLMORE", "the plain log, which is whole, was not the one read");
    const whole = answers(path);
    assert.equal(archiveRecordLog(path).outcome, "compressed", "a re-archive compresses from the plain log");
    assert.deepEqual(recordLogForms(path), { plain: false, gz: true });
    assert.deepEqual(answers(path), whole, "the re-archive lost what the plain log held");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a write to an archived run's log unpacks it first, so nothing is appended beside a .gz", () => {
  const { dir, path } = runLog();
  try {
    assert.equal(archiveRecordLog(path).outcome, "compressed");
    const { logRecordBody } = makeLedger("fixture");
    logRecordBody({ recordLog: path, agentId: "a", sessionKey: `${PREFIX}closure` }, "/mark/em/qm-005", { id: "qm-005", mark: "QUILLMERRY" });
    assert.deepEqual(recordLogForms(path), { plain: true, gz: false }, "the write left the .gz beside a plain log");
    assert.equal(recordBodyFromLog(path, "/mark/em/qm-001")?.mark, "QUILLMERE", "the archived lines were lost on the write");
    assert.equal(recordBodyFromLog(path, "/mark/em/qm-005")?.mark, "QUILLMERRY", "the new line was not written");
    assert.equal(readRecordLogText(path).trim().split("\n").length, ROWS.length + 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("unpacking is safe to repeat, and drops a stale .gz when the plain log is already there", () => {
  const { dir, path } = runLog();
  try {
    const before = answers(path);
    copyFileSync(path, `${path}.copy`);
    assert.equal(archiveRecordLog(path).outcome, "compressed");
    assert.equal(unpackRecordLog(path), "unpacked");
    assert.equal(unpackRecordLog(path), "plain");
    assert.deepEqual(answers(path), before);
    assert.equal(archiveRecordLog(path).outcome, "compressed");
    copyFileSync(`${path}.copy`, path);
    assert.equal(unpackRecordLog(path), "dropped-stale-gz");
    assert.equal(existsSync(`${path}.gz`), false);
    assert.deepEqual(answers(path), before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the driver's whole-log readers read an archived log as the plain one", () => {
  const { dir, path } = runLog();
  try {
    const read = () => ({
      provenance: plainOf(heldRecordProvenance(dir)),
      bodies: plainOf(heldBodiesOf(dir, ["/mark/em/qm-001", "/mark/em/qm-002", "/mark/em/nope"])),
      goods: plainOf(bandGoodsIndex(dir)),
    });
    const before = read();
    assert.ok(JSON.stringify(before.bodies).includes("QUILLMERE"), "premise: the plain log is read");
    assert.equal(archiveRecordLog(path).outcome, "compressed");
    assert.deepEqual(read(), before, "a driver reader answers differently from the compressed log");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a what-if sandbox's gap check counts an archived log as held, so a missing one is reported", async () => {
  const { sandboxGaps } = await import("../../../driver/stage-context.mjs");
  const { dir, path } = runLog();
  const shadow = mkdtempSync(join(tmpdir(), "archived-record-log-shadow-"));
  try {
    assert.equal(archiveRecordLog(path).outcome, "compressed");
    const manifest = [{ path, dir: false, kind: "tool-mediated" }];
    const gaps = sandboxGaps(manifest, dir, shadow);
    assert.deepEqual(gaps.map((g) => g.rel), [join("_driver", RUN_RECORD_LOG_FILE)],
      "a canonical run holding only the .gz reads as holding no record log, so a sandbox without it is not a gap");
    mkdirSync(join(shadow, "_driver"), { recursive: true });
    copyFileSync(`${path}.gz`, join(shadow, "_driver", `${RUN_RECORD_LOG_FILE}.gz`));
    assert.deepEqual(sandboxGaps(manifest, dir, shadow), [], "a sandbox holding the .gz still reads as missing the log");
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(shadow, { recursive: true, force: true }); }
});
