// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REVIEW MAY NAME A RECORD PLACEMENT SET ASIDE, AND THE CORRECTION MAY ADD ITS FINDING.
//
// The review is the last step that reads the evidence. On a test run it found that placement had set aside, as one
// owner's set, two registrations whose services in another class carried no goods limit, and it asked for each to be
// kept. Its flag could name only a position on the writer's exclusions list, and placement had set these aside before
// the writer saw them, so its correction tried to add the two findings and its save refused both: the two rights
// reached the client as prose, with no finding, card or rating.
//
// So a flag may now name, in `positions`, a record a standing set-aside covers, by name or under its group's row, and
// the correction its flags reach may add one finding for it. The guards that hold for a writer's exclusion hold here
// too: the finding cites the named record, is not withdrawn, and duplicates no current finding. A record placement
// placed is not one, nor is a record no set-aside covers. Every mark and owner below is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverDir } from "../../shared/driver-dir.mjs";
import { paths } from "../run-record.mjs";
import { buildBandShape, deriveRegisterPositions } from "../band-shape.mjs";
import { setAsideKeysOf, renderPlacementsJson } from "../placement-form.mjs";
import { unionPlacementForm } from "../placement-union.mjs";
import { writePlacementForm } from "../placement-form-io.mjs";
import { goodsWordCounter, goodsWordsMatched } from "../record-goods.mjs";
import { setAsideRecordOf, placementAuditRows } from "../placement-decisions.mjs";
import { acceptRefutation } from "../narrative-refutation-record.mjs";
import { correctionPositions, recordSynthesis, FINDINGS_FILE } from "../synthesis-record.mjs";
import { synthesisFindings } from "./mock-stage-fixtures.mjs";
import { REPAIR_COMPOSERS, CORRECTION_POSITION_ANSWERS, CORRECTION_SET_ASIDE_ANSWERS } from "../repair-composers.mjs";

// ── a run whose placement placed one record, set one aside by name, and set the rest aside under the group's row ──
const rec = (id, mark, owner) => ({ record_id: `/mark/eu/${id}`, mark_text: mark, owner_name: owner, classes: ["9"], status: "registered", jurisdictions: ["EU"] });
const BAND = [rec("a1", "QZORVAK", "Alpha Ltd"), rec("a2", "Plimbo", "Alpha Ltd"), rec("r1", "Drellux", "Delta AG"), rec("r2", "Vorrin", "Eta Kft")];
const GOODS = { a1: "joysticks", a2: "joysticks", r1: "printers", r2: "printers" };
const ROWS = [
  { select: "/mark/eu/a1", tier: "headline-candidate", reason: "identical, live, for the client's own goods" },
  { set_aside: "/mark/eu/a2", ground: "a different product, sold only to farmers" },
  { set_aside_group: "rest", count: 2, ground: "similar to none of the mark's forms" },
];

function seedRun(t, rows = ROWS) {
  const runDir = mkdtempSync(join(tmpdir(), "set-aside-named-"));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  mkdirSync(driverDir(runDir), { recursive: true });
  const positions = deriveRegisterPositions(BAND);
  const goodsText = (r) => GOODS[r.record_id.split("/").pop()];
  const goods = { of: (r) => [{ classes: ["9"], text: goodsText(r) }], hits: goodsWordCounter(["joysticks"]), matched: goodsWordsMatched(["joysticks"]) };
  const { shape } = buildBandShape({ enumerated: BAND }, { targets: ["Qzorvak"], inScopeClasses: ["9"], positions, goods, keysOf: setAsideKeysOf(positions.positions) });
  const read = ["a", "b", "c", "d", "rest", "no_goods"].flatMap((g) => shape.groups[g].list.map((l) => l.key));
  const input = { floors: shape.floors.in_class_identical_or_near, positions: positions.positions, groups: shape.groups, served: { lines: new Set(read), records: new Set() } };
  const u = unionPlacementForm(null, { rows }, input);
  const P = paths(runDir);
  writeFileSync(P.registerNamedBand, JSON.stringify({ enumerated: BAND, crowds: [] }));
  writeFileSync(P.bandShape, JSON.stringify(shape));
  writeFileSync(P.registerPositions, JSON.stringify(positions));
  writePlacementForm(runDir, u.form);
  writeFileSync(driverDir(runDir, "reading-log.jsonl"), JSON.stringify({ ts: "2026-12-04T00:00:00Z", tool: "band_shape", args: { format: "md" },
    ok: true, part: 1, parts: 1, served_lines: read, session: "clearance-x-y-placement-inquiry" }) + "\n");
  writeFileSync(P.placementModel, JSON.stringify(renderPlacementsJson(u.form.rows)));
  return runDir;
}

