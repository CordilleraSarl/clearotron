// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FILING EQUAL TO A SEARCHED FORM IS IDENTICAL, WHEREVER THAT FORM SITS IN THE LIST.
//
// The band run compares the register with the first 64 targets, the mark and its variant list in order, because each
// carries an edit-1 neighbourhood. A variant list can run longer, with its forms in other scripts at the end, and a live
// filing equal to one of those forms read as unclassifiable, not identical, so it was never a floor. Every searched form
// past the cut is now compared for equality, and only for equality: no edit, skeleton, token or family test reaches it,
// and the bounded targets keep their order and their priority. Such a filing is then treated exactly as a filing equal to
// a form inside the cut, in its list, its floor and its grouping. Every mark, owner and form below is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { buildBandShape, classifyRecord, prepareExactTargets, prepareTargets } from "../band-shape.mjs";
import { GROUP_ENTRY_SETTINGS, lineDisposition } from "../group-entries.mjs";
import { deriveBandShape } from "../register-band-run.mjs";
import { paths } from "../stages.mjs";

const DIRS = [];
after(() => { for (const d of DIRS) rmSync(d, { recursive: true, force: true }); });

const MARK = "ZELVORIN";
// 61 distinct Latin variants; with the mark three times over, the first 64 entries hold 62 distinct targets.
const LATIN = Array.from({ length: 61 }, (_, i) => `ZELVOR${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}N`);
// Invented forms in six other scripts, and one Latin form, all past the cut.
const OTHER = { han: "甲乙丙", hangul: "젤보린", cyrillic: "ЗЕЛВОРИН", arabic: "زلفورين", greek: "ΖΕΛΒΟΡΙΝ", thai: "เซลโวริน" };
const LATIN_PAST = "ZELVORINQX";
const LIST = [MARK, MARK, MARK, ...LATIN, ...Object.values(OTHER), LATIN_PAST];
const cut = (list) => ({ targets: list.slice(0, 64), exactTargets: list.slice(64) });

const rec = (id, mark, { live = true, cls = "9", goods = "software for invoicing" } = {}) => ({
  record_id: `/mark/xx/${id}`, mark_text: mark, classes: [cls], status: live ? "Registered" : "Expired", owner_name: `Invented Owner ${id}`, goods });
const WORDS = ["invoicing"];
const goods = { of: (r) => r.goods ?? null, hits: (g) => WORDS.filter((w) => g.includes(w)).length, matched: (g) => WORDS.filter((w) => g.includes(w)) };
const shapeOf = (records, list = LIST) => buildBandShape({ enumerated: records, crowds: [] }, { ...cut(list), inScopeClasses: ["9"], goods }).shape;
const lineOf = (shape, id) => {
  for (const g of ["a", "b", "c", "d", "rest"]) { const l = shape.groups[g].list.find((x) => x.record_ids?.includes?.(`/mark/xx/${id}`) || JSON.stringify(x).includes(`/mark/xx/${id}`)); if (l) return { list: g, line: l }; }
  const n = shape.groups.no_goods.list.find((x) => JSON.stringify(x).includes(`/mark/xx/${id}`));
  return n ? { list: "no_goods", line: n } : null;
};
const floorIds = (shape) => JSON.stringify(shape.floors.in_class_identical_or_near);

test("the fixture is what the cut sees: every other-script form, and one Latin form, sit past the first 64 entries", () => {
  const { targets, exactTargets } = cut(LIST);
  assert.equal(targets.length, 64);
  for (const f of [...Object.values(OTHER), LATIN_PAST]) { assert.ok(!targets.includes(f)); assert.ok(exactTargets.includes(f)); }
  assert.equal(prepareTargets(targets).length, 62, "the repeats inside the cut are one target");
});

