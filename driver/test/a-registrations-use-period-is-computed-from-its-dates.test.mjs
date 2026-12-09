// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// Whether each registration is still inside its owner's period to start using it: computed from its registration date and
// its office's period, never a default for an office not listed, never restarted by a renewal, against the date of the
// run that served the order. Every record here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { USE_PERIOD_HEADING, addYears, officeOf, periodTable, referenceDate, usePeriod, usePeriodBlock, usePeriodLine } from "../use-period.mjs";

const TABLE = {
  zz: { years: 5, runs_from: "registration", statute: "Invented Act, s. 1", source: "https://law.example/zz" },
  yy: { years: 3, runs_from: null, not_computed: "the provision read states no date the period runs from", statute: "Invented Code, art. 2" },
};
const REF = { date: "2026-12-01", which: "the start of the run that served the order" };
const reg = (registrationDate, office = "zz", extra = {}) => ({ recordId: `/mark/${office}/0001`, registrationDate, ...extra });

test("the issue's cases: inside, ended, renewed and still ended, an office not listed, no registration date", () => {
  assert.equal(usePeriod(reg("2024-12-01"), REF, TABLE).status, "inside", "registered 2 years before, period 5");
  const ended = usePeriod(reg("2017-12-01"), REF, TABLE);
  assert.deepEqual([ended.status, ended.ends], ["ended", "2022-12-01"], "registered 9 years before");
  assert.equal(usePeriod(reg("2014-12-01", "zz", { renewalDate: "2024-12-01" }), REF, TABLE).status, "ended", "a renewal at 10 years is not use and restarts nothing");
  const unlisted = usePeriod(reg("2024-12-01", "xx"), REF, TABLE);
  assert.deepEqual([unlisted.status, unlisted.why, unlisted.years], ["not computed", "period not listed", null], "never a default length");
  assert.deepEqual([usePeriod(reg(null), REF, TABLE).status, usePeriod(reg(null), REF, TABLE).why], ["not computed", "not registered"]);
  assert.equal(usePeriod(reg("2024-12-01", "yy"), REF, TABLE).why, "the provision read states no date the period runs from");
});