test("a record placement set aside answers with its mark, owner and ground; a placed record, an unknown one and an unread run answer null", (t) => {
  const dir = seedRun(t);
  const of = setAsideRecordOf(dir);
  assert.deepEqual(of("/mark/eu/a2"), { uri: "/mark/eu/a2", mark: "Plimbo", owner: "Alpha Ltd", ground: "a different product, sold only to farmers", by: "name" });
  assert.equal(of("/MARK/EU/A2")?.uri, "/mark/eu/a2", "the record id is read as every other reader reads it");
  assert.equal(of("/mark/eu/r1")?.by, "group", "a record under the group's row is set aside too");
  assert.equal(of("/mark/eu/r1")?.ground, "similar to none of the mark's forms");
  assert.equal(of("/mark/eu/a1"), null, "a placed record is not set aside");
  assert.equal(of("/mark/eu/zz"), null, "a record no set-aside covers");
  const bare = mkdtempSync(join(tmpdir(), "set-aside-unread-"));
  t.after(() => rmSync(bare, { recursive: true, force: true }));
  assert.equal(setAsideRecordOf(bare)("/mark/eu/a2"), null, "a run whose set-asides cannot be read names none");
});

test("the review may name a record placement set aside in a flag's positions, and nothing outside the lists", (t) => {
  const dir = seedRun(t);
  const flag = (positions) => ({ verdict: "CONDITIONAL", flags: [{ kind: "coverage-disposition", on: null,
    text: "placements.json sets the owner's set aside on a goods limit in one class; its services in another carry no limit.", positions }] });
  const rules = { receiptPresent: false, positionsListed: new Map(), withdrawnListed: new Map(), setAsideListed: setAsideRecordOf(dir) };
  for (const ids of [["/mark/eu/a2"], ["/mark/eu/r1"], ["/mark/eu/a2", "/mark/eu/r2"]]) {
    const r = acceptRefutation(flag(ids), rules);
    assert.equal(r.ok, true, `${ids.join(", ")}: ${r.reason}`);
    assert.match(r.content, new RegExp(`\\[positions: ${ids.join(", ").replace(/\//g, "\\/")}\\]`), "the review renders the named records as its positions");
  }
  const placed = acceptRefutation(flag(["/mark/eu/a1"]), rules);
  assert.equal(placed.ok, false, "a placed record was taken as a position");
  assert.equal(placed.reason, "refutation_flag_position_unlisted:0:/mark/eu/a1 — name a position by a record id the writer's exclusions list gives for it, or by the id of a record placement set aside, or by the id a web-only position is listed under");
  assert.equal(acceptRefutation(flag(["/mark/eu/a2"]), { ...rules, setAsideListed: null }).ok, false, "without the driver's read, a set-aside record was taken");
  assert.equal(acceptRefutation(flag([""]), rules).reason,
    "refutation_flag_positions_invalid:0 — Supply `positions` as an array. Use the record ID for a writer’s exclusion or a record set aside at placement, or use the position ID shown for a web-only right. You may omit `positions`.");
});

