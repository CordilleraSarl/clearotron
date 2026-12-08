// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE TITLE POSITION RIDES EVERY MERGE OF THE NAMED BAND.
//
// Where each registered mark sits in the order's title is a function of the band and the title, so it is written in the same
// pass as the named band: on the first merge, and again on a merge after a unit's re-run added records. A resumed run that
// merges again writes it again. Own file = own process + own workspace root, pinned before any driver module loads. Every
// mark and owner is invented.
import { mkdtempSync as __mkdtemp, writeFileSync as __write } from "node:fs";
import { envFrom, pinEnv } from "../../shared/env-aliases.mjs";
import { tmpdir as __tmpdir } from "node:os";
import { join as __join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
pinEnv(process.env, "CLEAROTRON_WORK_DIR", envFrom(process.env, "CLEAROTRON_WORK_DIR") || __mkdtemp(__join(__tmpdir(), "clearotron-testroot-")));
const LEDGER = __join(__mkdtemp(__join(__tmpdir(), "clearotron-titlepos-ledger-")), "corsearch-calls.jsonl");
process.env.CLEAROTRON_REGISTER_CALL_LOG = LEDGER;
__write(LEDGER, "");
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

const rec = (id, mark) => ({ record_id: `/mark/eu/${id}`, mark_text: mark, classes: [9], status: "Registered", owner_name: "Dunmere Ltd",
  owner_country: "DE", screen_verdict: "surface:in-scope-live" });
const block = (n, records) => ({ state: "enumerated", qid: `supp:primary-sweep:t:${n}`, query: "primary-sweep / exact-in-class-live", total_hits: records.length, records });

async function run(t, job) {
  const { paths } = await import("../stages.mjs");
  const runDir = mkdtempSync(join(tmpdir(), "titlepos-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  mkdirSync(driverDir(runDir), { recursive: true });
  const P = paths(runDir);
  mkdirSync(dirname(P.registerBand("primary-sweep")), { recursive: true });
  writeFileSync(P.registerUnit("primary-sweep"), "# primary-sweep\n\nThe unit's notes.\n");
  return { P, runDir, ctx: { paths: P, axes: ["primary-sweep"], job, profile: null, run: { slug: "vk", codename: "titlepos" } } };
}
const events = (runDir) => readFileSync(driverDir(runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("the first merge writes each record's position in the title, and a merge after a re-run writes it again", async (t) => {
  const { deriveNamedBand, remergeIfBandsMoved } = await import("../pipeline.mjs");
  const { positionOf } = await import("../title-position.mjs");
  const { P, runDir, ctx } = await run(t, { markName: "Velkoran Mirrowen", classes: [9] });
  writeFileSync(P.registerBand("primary-sweep"), JSON.stringify([block(1, [rec("a1", "VELKORAN"), rec("c3", "Saffrel")])]));
  deriveNamedBand(ctx);
  const read = () => JSON.parse(readFileSync(P.titlePosition, "utf8"));
  assert.equal(positionOf(read(), "/mark/eu/a1", "Velkoran Mirrowen"), "begins");
  assert.equal(positionOf(read(), "/mark/eu/c3", "Velkoran Mirrowen"), "none");
  assert.equal(positionOf(read(), "/mark/eu/b2", "Velkoran Mirrowen"), "none", "guard: not yet found");
  writeFileSync(P.registerBand("primary-sweep"), JSON.stringify([block(1, [rec("a1", "VELKORAN"), rec("c3", "Saffrel")]), block(2, [rec("b2", "Mirrowen")])]));
  assert.equal(remergeIfBandsMoved(ctx, "escalation"), true, "guard: the moved band was merged again");
  assert.equal(positionOf(read(), "/mark/eu/b2", "Velkoran Mirrowen"), "later", "the record the re-run found has no position");
  const derived = events(runDir).filter((e) => e.event === "title-position-derived");
  assert.equal(derived.length, 2, "one derivation per merge");
  assert.deepEqual({ state: derived[1].state, forms: derived[1].forms, records: derived[1].records, whole: derived[1].whole, begins: derived[1].begins, later: derived[1].later, unknown: derived[1].unknown },
    { state: "computed", forms: 1, records: 3, whole: 0, begins: 1, later: 1, unknown: 0 });
  assert.ok(!JSON.stringify(derived).includes("Velkoran") && !JSON.stringify(derived).includes("VELKORAN"), "the run log carries counts, never a mark");
});

test("an order with no title writes a file that says so, and every record reads unknown", async (t) => {
  const { deriveNamedBand } = await import("../pipeline.mjs");
  const { positionOf } = await import("../title-position.mjs");
  const { P, ctx } = await run(t, { classes: [9] });
  writeFileSync(P.registerBand("primary-sweep"), JSON.stringify([block(1, [rec("a1", "VELKORAN")])]));
  deriveNamedBand(ctx);
  assert.ok(existsSync(P.titlePosition));
  const doc = JSON.parse(readFileSync(P.titlePosition, "utf8"));
  assert.equal(doc.state, "unknown");
  assert.equal(positionOf(doc, "/mark/eu/a1", "Velkoran"), "unknown");
});
