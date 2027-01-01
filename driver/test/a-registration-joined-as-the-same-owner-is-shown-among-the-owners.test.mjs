// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REGISTRATION THE REGISTER SHOWS HELD BY THE SAME OWNER IS SHOWN AS THAT OWNER'S. When a concern is joined into another
// because the register shows both held by one owner, its records come in on that ground, and a decision that weighs one of
// them rests on it. The reader sees a finding's registrations; `weighed_sources` is never shown. So a weighed registration
// joined as the same owner is listed among `owner.registrations`, and the writer's save refuses a finding that names it
// only in `weighed_sources`, or nowhere, by its record number: the writer lists it and saves again. Nothing is added for
// the writer and nothing is dropped. A record joined on another ground belongs in `weighed_sources` as before, and one the
// decision does not weigh is not asked for. Each finding is asked once in the run, naming every such filing it leaves off:
// a repeat is accepted as sent, so a writer that cannot place one still delivers, and the delivery check, which reads the
// same rule, flags it as before; another finding gets its own refusal. A rebuild of a record the run holds is the
// driver's, and is not asked. Every owner, mark, number and address here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";

process.env.MOCK_FINDINGS_N = "3";
const M = await import("./mock-stage-fixtures.mjs");
const SR = await import("../synthesis-record.mjs");
const { sameOwnerJoinedWeighed, sameOwnerJoinedTest } = await import("../weighed-sources.mjs");
const { joinedSourcesUnnamed } = await import("../concern-record.mjs");

const DOC = JSON.parse(M.synthesisFindings(null, ""));
const URIS = ["/mark/us/90000001", "/mark/us/90000002", "/mark/us/90000003"];
const KEYS = ["owner:a", "owner:b", "owner:c"];
const SAME_OWNER = "/mark/us/90000041";      // joined as the same owner, weighed
const SAME_OWNER_UNWEIGHED = "/mark/us/90000042";
const SAME_BUSINESS = "/mark/us/90000043";   // joined on another ground, weighed

const decided = (forIds) => ({ outcome: "finding", band: "High", changesAdvice: { value: true, why: "near goods" }, reasons: "decided on what it holds", for: forIds, against: [] });
const CONCERNS = [
  { concernKey: "owner:a", owner: { name: "Mystery Owner LLC", aliases: [], identified: "register" },
    evidence: { pages: [], records: [
      { id: "r1", uri: URIS[0], trademark: "PROJECT NOVAPULSE", status: "registered" },
      { id: "r2", uri: SAME_OWNER, trademark: "NOVAPULSE", status: "registered", joinedFrom: "owner:mystery-owner", joinedId: "r1", joinedAs: ["same-owner-on-register"] },
      { id: "r3", uri: SAME_OWNER_UNWEIGHED, trademark: "NOVAPULSE GO", status: "registered", joinedFrom: "owner:mystery-owner", joinedId: "r2", joinedAs: ["same-owner-on-register"] },
      { id: "r4", uri: SAME_BUSINESS, trademark: "NOVA PULSE", status: "registered", joinedFrom: "owner:a-shop", joinedId: "r1", joinedAs: ["same-business"] },
    ], groups: [] },
    contrary: [], flags: [], coverage: [], decision: decided(["r1", "r2", "r4"]) },
  { concernKey: "owner:mystery-owner", owner: { name: "Mystery Owner LLC", aliases: [], identified: "register" }, evidence: { pages: [], records: [], groups: [] },
    contrary: [], flags: [], coverage: [], decision: { outcome: "joined", into: "owner:a", shows: [{ key: "owner:mystery-owner", ground: "same-owner-on-register" }] } },
  { concernKey: "owner:a-shop", owner: { name: "Nova Pulse Shop", aliases: [], identified: "web" }, evidence: { pages: [], records: [], groups: [] },
    contrary: [], flags: [], coverage: [], decision: { outcome: "joined", into: "owner:a", shows: [{ key: "owner:a-shop", ground: "same-business" }] } },
  { concernKey: "owner:b", owner: { name: "Second Owner Ltd", aliases: [], identified: "register" },
    evidence: { pages: [], records: [{ id: "r1", uri: URIS[1], trademark: "PROJECT NOVAPULSE 2", status: "registered" }], groups: [] }, contrary: [], flags: [], coverage: [], decision: decided(["r1"]) },
  { concernKey: "owner:c", owner: { name: "Third Owner GmbH", aliases: [], identified: "register" },
    evidence: { pages: [], records: [{ id: "r1", uri: URIS[2], trademark: "PROJECT NOVAPULSE 3", status: "registered" }], groups: [] }, contrary: [], flags: [], coverage: [], decision: decided(["r1"]) },
];
const RECORD = { concerns: CONCERNS, run: { nameAssessment: "a", coverageJudgement: { sufficient: true, reason: "r", gaps: [] }, overallPosition: {} } };
const SECTIONS = {
  spine: "Dominant-element analysis across the three near marks of one owner family, each read against the client's goods in class 9. "
    + "The marks share the element that carries the client's mark, and the goods overlap in the searched class, so the read turns on that overlap.",
  verdict: "The identical registration in the searched class drives the read, and the position is adverse on the current filing.",
  coverage: { read: "The register search ran across the instructed classes and territory." },
};
const reg = (uri) => ({ uri, classes: ["9"], status: "Registered", filed: "2020-01-01", expiry: "2030-01-01", jurisdiction: "US" });
const keyed = (i, extra = {}) => ({ ...DOC.findings[i], concern_key: KEYS[i], ...extra });
const withRegs = (uris, extra = {}) => keyed(0, { owner: { ...DOC.findings[0].owner, registrations: uris.map(reg) }, ...extra });
function run(t, { record = RECORD, positions = URIS } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "same-owner-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(driverDir(dir), { recursive: true });
  const rows = positions.map((uri, i) => ({ uri, mark: DOC.findings[Math.min(i, 2)].mark, owner: "an invented owner", tier: "headline-conflict" }));
  writeFileSync(driverDir(dir, "declination-spec.json"), JSON.stringify({ schema_version: 1, rows }));
  if (record) writeFileSync(join(dir, "concern-record.json"), JSON.stringify(record));
  return dir;
}
const save = (dir, list) => SR.recordSynthesis(dir, { save_findings: list });
const whole = (dir, findings) => SR.recordSynthesis(dir, { findings: { ...DOC, findings }, narrative: SECTIONS });
const UNLISTED = /finding_same_owner_registration_unlisted/;

