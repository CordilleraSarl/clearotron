// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// — A RE-STAMPED DEMOTION IS THE STAMP THE DRIVER DEMOTED, AND A READ ANY STEP LOGGED BACKS IT.
//
// The recheck after a correction is shown every stamp the driver demoted as unprovable that reads
// `verified-from-record` again. Matched by the mark's text, one demotion named every finding of that word,
// and on a crowded register many owners file the same word: the review was told that findings whose records
// the run had read were unbacked, and a blocking verdict carries that to the top of the report. A row now
// names the stamp it demoted, its meter on its record, and a read any step of the run has logged (the
// derivation's own rule) backs the stamp again. A stamp on a record the run never read is still reported.
//
// Invented marks, owners and records throughout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { demotedStampReasserted, evidenceClaimTable, evidenceClaimViolations } from "../evidence-claim-invariant.mjs";
import { readOkRecordUris, unprovableRecordBases } from "../recall-reconciliation.mjs";
import { driverSource } from "./driver-source.mjs";

const verified = (source) => ({ token: "high", basis: "verified-from-record", source });
const finding = (ordinal, owner, meters, mark = "VELMORA") => ({ ordinal, mark, owner: { name: owner }, band: "Medium",
  legal_position: "The registration is live for the same goods.", practical_position: "The owner trades under it.", meters });
const R1 = "/mark/zz/vel-0001";
const R2 = "/mark/zz/vel-0002";
// The driver's own row, as the derivation writes it: the stamp's record, its meter and why it could not back it.
const DEMOTED = [{ ordinal: 1, mark: "VELMORA", meter: "mark_similarity", uri: R1, from: "verified-from-record",
  to: "inferred-from-signal", why: "record-on-disk-never-read" }];
const reported = (after, demotions = DEMOTED, wasRead, before) =>
  demotedStampReasserted(after, demotions, { wasRead, before }).map((v) => `${v.finding}/${v.meter}`);
const readOnly = (...uris) => (uri) => uris.includes(uri);

test("two findings of the same word: only the stamp on the demoted record is reported", () => {
  const after = [
    finding(1, "Brisk Ladle Co", { mark_similarity: verified(R1) }),
    finding(2, "Tarrow Freight", { mark_similarity: verified(R2) }),
  ];
  assert.deepEqual(reported(after, DEMOTED, readOnly(R2)), ["VELMORA|Brisk Ladle Co/mark_similarity"],
    "a finding of the same word on another record, which the run read, was reported as unbacked");
  const [row] = demotedStampReasserted(after, DEMOTED, { wasRead: readOnly(R2) });
  assert.equal(row.uri, R1, "the row names the record the stamp cites");
  assert.equal(row.demotedWhy, "record-on-disk-never-read", "the driver's reason travels with the row");
});

test("an unread record called verified again is still reported, and the table says so", () => {
  const after = [finding(1, "Brisk Ladle Co", { mark_similarity: verified(`https://register.example${R1}`) })];
  const r = evidenceClaimViolations({ before: after, after, demotions: DEMOTED, wasRead: readOnly(R2) });
  assert.deepEqual(r.violations.map((v) => v.arm), ["demoted-stamp-reasserted"],
    "a stamp the driver demoted, on a record no step has read, was not reported");
  const table = evidenceClaimTable(r.violations);
  assert.match(table, /\| VELMORA\|Brisk Ladle Co \| mark_similarity \| the driver demoted this stamp \(record-on-disk-never-read\) and it reads verified-from-record again \|/);
  assert.ok(table.endsWith("Say for each whether the claim is still supported. A claim whose support was removed must be removed, "
    + "weakened or explicitly caveated; a stamp the driver could not back must not read verified-from-record "
    + "while no step of the run has logged a read of its record."), "the table's closing sentence is not design's");
  assert.doesNotMatch(table, /this pass/, "the table still asks for a read in one pass");
});

test("a read logged after the demotion backs the stamp, and only a read of its own record", () => {
  const after = [finding(1, "Brisk Ladle Co", { mark_similarity: verified(R1) })];
  assert.deepEqual(reported(after, DEMOTED, readOnly(R1)), [], "a later read of the record did not clear the flag");
  assert.deepEqual(reported(after, DEMOTED, readOnly(R2)), ["VELMORA|Brisk Ladle Co/mark_similarity"],
    "a read of another record cleared the flag");
  // The goods view is a read like any other: the reading log is the one every step writes, read the derivation's way.
  const log = [
    { tool: "band_record", args: { record_id: R1, goods: true }, ok: true, session: "an-invented-later-step" },
    { tool: "band_record", args: { record_id: R2 }, ok: false },
  ].map((x) => JSON.stringify(x)).join("\n");
  const set = readOkRecordUris(log);
  assert.deepEqual(reported(after, DEMOTED, (uri) => set.has(uri)), [], "a logged goods-view read did not back the stamp");
  assert.deepEqual(reported([finding(1, "Brisk Ladle Co", { mark_similarity: verified(R2) })], [{ ...DEMOTED[0], uri: R2 }],
    (uri) => set.has(uri)), ["VELMORA|Brisk Ladle Co/mark_similarity"], "a failed read backed the stamp");
});