test("equality past the cut, in each script, is identical; before this change it was not", () => {
  const prepared = prepareTargets(cut(LIST).targets), exact = prepareExactTargets(cut(LIST).exactTargets, prepared);
  for (const [script, form] of Object.entries(OTHER)) {
    assert.equal(classifyRecord(form, prepared).tier, "unclassifiable", `${script}: the cut already hid it (the control)`);
    const r = classifyRecord(form, prepared, exact);
    assert.deepEqual([r.tier, r.basis, r.target], ["identical", "script-exact", form], script);
  }
  const l = classifyRecord(LATIN_PAST.toLowerCase(), prepared, exact);
  assert.deepEqual([l.tier, l.basis, l.target], ["identical", "normalized-equal", LATIN_PAST], "the Latin form past the cut, folded the usual way");
});

test("equality only: a near miss of a form past the cut gains nothing", () => {
  const prepared = prepareTargets(cut(LIST).targets), exact = prepareExactTargets(cut(LIST).exactTargets, prepared);
  const without = (m) => classifyRecord(m, prepared), withExact = (m) => classifyRecord(m, prepared, exact);
  for (const m of [`${OTHER.han}丁`, OTHER.han.slice(0, 2), `${OTHER.cyrillic}А`, "ZELVORINQY", `${LATIN_PAST} DEVICE`]) {
    assert.deepEqual(withExact(m), without(m), `${m.length} characters: a near miss changed class`);
  }
});

test("the bounded targets keep their order and priority", () => {
  const prepared = prepareTargets(cut(LIST).targets), exact = prepareExactTargets(cut(LIST).exactTargets, prepared);
  // Inside the cut, every class is as it was, and the target named is the same.
  for (const m of [MARK, LATIN[5], "ZELVORABNX", `${MARK} LABS`]) assert.deepEqual(classifyRecord(m, prepared, exact), classifyRecord(m, prepared), m);
  // A form inside the cut that is listed again past it keeps its place inside: it is not a second target.
  const dup = prepareExactTargets([MARK, LATIN[0], OTHER.han, OTHER.han], prepared);
  assert.deepEqual(dup.map((t) => t.text), [OTHER.han], "repeats, and forms already inside the cut, are left out");
});

test("a reordered list gives the same classes: a form's place decides nothing about equality", () => {
  const reordered = [...Object.values(OTHER), MARK, MARK, MARK, ...LATIN, LATIN_PAST];
  const records = Object.values(OTHER).map((f, i) => rec(`R${i}`, f));
  const a = shapeOf(records), b = shapeOf(records, reordered);
  assert.deepEqual(a.totals.by_tier, b.totals.by_tier);
  assert.equal(a.totals.by_tier.identical, Object.keys(OTHER).length);
});

test("in the shape: a live filing in the ordered classes becomes a floor, an inactive one does not, an out-of-class one does not", () => {
  const records = [rec("LIVE", OTHER.hangul), rec("DEAD", OTHER.arabic, { live: false }), rec("OUT", OTHER.greek, { cls: "30" })];
  const s = shapeOf(records);
  assert.ok(floorIds(s).includes("/mark/xx/LIVE"));
  assert.ok(!floorIds(s).includes("/mark/xx/DEAD"), "an inactive filing is never a floor");
  assert.ok(!floorIds(s).includes("/mark/xx/OUT"), "a filing outside the ordered classes is never a floor");
  assert.ok(Array.isArray(s.exact_targets) && s.exact_targets.includes(OTHER.thai), "the shape names the forms it compared for equality");
});

test("the same treatment as a filing equal to a form inside the cut: list, floor and goods", () => {
  // Pairs: one equal to a form past the cut, one equal to a Latin form inside it, with and without the client's goods.
  const records = [rec("PAST-G", OTHER.han), rec("IN-G", LATIN[3]), rec("PAST-N", OTHER.cyrillic, { goods: "furniture" }), rec("IN-N", LATIN[4], { goods: "furniture" })];
  const s = shapeOf(records);
  const past = lineOf(s, "PAST-G"), inside = lineOf(s, "IN-G"), pastN = lineOf(s, "PAST-N"), insideN = lineOf(s, "IN-N");
  assert.equal(past.list, "a"); assert.equal(inside.list, "a");
  assert.equal(pastN.list, "b", "goods the client's words do not reach: list (b), as for any identical filing"); assert.equal(insideN.list, "b");
  for (const [x, y] of [[past, inside], [pastN, insideN]]) {
    assert.equal(x.line.best_tier, y.line.best_tier);
    assert.equal(x.line.floors, y.line.floors);
  }
  assert.ok(pastN.line.floor_goods || insideN.line.floor_goods ? Boolean(pastN.line.floor_goods) === Boolean(insideN.line.floor_goods) : true,
    "a (b) floor shows the goods the test read in both cases, or in neither");
});