test("a named set-aside record is a position of its own for the correction's save; an unnamed or placed one is not", (t) => {
  const dir = seedRun(t);
  const of = setAsideRecordOf(dir);
  const ids = (ps) => ps.map((m) => [...m]);
  assert.deepEqual(ids(correctionPositions(null, null, ["/mark/eu/a2"], of)), [["/mark/eu/a2"]], "with no writer's list, the set-aside record is still a position");
  assert.deepEqual(ids(correctionPositions([], [], ["/mark/eu/a2", "/mark/eu/r1"], of)), [["/mark/eu/a2"], ["/mark/eu/r1"]], "each named record is its own position");
  assert.deepEqual(ids(correctionPositions([], [], ["/mark/eu/a1"], of)), [], "a placed record is not a position");
  assert.deepEqual(ids(correctionPositions([], [], ["/mark/eu/a2"], null)), [], "without the driver's read, nothing is added");
  assert.deepEqual(ids(correctionPositions([], [], [], of)), [], "a dispatch that names nothing adds nothing");
  // A record on the writer's list is answered as the writer's exclusion, by its row, never twice.
  const owed = [{ uri: "/mark/eu/a2", mark: "Plimbo", owner: "Alpha Ltd", tier: "sheet-2" }];
  assert.deepEqual(ids(correctionPositions(owed, ["/mark/eu/a2"], ["/mark/eu/a2"], of)), [["/mark/eu/a2"]]);
});

test("the correction's save adds the finding for a named set-aside record, once, and refuses it on every other dispatch", (t) => {
  const dir = seedRun(t);
  const base = JSON.parse(synthesisFindings(null));
  const finding = (ordinal, uri, mark, owner) => {
    const f = structuredClone(base.findings[0]);
    f.ordinal = ordinal; f.mark = mark; f.owner.name = owner; f.owner.registrations[0].uri = uri;
    if (f.meters?.mark_similarity) f.meters.mark_similarity.source = uri;
    return f;
  };
  const NARRATIVE = { spine: "Dominant-element analysis. The shared element carries both marks, and a register would weigh it first.",
    verdict: "The identical registration in the searched class drives the read.", coverage: { read: "The instructed registers were enumerated on the named band." } };
  assert.equal(recordSynthesis(dir, { narrative: NARRATIVE, findings: { ...base, findings: [finding(1, "/mark/eu/a1", "QZORVAK", "Alpha Ltd")] } }).refused, null);
  const call = { findings: { corrections: { applied: true, note: "Plimbo: recorded as a finding" } }, findings_patch: [finding(2, "/mark/eu/a2", "Plimbo", "Alpha Ltd")] };
  const before = readFileSync(join(dir, FINDINGS_FILE), "utf8");
  assert.match(String(recordSynthesis(dir, call).refused), /^synthesis_patch_ordinal_unknown:2 — /, "a save that is no correction's added the finding");
  assert.match(String(recordSynthesis(dir, call, { correction: ["/mark/eu/r1"] }).refused), /^synthesis_patch_ordinal_unknown:2 — /,
    "a correction naming another record added this one");
  assert.equal(readFileSync(join(dir, FINDINGS_FILE), "utf8"), before, "a refused addition changed the record");
  const added = recordSynthesis(dir, call, { correction: ["/mark/eu/a2"] });
  assert.equal(added.refused, null, `the correction naming the record refused its finding: ${added.refused}`);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, FINDINGS_FILE), "utf8")).findings.map((f) => [f.ordinal, f.owner.registrations[0].uri]),
    [[1, "/mark/eu/a1"], [2, "/mark/eu/a2"]]);
  const again = { ...call, findings_patch: [finding(3, "/mark/eu/a2", "Plimbo", "Alpha Ltd")] };
  assert.match(String(recordSynthesis(dir, again, { correction: ["/mark/eu/a2"] }).refused), /^synthesis_patch_ordinal_unknown:3 — /,
    "a second finding for a record a finding already delivers was added");
  const withdrawn = { ...call, findings_patch: [{ ...finding(3, "/mark/eu/r1", "Drellux", "Delta AG"), disposition: "withdrawn" }] };
  assert.match(String(recordSynthesis(dir, withdrawn, { correction: ["/mark/eu/r1"] }).refused), /^synthesis_patch_ordinal_unknown:3 — /,
    "a withdrawn finding was added for a set-aside record");
});