test("the rule reads the join's own ground, and only what the decision weighs", () => {
  assert.deepEqual(sameOwnerJoinedWeighed(RECORD, CONCERNS[0]), [{ id: "r2", uri: SAME_OWNER }],
    "the same-owner registration the decision weighs, and neither the unweighed one nor the one joined as the same business");
  assert.deepEqual(sameOwnerJoinedTest(RECORD)("owner:a"), [{ id: "r2", uri: SAME_OWNER }]);
  assert.deepEqual(sameOwnerJoinedTest(RECORD)("owner:b"), [], "a concern with no join asks for nothing");
  assert.deepEqual(sameOwnerJoinedTest(RECORD)(null), []);
  // Two copies of one registration, joined from two concerns, are asked for once.
  const twice = { ...CONCERNS[0], evidence: { ...CONCERNS[0].evidence, records: [...CONCERNS[0].evidence.records,
    { id: "r5", uri: SAME_OWNER.toUpperCase(), trademark: "NOVAPULSE", status: "registered", joinedFrom: "owner:mystery-owner", joinedId: "r9", joinedAs: ["same-owner-on-register"] }] },
    decision: { ...CONCERNS[0].decision, for: [...CONCERNS[0].decision.for, "r5"] } };
  assert.deepEqual(sameOwnerJoinedWeighed(RECORD, twice).map((x) => x.id), ["r2"]);
  assert.deepEqual(sameOwnerJoinedWeighed(RECORD, { ...CONCERNS[0], decision: { ...CONCERNS[0].decision, outcome: "set-aside" } }), [], "a set-aside asks for nothing");
});

test("placed among the registrations it is saved, and the delivery check finds nothing unnamed", (t) => {
  const dir = run(t);
  const f = withRegs([URIS[0], SAME_OWNER], { weighed_sources: [SAME_BUSINESS] });
  const r = save(dir, [f]);
  assert.equal(r.refused, null, r.refused);
  assert.equal(r.saved.length, 1);
  assert.deepEqual(joinedSourcesUnnamed(CONCERNS[0], f, RECORD), [], "the save accepted what the delivery check then flags");
});