test("grouped and ungrouped orders: the disposition is the one an identical filing inside the cut gets", () => {
  const records = [rec("PAST-G", OTHER.han), rec("IN-G", LATIN[3]), rec("PAST-N", OTHER.cyrillic, { goods: "furniture" }), rec("IN-N", LATIN[4], { goods: "furniture" })];
  const s = shapeOf(records);
  const d = (id) => { const x = lineOf(s, id); return lineDisposition(x.line, x.list, GROUP_ENTRY_SETTINGS); };
  assert.equal(d("PAST-G"), "line"); assert.equal(d("IN-G"), "line");
  assert.equal(d("PAST-N"), d("IN-N"), "a (b) line is answered the same way whichever list position its form held");
  // Without the forms past the cut, the same filing was kept in the other-script set, compared on its own.
  const before = buildBandShape({ enumerated: records, crowds: [] }, { targets: cut(LIST).targets, inScopeClasses: ["9"], goods }).shape;
  const b = lineOf(before, "PAST-N");
  assert.equal(b.line.best_tier, "unclassifiable");
  assert.equal(lineDisposition(b.line, b.list, GROUP_ENTRY_SETTINGS), "other-script");
});

test("an order with no form past the cut gets the same shape as before, byte for byte", () => {
  const short = [MARK, ...LATIN.slice(0, 20), OTHER.han];
  const records = [rec("A", OTHER.han), rec("B", LATIN[2]), rec("C", "UNRELATED")];
  const opts = { targets: short, inScopeClasses: ["9"], goods };
  const before = buildBandShape({ enumerated: records, crowds: [] }, opts);
  const now = buildBandShape({ enumerated: records, crowds: [] }, { ...opts, exactTargets: [] });
  assert.equal(JSON.stringify(now.shape), JSON.stringify(before.shape));
  assert.equal(now.md, before.md);
  assert.equal("exact_targets" in now.shape, false);
});

test("the band run hands the forms past the cut to the shape, and its targets stay the first 64 entries", () => {
  const runDir = mkdtempSync(join(tmpdir(), "exact-past-cut-")); DIRS.push(runDir);
  const P = paths(runDir);
  mkdirSync(dirname(P.variantManifestModel), { recursive: true });
  const variants = [...LATIN.map((v) => ({ value: v, category: "phonetic", rationale: "invented" })),
    ...Object.values(OTHER).map((v, i) => ({ value: v, category: "transliteration", rationale: "invented", romanization: `zel vo rin ${i}` }))];
  writeFileSync(P.variantManifestModel, JSON.stringify({ schema_version: 1, mark: MARK, dominant_element: MARK,
    elements: [{ value: MARK, kind: "distinctive" }], variants, incumbent_classes: [] }));
  const band = { enumerated: Object.values(OTHER).map((f, i) => rec(`D${i}`, f)), crowds: [] };
  deriveBandShape({ paths: P, job: { markName: MARK, classes: [9] }, axes: [], profile: null, registerPlan: null }, band);
  assert.ok(existsSync(P.bandShape));
  const s = JSON.parse(readFileSync(P.bandShape, "utf8"));
  assert.equal(s.targets.length, prepareTargets([MARK, MARK, MARK, MARK, ...LATIN].slice(0, 64)).length, "the bounded targets are unchanged");
  assert.equal(s.totals.by_tier.identical, Object.keys(OTHER).length, "every filing equal to a form past the cut is identical");
});