test("the correction is told how a set-aside record is answered, and a writer's exclusion is still answered by its row", () => {
  const composer = REPAIR_COMPOSERS.find((c) => c.trigger === "corrective");
  const sample = (name) => composer.compose(composer.samples.find((s) => s.name === name).args);
  const setAside = sample("no declared scope, a flag on a record placement set aside");
  assert.ok(setAside.includes("VELSTRO — Delta AG (/mark/eu/d2), set aside at placement."), "the record is not labelled as set aside");
  assert.ok(setAside.includes(CORRECTION_SET_ASIDE_ANSWERS), "the pass is not told how a set-aside record is answered");
  assert.ok(!setAside.includes(CORRECTION_POSITION_ANSWERS), "a pass naming only a set-aside record was told to decline it again for its row");
  const excluded = sample("no declared scope, a flag on an excluded position");
  assert.ok(excluded.includes(CORRECTION_POSITION_ANSWERS) && !excluded.includes(CORRECTION_SET_ASIDE_ANSWERS), "a writer's exclusion is answered as before");
  const both = composer.compose({ ...composer.samples.find((s) => s.name === "no declared scope, a flag on an excluded position").args,
    scope: { scoped: false, ordinals: [], positions: ["/mark/eu/d1", "/mark/eu/d2"], setAsidePositions: 1,
      positionLabels: ["QZORVEX — Delta AG (/mark/eu/d1), row 2", "VELSTRO — Delta AG (/mark/eu/d2), set aside at placement"] } });
  assert.ok(both.includes(`${CORRECTION_POSITION_ANSWERS} ${CORRECTION_SET_ASIDE_ANSWERS}`), "a pass naming both is not told both answers, in order");
});

// ── THE DELIVERED AUDIT TRAIL, ONCE THE RECORD IS RESTORED ───────────────────────────────────────────
// A record set aside by name that a live finding now delivers is a reversed decision: its row is left out of the
// delivered Audit Trail, so counsel does not read it as set aside beside its card (ruled 2026-12-04). Placement's form
// keeps the decision; a group's row, and a record still set aside, keep theirs.
test("the Audit Trail leaves out a by-name set-aside a live finding delivers, and keeps every other row", (t) => {
  const dir = seedRun(t);
  const P = paths(dir);
  const queries = () => placementAuditRows(P).map((r) => r.query);
  const before = queries();
  assert.deepEqual(before, ["Plimbo — Alpha Ltd (/mark/eu/a2)", "group (rest)"], "guard: the set-aside rows are not as seeded");
  assert.equal(placementAuditRows(P)[0].rationale, "a different product, sold only to farmers", "a record still set aside does not state the ground that stands");
  const base = JSON.parse(synthesisFindings(null));
  const finding = (uri, extra = {}) => { const f = structuredClone(base.findings[0]); f.ordinal = 1; f.owner.registrations[0].uri = uri; return { ...f, ...extra }; };
  writeFileSync(P.findings, JSON.stringify({ ...base, findings: [finding("/mark/eu/a2", { disposition: "withdrawn" })] }));
  assert.deepEqual(queries(), before, "a withdrawn finding reversed the decision");
  writeFileSync(P.findings, JSON.stringify({ ...base, findings: [finding("/MARK/EU/A2")] }));
  assert.deepEqual(queries(), ["group (rest)"], "the restored record's row was kept, or the group's row was dropped");
  assert.equal(setAsideRecordOf(dir)("/mark/eu/a2")?.ground, "a different product, sold only to farmers", "placement's decision itself changed");
  writeFileSync(P.findings, JSON.stringify({ ...base, findings: [finding("/mark/eu/r1")] }));
  assert.deepEqual(queries(), before, "a finding under the group's row removed a row");
});
