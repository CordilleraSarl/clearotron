// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ARCHIVED RUN KEEPS ITS RECORD LOG COMPRESSED, AND WHOLE (design, 2026-11-29: a lossless gzip of the record-body log,
// `.gz` appended to its name, the same bytes in the same order; the readers take both forms before the writer switches).
//
// Both products' archive steps (run-end-state.mjs `archive`, pipeline-knockout.mjs `archive`) compress the archived run's
// `_driver/register-record-bodies.jsonl` under the log's own write lock (ledger.mjs `archiveRunRecordLog`):
//   · the `.gz` is written to a temporary file, read back and checked to decompress to the same bytes, published by an
//     atomic rename, and only then is the plain log removed;
//   · a round trip that fails, a log that changed while it was compressed, and a lock that could not be had each leave
//     the plain log as it was, readable, and no temporary file behind;
//   · an interrupted archive (both forms present) and a repeated one leave a log every reader reads whole.
// The runs and their records are invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

import { archive as archiveClearance } from "../run-end-state.mjs";
import { archive as archiveKnockout } from "../pipeline-knockout.mjs";
import { archiveRunRecordLog, recordBodyFromLog } from "../../providers/_shared/ledger.mjs";
import { runRecordLogPath } from "../../providers/_shared/ledger-path.mjs";
import { archiveRecordLog, readRecordLogText, recordLogForms } from "../../providers/_shared/record-log-file.mjs";

const TEMP = [];
after(() => { for (const d of TEMP) rmSync(d, { recursive: true, force: true }); });

const row = (id, body) => JSON.stringify({ ts: "2026-11-30T10:00:00.000Z", provider: "fixture", agentId: "a",
  sessionKey: "clearance-velmora-unit", sessionId: null, target: `/mark/em/${id}`, body }) + "\n";
// Enough rows that the log is not trivially small, with a multi-byte character so a byte, not a character, is compared.
const LOG = Array.from({ length: 400 }, (_, i) => row(`vm-${i}`, { id: `vm-${i}`, mark: i % 2 ? "VELMORA" : "VELMÖRA", goods: `Class ${i % 45 + 1} goods` })).join("");

/** A finished run with a record log, and the place its archive goes. */
function finishedRun() {
  const root = mkdtempSync(join(tmpdir(), "archived-run-log-"));
  TEMP.push(root);
  const runDir = join(root, "live", "2026-11-30-velmora");
  mkdirSync(join(runDir, "_driver"), { recursive: true });
  writeFileSync(runRecordLogPath(runDir), LOG);
  return { runDir, archiveDir: join(root, "archive", "2026-11", "2026-11-30-velmora") };
}
const strays = (dir) => readdirSync(join(dir, "_driver")).filter((f) => /\.tmp-/.test(f));

for (const [product, archive] of [["a clearance", archiveClearance], ["a Knockout", archiveKnockout]]) {
  test(`${product}'s archive compresses its record log to the same bytes, and every reader reads it as before`, () => {
    const run = finishedRun();
    const before = recordBodyFromLog(runRecordLogPath(run.runDir), "/mark/em/vm-7");
    assert.equal(archive(run), run.archiveDir);
    const log = runRecordLogPath(run.archiveDir);
    assert.deepEqual(recordLogForms(log), { plain: false, gz: true }, "the archived log was not left compressed alone");
    assert.ok(gunzipSync(readFileSync(`${log}.gz`)).equals(Buffer.from(LOG)), "the compressed log is not the same bytes");
    assert.equal(readRecordLogText(log), LOG);
    assert.deepEqual(recordBodyFromLog(log, "/mark/em/vm-7"), before, "a reader reads another body from the compressed log");
    assert.ok(readFileSync(`${log}.gz`).length < Buffer.byteLength(LOG), "nothing was saved");
    assert.deepEqual(strays(run.archiveDir), [], "a temporary file was left behind");
  });
}