test("a saved run replayed months later reads the original run's date, from its own log", () => {
  const dir = mkdtempSync(join(tmpdir(), "use-period-"));
  try {
    mkdirSync(join(dir, "_driver"));
    writeFileSync(join(dir, "_driver", "run.jsonl"), `${JSON.stringify({ ts: "2026-06-15T08:00:00Z", event: "run-start" })}\n${JSON.stringify({ ts: "2026-06-15T09:00:00Z" })}\n`);
    assert.deepEqual(referenceDate(dir), { date: "2026-06-15", which: "the start of the run that served the order" });
    assert.equal(usePeriod(reg("2021-06-16"), referenceDate(dir), TABLE).status, "inside", "the day before the period ends");
    assert.equal(usePeriod(reg("2021-06-15"), referenceDate(dir), TABLE).status, "ended", "the day it ends");
    assert.equal(referenceDate(join(dir, "nowhere")).date, null);
    assert.equal(usePeriod(reg("2021-06-15"), referenceDate(join(dir, "nowhere")), TABLE).why, "no reference date");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("dates: 29 February plus whole years, and an office read from the record id", () => {
  assert.equal(addYears("2020-02-29", 5), "2025-02-28");
  assert.equal(addYears("2020-02-29", 4), "2024-02-29");
  assert.equal(officeOf("/mark/EM/0001"), "em");
  assert.equal(officeOf("bare-id", "BR"), "br");
});

test("the block: the ruled heading, computed registrations one a line, the rest counted by reason; and no conclusion", () => {
  const ps = [usePeriod(reg("2024-12-01"), REF, TABLE), usePeriod(reg("2017-12-01"), REF, TABLE), usePeriod(reg("2024-01-01", "xx"), REF, TABLE), usePeriod(reg("2024-01-01", "xx"), REF, TABLE), usePeriod(reg("2024-01-01", "yy"), REF, TABLE)];
  const block = usePeriodBlock([{ label: 'Row "VELMORA" (Quillan Brewing Co)', periods: ps }, { label: "empty", periods: [] }]);
  const lines = block.split("\n");
  assert.equal(lines[0], USE_PERIOD_HEADING);
  assert.equal(lines[1], 'Row "VELMORA" (Quillan Brewing Co):');
  assert.equal(lines[2], "- /mark/zz/0001 (zz): registered 2024-12-01; period 5 years (Invented Act, s. 1), ends 2029-12-01; reference date 2026-12-01 (the start of the run that served the order): inside");
  assert.match(lines[3], /: ended$/);
  assert.deepEqual(lines.slice(4), ["- 2 registration(s) not computed: period not listed (xx 2)", "- 1 registration(s) not computed: the provision read states no date the period runs from (yy 1)"]);
  assert.ok(!block.includes("empty:"), "a group with no registration is not listed");
  assert.equal(usePeriodBlock([]), "");
  for (const word of ["open to cancellation", "weak", "unenforceable"]) assert.ok(!block.includes(word), word);
  assert.equal(usePeriodLine(usePeriod(reg(null), REF, TABLE)), "- /mark/zz/0001 (zz): not computed: not registered");
});

test("the table: every entry names its statute and source, and only a period from the registration date is computed", () => {
  const t = periodTable();
  for (const [office, e] of Object.entries(t)) {
    assert.ok(e.statute && e.source && e.read && e.rule, `${office} names its rule, statute, source and the date it was read`);
    assert.ok(!/\n/.test(e.rule), `${office}'s rule is one line`);
    if (!e.not_computed) assert.equal(e.runs_from, "registration", `${office} is computed only from the registration date`);
  }
});

// ── delivered on both levels, from the run's files ─────────────────────────────────────────────────────────────────
import { readFileSync } from "node:fs";
import { paths } from "../run-record.mjs";
import { usePeriodExtra, knockoutUsePeriodBlock } from "../use-period-block.mjs";
import { koPaths } from "../stages-knockout.mjs";

test("a clearance: each placement row's registrations, their dates from the named band, written to the run's record", () => {
  const dir = mkdtempSync(join(tmpdir(), "use-period-run-"));
  try {
    const P = paths(dir);
    mkdirSync(join(dir, "_driver"), { recursive: true });
    writeFileSync(P.run, `${JSON.stringify({ ts: "2026-12-01T08:00:00Z", event: "run-start" })}\n`);
    writeFileSync(P.placementModel, JSON.stringify({ placements: [{ mark: "VELMORA", owner: "Quillan Brewing Co", records: ["/mark/em/0001", "/mark/em/0002", "/mark/xx/0003"] }] }));
    writeFileSync(P.registerNamedBand, JSON.stringify({ enumerated: [
      { record_id: "/mark/EM/0001", office: "EM", registration_date: "2024-03-01" },
      { record_id: "/mark/em/0002", office: "EM", registration_date: "2019-03-01" },
      { record_id: "/mark/xx/0003", office: "XX", registration_date: "2024-03-01" },
    ] }));
    const block = usePeriodExtra({ paths: P }, { stage: "synthesis" });
    const lines = block.split("\n");
    assert.equal(lines[0], USE_PERIOD_HEADING);
    assert.equal(lines[1], 'Row "VELMORA" (Quillan Brewing Co):');
    assert.match(lines[2], /^- \/mark\/em\/0001 \(em\): registered 2024-03-01; period 5 years \(Regulation \(EU\) 2017\/1001, Articles 18\(1\) and 58\(1\)\(a\)\), ends 2029-03-01; reference date 2026-12-01 \(the start of the run that served the order\): inside$/);
    assert.match(lines[3], /\/mark\/em\/0002 .*: ended$/);
    assert.equal(lines[4], "- 1 registration(s) not computed: period not listed (xx 1)");
    const doc = JSON.parse(readFileSync(P.usePeriod, "utf8"));
    assert.deepEqual([doc.level, doc.stage, doc.reference.date, doc.groups[0].periods.length], ["clearance", "synthesis", "2026-12-01", 3]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a Knockout: each name's held filings, in the rating message for its names and in the review for all", () => {
  const dir = mkdtempSync(join(tmpdir(), "use-period-ko-"));
  try {
    const K = koPaths(dir);
    mkdirSync(join(dir, "_driver"), { recursive: true });
    writeFileSync(join(dir, "_driver", "run.jsonl"), `${JSON.stringify({ ts: "2026-12-01T08:00:00Z" })}\n`);
    writeFileSync(K.registerRecords, JSON.stringify({ marks: [
      { name: "VELMORA", records: [{ recordId: "/mark/br/0001", territory: "BR", registrationDate: "2020-01-15" }] },
      { name: "TARSEN", records: [{ recordId: "/mark/ca/0002", territory: "CA", registrationDate: "2025-06-01" }] },
    ] }));
    const mine = knockoutUsePeriodBlock(K, ["VELMORA"]);
    assert.match(mine, /^Name "VELMORA":\n- \/mark\/br\/0001 \(br\): registered 2020-01-15; period 5 years .*ends 2025-01-15; .*: ended$/m);
    assert.ok(!mine.includes("TARSEN"), "a name's rating reads its own filings");
    assert.match(knockoutUsePeriodBlock(K), /Name "TARSEN":\n- \/mark\/ca\/0002 \(ca\): .*ends 2028-06-01; .*: inside/);
    assert.equal(knockoutUsePeriodBlock(undefined), "", "no run, no block");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("offline, from a saved clearance: the counts per status by office, and never a mark or a name", async () => {
  const { spawnSync } = await import("node:child_process");
  const { dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const dir = mkdtempSync(join(tmpdir(), "use-period-offline-"));
  try {
    const P = paths(dir);
    mkdirSync(join(dir, "_driver"), { recursive: true });
    writeFileSync(P.run, `${JSON.stringify({ ts: "2026-12-01T08:00:00Z" })}\n`);
    writeFileSync(P.placementModel, JSON.stringify({ placements: [{ mark: "VELMORA", owner: "Quillan Brewing Co", records: ["/mark/em/0001", "/mark/xx/0002"] }] }));
    writeFileSync(P.registerNamedBand, JSON.stringify({ enumerated: [{ record_id: "/mark/em/0001", registration_date: "2024-03-01" }, { record_id: "/mark/xx/0002", registration_date: "2024-03-01" }] }));
    const r = spawnSync(process.execPath, [join(repo, "scripts", "use-period-from-run.mjs"), "--run", dir], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split("\n"), [
      "use-period-from-run: clearance, 2 registration(s), reference date 2026-12-01: inside 1; ended 0; not computed 1",
      "  em: inside 1, ended 0, not computed 0",
      "  not computed, period not listed: 1",
    ]);
    assert.doesNotMatch(r.stdout, /VELMORA|Quillan/);
    assert.equal(spawnSync(process.execPath, [join(repo, "scripts", "use-period-from-run.mjs"), "--run", join(dir, "nowhere")], { encoding: "utf8" }).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the US entry: not computed, and its reason never says use came before registration", () => {
  const us = periodTable().us;
  assert.equal(us.not_computed, "the filing basis decides whether use was shown before registration (a foreign registration or a Madrid extension needs none), and the record may not give it");
  assert.match(us.statute, /1126\(e\)/);
  assert.match(us.statute, /1141h\(a\)\(3\)/);
  assert.equal(usePeriod({ recordId: "/mark/us/0001", registrationDate: "2024-01-01" }, REF).status, "not computed");
});

test("the reference date is the order's own date where the run kept its order, else the run's start", async () => {
  const { ACCEPTED_ORDER_FILE } = await import("../accepted-order.mjs");
  const dir = mkdtempSync(join(tmpdir(), "use-period-order-"));
  try {
    mkdirSync(join(dir, "_driver"));
    writeFileSync(join(dir, "_driver", "run.jsonl"), `${JSON.stringify({ ts: "2026-06-15T08:00:00Z" })}\n`);
    assert.deepEqual(referenceDate(dir), { date: "2026-06-15", which: "the start of the run that served the order" });
    writeFileSync(join(dir, "_driver", ACCEPTED_ORDER_FILE), JSON.stringify({ from: "intake", ts: "2026-06-15T08:00:00Z", order: { id: "q-0001", enqueuedAt: "2026-06-12T17:30:00Z" } }));
    assert.deepEqual(referenceDate(dir), { date: "2026-06-12", which: "the date the order was placed" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a sandbox is handed both sources of the reference date, so a first attempt reads the date the live run reads", async () => {
  const SC = await import("../stage-context.mjs");
  const { ACCEPTED_ORDER_FILE } = await import("../accepted-order.mjs");
  const P = paths(join(tmpdir(), "use-period-sandbox-run"));
  for (const id of ["synthesis-use-period", "refute-use-period"]) {
    const reads = SC.DISPATCH_EXTRAS.find((x) => x.id === id).reads(P).map((r) => r.path);
    assert.ok(reads.includes(join(P.runDir, "_driver", ACCEPTED_ORDER_FILE)), `${id} declares the kept order`);
    assert.ok(reads.includes(P.run), `${id} declares the run's log`);
  }
});