test("named only in weighed_sources, or nowhere, it is refused by its record number; listed, the same finding saves", (t) => {
  for (const [why, f] of [
    ["named only in weighed_sources", withRegs([URIS[0]], { weighed_sources: [SAME_OWNER, SAME_BUSINESS] })],
    ["named nowhere", withRegs([URIS[0]], { weighed_sources: [SAME_BUSINESS] })],
  ]) {
    const dir = run(t);
    const r = save(dir, [keyed(1), f]);
    assert.equal(r.saved.length, 1, `${why}: its neighbour was not saved beside it`);
    assert.equal(r.save_refused.length, 1, why);
    assert.match(r.save_refused[0].reason, UNLISTED, why);
    assert.match(r.save_refused[0].reason, /\/mark\/us\/90000041/, `${why}: the refusal does not name the registration`);
    assert.doesNotMatch(r.save_refused[0].reason, /90000043|90000042/, `${why}: a record not asked for was named`);
    assert.match(r.save_refused[0].reason, /list it in owner\.registrations\)$/, `${why}: the refusal does not end on where it goes`);
    assert.deepEqual(joinedSourcesUnnamed(CONCERNS[0], f, RECORD), ["r2"], `${why}: the delivery check reads it otherwise`);
    // The writer lists it and saves again.
    const fixed = save(dir, [withRegs([URIS[0], SAME_OWNER], { weighed_sources: [SAME_BUSINESS] })]);
    assert.equal(fixed.save_refused.length, 0, why);
    assert.equal(fixed.saved.length, 1, why);
  }
});

test("listed in both places it is saved, by its record number in any case, and a record joined on another ground stays where it was", (t) => {
  const dir = run(t);
  const both = save(dir, [withRegs([URIS[0], SAME_OWNER], { weighed_sources: [SAME_OWNER, SAME_BUSINESS] })]);
  assert.equal(both.save_refused.length, 0, JSON.stringify(both.save_refused));
  const cased = save(dir, [withRegs([URIS[0], SAME_OWNER.toUpperCase()])]);
  assert.equal(cased.save_refused.length, 0, JSON.stringify(cased.save_refused));
  // The same-business record is weighed and listed in weighed_sources; it is never asked for among the registrations.
  const other = save(dir, [withRegs([URIS[0], SAME_OWNER], { weighed_sources: [SAME_BUSINESS] })]);
  assert.equal(other.save_refused.length, 0, JSON.stringify(other.save_refused));
  assert.equal(SR.refusalsFor(dir).length, 0, "a correct placement was refused");
});

test("the whole record and a correction's patch are held to the same rule; without a concern record nothing is asked", (t) => {
  const bad = whole(run(t), [withRegs([URIS[0]], { weighed_sources: [SAME_OWNER] }), keyed(1), keyed(2)]);
  assert.match(String(bad.refused ?? ""), UNLISTED);
  const dir = run(t);
  const good = whole(dir, [withRegs([URIS[0], SAME_OWNER]), keyed(1), keyed(2)]);
  assert.equal(good.refused, null, good.refused);
  const patch = SR.recordSynthesis(dir, { findings: { findings_patch: [withRegs([URIS[0]], { weighed_sources: [SAME_OWNER] })] } });
  assert.match(String(patch.refused ?? ""), UNLISTED, "a patch dropped the registration from the owner's list");
  // With no decisions to read, the registration is no position of the run either: nothing can ask for it.
  const bare = run(t, { record: null, positions: URIS });
  assert.equal(whole(bare, [withRegs([URIS[0]], { weighed_sources: [SAME_OWNER] }), keyed(1), keyed(2)]).refused, null, "a republish without the decisions asked for it");
});

test("asked once in the run: a repeat is accepted as sent, the delivery check still flags it, and the report is not stranded", (t) => {
  const dir = run(t);
  const f = withRegs([URIS[0]], { weighed_sources: [SAME_OWNER, SAME_BUSINESS] });
  const first = save(dir, [f]);
  assert.match(first.save_refused?.[0]?.reason ?? "", UNLISTED);
  assert.equal(SR.refusalsFor(dir).filter((r) => UNLISTED.test(r.reason)).length, 1, "the refusal is not in the run's record");
  const repeat = save(dir, [f]);
  assert.equal(repeat.save_refused.length, 0, "a repeat was refused again");
  assert.equal(repeat.saved.length, 1);
  const delivered = whole(dir, [f, keyed(1), keyed(2)]);
  assert.equal(delivered.refused, null, delivered.refused);
  const written = JSON.parse(readFileSync(join(dir, "findings.json"), "utf8")).findings.find((x) => x.concern_key === "owner:a");
  assert.deepEqual(written.owner.registrations.map((r) => r.uri), [URIS[0]], "the writer's list was changed for it");
  assert.deepEqual(written.weighed_sources, [SAME_OWNER, SAME_BUSINESS], "the writer's weighed sources were changed for it");
  assert.deepEqual(joinedSourcesUnnamed(CONCERNS[0], written, RECORD), ["r2"], "the delivery check no longer flags it");
  // The whole record's refusal counts as the one ask too.
  const dir2 = run(t);
  assert.match(String(whole(dir2, [f, keyed(1), keyed(2)]).refused ?? ""), UNLISTED);
  assert.equal(whole(dir2, [f, keyed(1), keyed(2)]).refused, null, "the whole record's repeat was refused again");
});