test("a round trip that fails, or a log that changed while it was compressed, leaves the plain log as it was", () => {
  for (const [what, gzip, outcome] of [
    ["a compressed file that decompresses to other bytes", (b) => gzipSync(Buffer.concat([b, Buffer.from("x")])), "round-trip-failed"],
    ["a compressed file that does not decompress", () => Buffer.from("not a gzip stream"), "failed"],
  ]) {
    const run = finishedRun();
    const log = runRecordLogPath(run.runDir);
    assert.equal(archiveRunRecordLog(run.runDir, { gzip }).outcome, outcome, what);
    assert.deepEqual(recordLogForms(log), { plain: true, gz: false }, what);
    assert.equal(readFileSync(log, "utf8"), LOG, `${what}: the plain log changed`);
    assert.deepEqual(strays(run.runDir), [], `${what}: a temporary file was left behind`);
  }
  // A line appended while the log was being compressed: the compressed copy lacks it, so it is not published.
  const run = finishedRun();
  const log = runRecordLogPath(run.runDir);
  const late = row("vm-late", { id: "vm-late" });
  const r = archiveRunRecordLog(run.runDir, { gzip: (b) => { appendFileSync(log, late); return gzipSync(b); } });
  assert.equal(r.outcome, "changed-while-compressing");
  assert.deepEqual(recordLogForms(log), { plain: true, gz: false });
  assert.equal(readFileSync(log, "utf8"), LOG + late, "the line written meanwhile was lost");
  assert.deepEqual(strays(run.runDir), []);
});

test("an interrupted archive and a repeated one leave a log every reader reads whole", () => {
  // Interrupted after the compressed copy was published and before the plain log went: both forms, the plain one whole.
  const run = finishedRun();
  const log = runRecordLogPath(run.runDir);
  writeFileSync(`${log}.gz`, gzipSync(Buffer.from(LOG.slice(0, 100))));
  assert.equal(readRecordLogText(log), LOG, "with both forms present the plain log is not the one read");
  assert.equal(archiveRunRecordLog(run.runDir).outcome, "compressed", "the interrupted archive was not finished");
  assert.ok(gunzipSync(readFileSync(`${log}.gz`)).equals(Buffer.from(LOG)), "the stale compressed copy was kept");
  // Repeated: nothing to do, and the log reads as before.
  assert.equal(archiveRunRecordLog(run.runDir).outcome, "already-compressed");
  assert.equal(readRecordLogText(log), LOG);
  // A run with no record log is left alone, and no directory is made for one.
  const empty = mkdtempSync(join(tmpdir(), "archived-run-nolog-"));
  TEMP.push(empty);
  assert.equal(archiveRunRecordLog(empty).outcome, "absent");
  assert.equal(existsSync(join(empty, "_driver")), false);
});

test("a log whose write lock is held stays plain: nothing is appended while it is compressed", () => {
  const run = finishedRun();
  const log = runRecordLogPath(run.runDir);
  mkdirSync(`${log}.lock`);   // held by a writer that is alive (fresh)
  try {
    assert.equal(archiveRunRecordLog(run.runDir).outcome, "locked");
    assert.deepEqual(recordLogForms(log), { plain: true, gz: false });
  } finally { rmdirSync(`${log}.lock`); }
  assert.equal(archiveRunRecordLog(run.runDir).outcome, "compressed", "once the lock is free the log is compressed");
  assert.equal(existsSync(`${log}.lock`), false, "the lock was left held");
});

test("the compressor reads back what it wrote, not the buffer it meant to write", () => {
  // The compressed bytes are right, and a byte changes on their way to disk: only a check of the file written sees it.
  const run = finishedRun();
  const log = runRecordLogPath(run.runDir);
  const onTheWay = (p, b) => { const c = Buffer.from(b); c[c.length - 5] ^= 0xff; writeFileSync(p, c); };
  assert.notEqual(archiveRecordLog(log, { write: onTheWay }).outcome, "compressed", "a file that does not read back was published");
  assert.deepEqual(recordLogForms(log), { plain: true, gz: false });
  assert.equal(readFileSync(log, "utf8"), LOG);
  assert.deepEqual(strays(run.runDir), []);
});