test("another meter on the demoted record is not the stamp the driver ruled on, and the derivation still demotes it", () => {
  const after = [finding(1, "Brisk Ladle Co", { goods_proximity: verified(R1) })];
  assert.deepEqual(reported(after), [], "a stamp on another meter was reported as the demoted one");
  const unprovable = unprovableRecordBases({ findings: after, hasRecord: () => true, wasRead: () => false });
  assert.deepEqual(unprovable.map((d) => [d.meter, d.uri, d.why]), [["goods_proximity", R1, "record-on-disk-never-read"]],
    "the derivation no longer demotes an unread stamp on another meter");
});

test("another finding's stamp on a source that is not a register record is not reported", () => {
  const after = [finding(3, "Orrin Glassworks", { mark_similarity: verified("https://shop.example/velmora-listing") })];
  assert.deepEqual(reported(after), [], "a web source of the same word was reported as a demoted register stamp");
});

test("the demoted stamp re-sent on another record is followed by its finding, and reported until a step reads it", () => {
  const R3 = "/mark/zz/vel-0003";
  // The record the correction started from: the stamp as the driver left it, demoted, its source kept.
  const before = [finding(1, "Brisk Ladle Co", { mark_similarity: { token: "high", basis: "inferred-from-signal", source: R1 } })];
  const resent = [finding(1, "Brisk Ladle Co", { mark_similarity: verified(R3) })];
  assert.deepEqual(reported(resent, DEMOTED, readOnly(R2), before), ["VELMORA|Brisk Ladle Co/mark_similarity"],
    "a demoted stamp re-sent as verified on a record no step has read was not reported");
  assert.equal(demotedStampReasserted(resent, DEMOTED, { wasRead: readOnly(R2), before })[0].uri, R3,
    "the row does not name the record the stamp now cites");
  assert.deepEqual(reported(resent, DEMOTED, readOnly(R3), before), [], "a logged read of the record it now cites did not back it");
  const onAPage = [finding(1, "Brisk Ladle Co", { mark_similarity: verified("https://shop.example/velmora-listing") })];
  assert.deepEqual(reported(onAPage, DEMOTED, readOnly(R1, R2, R3), before), ["VELMORA|Brisk Ladle Co/mark_similarity"],
    "a demoted stamp re-sent as verified on a source no read can back was not reported");
  const r = evidenceClaimViolations({ before, after: resent, demotions: DEMOTED, wasRead: readOnly(R2) });
  assert.deepEqual(r.violations.filter((v) => v.arm === "demoted-stamp-reasserted").map((v) => v.finding), ["VELMORA|Brisk Ladle Co"],
    "the whole check does not follow the demoted finding");
});

test("a row that names no record is matched by the mark's text, as before", () => {
  const after = [
    finding(1, "Brisk Ladle Co", { mark_similarity: verified(R1) }),
    finding(2, "Tarrow Freight", { mark_similarity: verified(R2) }),
  ];
  const noRecord = [{ mark: "velmora", meter: "mark_similarity", why: "record-on-disk-never-read" }];
  assert.deepEqual(reported(after, noRecord), ["VELMORA|Brisk Ladle Co/mark_similarity", "VELMORA|Tarrow Freight/mark_similarity"]);
  assert.deepEqual(reported(after, noRecord, readOnly(R2)), ["VELMORA|Brisk Ladle Co/mark_similarity"],
    "a logged read did not back a stamp matched by its mark");
  assert.deepEqual(reported(after, DEMOTED), ["VELMORA|Brisk Ladle Co/mark_similarity"],
    "with no reads given, a stamp on another record was reported");
});

test("the correction step hands the check the run's reading log, read the derivation's way", () => {
  const src = driverSource("steps/correction-cycle.mjs");
  assert.match(src, /import \{[^}]*readOkRecordUris[^}]*\} from "\.\.\/recall-reconciliation\.mjs"/);
  assert.match(src, /readOkRecordUris\(readFileSync\(P\.readingLog, "utf8"\)\)/, "the check is not given the run's reads");
  assert.match(src, /evidenceClaimViolations\(\{[^}]*demotions,\s*wasRead: \(uri\) => readSet\.has\(uri\) \}\)/,
    "the reads do not reach the check");
});