test("a second finding's registration gets its own refusal, after the first was asked and accepted as sent", (t) => {
  const SAME_OWNER_B = "/mark/us/90000051";
  const b = { ...CONCERNS[3], evidence: { ...CONCERNS[3].evidence, records: [...CONCERNS[3].evidence.records,
    { id: "r2", uri: SAME_OWNER_B, trademark: "NOVAPULSE 2", status: "registered", joinedFrom: "owner:second-owner", joinedId: "r1", joinedAs: ["same-owner-on-register"] }] },
    decision: { ...CONCERNS[3].decision, for: ["r1", "r2"] } };
  const bHoldings = { concernKey: "owner:second-owner", owner: { name: "Second Owner Ltd", aliases: [], identified: "register" }, evidence: { pages: [], records: [], groups: [] },
    contrary: [], flags: [], coverage: [], decision: { outcome: "joined", into: "owner:b", shows: [{ key: "owner:second-owner", ground: "same-owner-on-register" }] } };
  const record = { ...RECORD, concerns: [CONCERNS[0], CONCERNS[1], CONCERNS[2], b, CONCERNS[4], bHoldings] };
  const fa = withRegs([URIS[0]], { weighed_sources: [SAME_OWNER, SAME_BUSINESS] });
  const fb = keyed(1, { weighed_sources: [SAME_OWNER_B] });
  // Saved one after the other: each finding's registration is its own ask.
  const dir = run(t, { record });
  assert.match(save(dir, [fa]).save_refused?.[0]?.reason ?? "", /90000041/);
  assert.equal(save(dir, [fa]).save_refused.length, 0, "the first registration was asked again");
  const second = save(dir, [fb]);
  assert.equal(second.save_refused.length, 1, "the second finding's registration was taken as already asked");
  assert.match(second.save_refused[0].reason, /\/mark\/us\/90000051 \(each is/);
  assert.doesNotMatch(second.save_refused[0].reason, /90000041/);
  assert.equal(save(dir, [fb]).save_refused.length, 0, "the second registration was asked again");
  // In one whole record, both are named in the one refusal, each on its own line, and each is then asked.
  const dir2 = run(t, { record });
  const both = whole(dir2, [fa, fb, keyed(2)]);
  assert.match(String(both.refused ?? ""), /90000041[^\n]*\(each is/);
  assert.match(String(both.refused ?? ""), /90000051[^\n]*\(each is/);
  assert.equal(whole(dir2, [fa, fb, keyed(2)]).refused, null, "a registration already named was asked again");
});

test("a finding leaving off ten filings is named with all ten in its one refusal, and its repeat is accepted as sent", (t) => {
  const many = Array.from({ length: 10 }, (_, i) => `/mark/us/9000060${i}`);
  const a = { ...CONCERNS[0], evidence: { ...CONCERNS[0].evidence, records: [...CONCERNS[0].evidence.records,
    ...many.map((uri, i) => ({ id: `r${10 + i}`, uri, trademark: "NOVAPULSE", status: "registered", joinedFrom: "owner:mystery-owner", joinedId: `r${10 + i}`, joinedAs: ["same-owner-on-register"] }))] },
    decision: { ...CONCERNS[0].decision, for: [...CONCERNS[0].decision.for, ...many.map((_, i) => `r${10 + i}`)] } };
  const record = { ...RECORD, concerns: [a, ...CONCERNS.slice(1)] };
  const dir = run(t, { record });
  const f = withRegs([URIS[0], SAME_OWNER], { weighed_sources: [SAME_BUSINESS] });
  const r = save(dir, [f]);
  const reason = r.save_refused?.[0]?.reason ?? "";
  for (const uri of many) assert.ok(reason.includes(`${uri}`), `${uri} was not named`);
  assert.doesNotMatch(reason, /more/, "a filing was left for a second ask");
  assert.match(reason, /\(each is a filing joined into this finding's concern as held by the same owner on the register, and weighed by its decision: list it in owner\.registrations\)$/);
  // The writer lists four and saves again: the finding was asked once, so the repeat is accepted as sent, and the delivery
  // check flags the six it left.
  const partly = withRegs([URIS[0], SAME_OWNER, ...many.slice(0, 4)], { weighed_sources: [SAME_BUSINESS] });
  assert.equal(save(dir, [partly]).save_refused.length, 0, "the finding was asked a second time");
  assert.equal(joinedSourcesUnnamed(a, partly, record).length, 6);
});

test("a rebuild of a record the run holds is the driver's, and is not asked", (t) => {
  // A record accepted before the run held its decisions, as a continuation carries one; the driver then edits it.
  const dir = run(t, { record: null });
  const f = withRegs([URIS[0]], { weighed_sources: [SAME_OWNER] });
  assert.equal(whole(dir, [f, keyed(1), keyed(2)]).refused, null);
  writeFileSync(join(dir, "concern-record.json"), JSON.stringify(RECORD));
  const b = SR.rebaseSynthesis(dir, (doc) => ({ ...doc, findings: doc.findings.map((x) => (x.concern_key === "owner:b" ? { ...x, net: `${x.net} ` } : x)) }));
  assert.equal(b.ok, true, b.reason);
  assert.equal(SR.refusalsFor(dir).length, 0);
});

// ── The reader sees it ───────────────────────────────────────────────────────────────�
// The demo run published twice: as it is, and with one more registration of the same owner among the finding's registrations,
// its record held beside the run's. The added registration's numbers reach the report page and the workbook; named only
// in weighed_sources, they reach no published file.
const DEMO = fileURLToPath(new URL("../../demo/multi-country-focus-search/run", import.meta.url));
const NEW_URI = "/mark/jp/77319044-0562-46fe-abea-385f068a8150";
const NEW_NUMBER = "7731904";          // the report page cites a registration by its registration number
const NEW_APPLICATION = "2021-077319";  // the workbook by its application number
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

test("a registration listed among the owner's reaches the published pages, and one named only in weighed_sources does not", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "same-owner-publish-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  process.env.CLEAROTRON_WORK_DIR ??= join(root, "ws");
  const { publishReport } = await import("../publish/index.mjs");
  const ExcelJS = (await import("exceljs")).default;
  const publishOne = async (name, place) => {
    const runDir = join(root, `run-${name}`);
    cpSync(DEMO, runDir, { recursive: true });
    const recs = join(runDir, "_records"), held = readdirSync(recs).find((n) => n.endsWith(".json"));
    const rec = JSON.parse(readFileSync(join(recs, held), "utf8"));
    writeFileSync(join(recs, "jp-77319044-0562-46fe-abea-385f068a8150.json"),
      JSON.stringify({ ...rec, uri: NEW_URI, _uri: NEW_URI, registrationNumber: NEW_NUMBER, applicationNumber: NEW_APPLICATION, guid: "77319044-0562-46fe-abea-385f068a8150" }));
    const doc = JSON.parse(readFileSync(join(runDir, "findings.json"), "utf8"));
    const f = doc.findings[0];
    if (place === "registrations") doc.findings[0] = { ...f, owner: { ...f.owner, registrations: [...f.owner.registrations, { uri: NEW_URI }] } };
    if (place === "weighed") doc.findings[0] = { ...f, weighed_sources: [NEW_URI] };
    writeFileSync(join(runDir, "findings.json"), JSON.stringify(doc, null, 2));
    const poolRoot = join(root, `pool-${name}`);
    mkdirSync(poolRoot, { recursive: true });
    await publishReport({ runId: "fixture-same-owner-2027-01-01", codename: "sameowner", runDir, reportMd: join(runDir, "report.md"),
      auditMd: join(runDir, "audit.md"), findingsJson: join(runDir, "findings.json"), poolRoot, poolUrl: "https://trademark.test", customerKey: "generic", skipRegen: true });
    const carrying = [];
    for (const p of walk(poolRoot)) {
      if (p.endsWith("findings.json")) continue;   // the findings record's own forensic copy carries what the record holds
      let text = "";
      if (p.endsWith(".xlsx")) { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(p); const rows = []; wb.eachSheet((s) => s.eachRow((row) => rows.push(JSON.stringify(row.values)))); text = rows.join("\n"); }
      else if (/\.(html|md|txt|json|csv)$/.test(p)) text = readFileSync(p, "utf8");
      if (text.includes(NEW_NUMBER) || text.includes(NEW_APPLICATION)) carrying.push(p.split(/[\\/]/).pop());
    }
    return carrying;
  };
  const base = await publishOne("base", null), listed = await publishOne("listed", "registrations"), weighed = await publishOne("weighed", "weighed");
  assert.deepEqual(base, [], "the base already carries the added number");
  assert.ok(listed.some((n) => n.endsWith(".html")), `a registration listed among the owner's reached no report page: ${listed}`);
  assert.ok(listed.some((n) => n.endsWith(".xlsx")), `a registration listed among the owner's reached no workbook: ${listed}`);
  assert.deepEqual(weighed, [], "a registration named only in weighed_sources reached a published page");
});
