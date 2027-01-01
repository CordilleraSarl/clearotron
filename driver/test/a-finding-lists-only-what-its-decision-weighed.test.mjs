// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FINDING LISTS ONLY WHAT ITS DECISION WEIGHED. A short entry has no neutral place to name a page: its link, its meters'
// sources and its use check each claim the page backs something. `weighed_sources` is that place: each record or page the
// concern's decision cites for or against that none of the finding's other fields rests on. Naming it there says only that
// the decision weighed it, so the save holds every entry to the decision: a source the decision cites by id, for or
// against, and nothing else. A source merely attached to the concern, one its reasons only mention, one another concern
// holds, an address copied out of the prose and another page on the same site are refused by name, on the whole record, a
// correction's patch and a saved finding alike. Without a concern record, as on a republish, the shape alone is checked.
// Nothing renders the field: the report, the workbook and the data file read as they did. Every owner, mark and address
// here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { driverDir } from "../../shared/driver-dir.mjs";

process.env.MOCK_FINDINGS_N = "3";
const M = await import("./mock-stage-fixtures.mjs");
const SR = await import("../synthesis-record.mjs");
const { decisionWeighs, weighedSourceTest } = await import("../weighed-sources.mjs");
const { parseFindingsJson, FINDING_FIELDS } = await import("../findings-model.mjs");
const { joinedSourcesUnnamed } = await import("../concern-record.mjs");

const DOC = JSON.parse(M.synthesisFindings(null, ""));
const URIS = ["/mark/us/90000001", "/mark/us/90000002", "/mark/us/90000003"];
const KEYS = ["owner:a", "owner:b", "owner:c"];
const JOINED_REC = "/mark/us/90000009";
const PAGE_FOR = "https://shop.example/en/item/4471";
const PAGE_FOR_OTHER_LOCALE = "https://shop.example/de/item/4471";
const PAGE_AGAINST = "https://wiki.example/w/quill";
const PAGE_ATTACHED = "https://forum.example/t/88";        // on the concern, cited by nothing
const PAGE_IN_REASONS = "https://news.example/a/launch";     // the decision's reasons mention it; it cites nothing by it
const PAGE_SAME_SITE = "https://shop.example/en/item/9902";
const PAGE_OF_B = "https://other.example/listing/5";         // owner:b's own page, cited by owner:b's decision

const decided = (forIds, against = [], reasons = "decided on what the concern holds") =>
  ({ outcome: "finding", band: "High", changesAdvice: { value: true, why: "near goods" }, reasons, for: forIds, against });
const CONCERNS = [
  { concernKey: "owner:a", owner: { name: "Mystery Owner LLC", aliases: [], identified: "register" },
    evidence: { pages: [
      { id: "p1", url: PAGE_FOR, key: PAGE_FOR, labels: [], rows: [], joinedFrom: "page:shop.example/en/item/4471" },
      { id: "p2", url: PAGE_AGAINST, key: PAGE_AGAINST, labels: [], rows: [] },
      { id: "p3", url: PAGE_ATTACHED, key: PAGE_ATTACHED, labels: [], rows: [] },
    ], records: [
      { id: "r1", uri: URIS[0], trademark: "QZORVAK", status: "registered" },
      { id: "r2", uri: JOINED_REC, trademark: "QZORVAK PLAY", status: "registered", joinedFrom: "owner:a-trading" },
    ], groups: [{ id: "g1", groupId: "rest", recordIds: ["/mark/us/90000077"] }] },
    contrary: [], flags: [], coverage: [],
    decision: decided(["r1", "r2", "p1", "g1"], ["p2"], `the listing at ${PAGE_IN_REASONS} is the same business`) },
  { concernKey: "owner:b", owner: { name: "Second Owner Ltd", aliases: [], identified: "register" },
    evidence: { pages: [{ id: "p1", url: PAGE_OF_B, key: PAGE_OF_B, labels: [], rows: [] }], records: [{ id: "r1", uri: URIS[1], trademark: "QZORVA", status: "registered" }], groups: [] },
    contrary: [], flags: [], coverage: [], decision: decided(["r1", "p1"]) },
  { concernKey: "owner:c", owner: { name: "Third Owner GmbH", aliases: [], identified: "register" },
    evidence: { pages: [], records: [{ id: "r1", uri: URIS[2], trademark: "QZORV", status: "registered" }], groups: [] },
    contrary: [], flags: [], coverage: [], decision: decided(["r1"]) },
];
const RECORD = { concerns: CONCERNS, run: { nameAssessment: "a", coverageJudgement: { sufficient: true, reason: "r", gaps: [] }, overallPosition: {} } };
const SECTIONS = {
  spine: "Dominant-element analysis across the three near marks of one owner family, each read against the client's goods in class 9. "
    + "The marks share the element that carries the client's mark, and the goods overlap in the searched class, so the read turns on that overlap.",
  verdict: "The identical registration in the searched class drives the read, and the position is adverse on the current filing.",
  coverage: { read: "The register search ran across the instructed classes and territory." },
};

const keyed = (i, extra = {}) => ({ ...DOC.findings[i], concern_key: KEYS[i], ...extra });
function run(t, { record = RECORD } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "weighed-sources-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(driverDir(dir), { recursive: true });
  writeFileSync(driverDir(dir, "declination-spec.json"), JSON.stringify({ schema_version: 1, rows: URIS.map((uri, i) => ({ uri, mark: DOC.findings[i].mark, owner: "an invented owner", tier: "headline-candidate" })) }) + "\n");
  if (record) writeFileSync(join(dir, "concern-record.json"), JSON.stringify(record));
  return dir;
}
const save = (dir, list) => SR.recordSynthesis(dir, { save_findings: list });
const whole = (dir, findings) => SR.recordSynthesis(dir, { findings: { ...DOC, findings }, narrative: SECTIONS });
const NOT_WEIGHED = /finding_weighed_source_not_weighed/;

test("the decision weighs what it cites for or against, and nothing else", () => {
  const a = CONCERNS[0];
  assert.equal(decisionWeighs(a, PAGE_FOR), true, "a page cited for");
  assert.equal(decisionWeighs(a, PAGE_FOR_OTHER_LOCALE), true, "the same page in another locale");
  assert.equal(decisionWeighs(a, PAGE_AGAINST), true, "a page cited against");
  assert.equal(decisionWeighs(a, JOINED_REC), true, "a joined record cited for");
  assert.equal(decisionWeighs(a, URIS[0]), true, "its own record cited for");
  assert.equal(decisionWeighs(a, PAGE_ATTACHED), false, "a page merely attached to the concern");
  assert.equal(decisionWeighs(a, PAGE_IN_REASONS), false, "a page the reasons only mention");
  assert.equal(decisionWeighs(a, PAGE_SAME_SITE), false, "another page on the same site");
  assert.equal(decisionWeighs(a, PAGE_OF_B), false, "another concern's page");
  assert.equal(decisionWeighs(a, "/mark/us/90000077"), false, "a record of a group it cites: the group is weighed, not each filing by name");
  assert.equal(decisionWeighs(a, "Mystery Owner LLC"), false, "the owner's name");
  assert.equal(decisionWeighs({ ...a, decision: { ...a.decision, outcome: "set-aside" } }, PAGE_FOR), false, "a concern that is not a finding");
  const test_ = weighedSourceTest(RECORD);
  assert.equal(test_("owner:b", PAGE_OF_B), true);
  assert.equal(test_("owner:b", PAGE_FOR), false, "a source is weighed by its own concern's decision only");
  assert.equal(test_(null, PAGE_FOR), false, "a finding with no concern weighs nothing");
});

test("the field is engine-facing and says only that the decision weighed it", () => {
  const f = FINDING_FIELDS.weighed_sources;
  assert.equal(f.type, "array");
  assert.match(f.about, /Each record or page the decision cites for or against this conflict that none of the fields above rests on, by its record number or address\. Naming it here says only that the decision weighed it\./);
});

test("a saved finding: weighed sources are kept, and one the decision does not weigh is refused by name beside a saved neighbour", (t) => {
  const dir = run(t);
  assert.equal(typeof SR.driverReadsFor(dir).weighedBy, "function", "the save does not read the run's decisions");
  const ok = save(dir, [keyed(0, { weighed_sources: [PAGE_FOR, PAGE_AGAINST, JOINED_REC] })]);
  assert.equal(ok.refused, null, ok.refused);
  assert.equal(ok.saved.length, 1);
  // A mixed batch: the first is kept, the second refused for the attached page, by name.
  const mixed = save(dir, [keyed(2), keyed(1, { weighed_sources: [PAGE_OF_B, PAGE_ATTACHED] })]);
  assert.equal(mixed.saved.length, 1, "the finding with nothing wrong was not saved beside the refused one");
  assert.equal(mixed.save_refused.length, 1);
  assert.match(mixed.save_refused[0].reason, NOT_WEIGHED);
  assert.match(mixed.save_refused[0].reason, /forum\.example\/t\/88/, "the refusal does not name the entry");
  assert.doesNotMatch(mixed.save_refused[0].reason, /other\.example/, "a weighed entry was named as refused");
  for (const bad of [PAGE_IN_REASONS, PAGE_SAME_SITE, PAGE_OF_B, "Mystery Owner LLC"]) {
    const r = save(dir, [keyed(0, { weighed_sources: [bad] })]);
    assert.match(r.save_refused?.[0]?.reason ?? "", NOT_WEIGHED, `${bad} was accepted as weighed`);
  }
});

test("the whole record: accepted with weighed sources; one not weighed is refused, named beside the record's other problems", (t) => {
  const dir = run(t);
  const good = whole(dir, [keyed(0, { weighed_sources: [PAGE_FOR, JOINED_REC] }), keyed(1), keyed(2)]);
  assert.equal(good.refused, null, good.refused);
  const written = JSON.parse(readFileSync(join(dir, "findings.json"), "utf8")).findings.find((f) => f.concern_key === "owner:a");
  assert.deepEqual(written.weighed_sources, [PAGE_FOR, JOINED_REC], "the record did not keep the list");
  // Two independent problems in one call: the not-weighed entry on one finding, and another finding's empty net. The one
  // refusal names both, each as its own parse words it.
  const dir2 = run(t);
  const bad = whole(dir2, [keyed(0, { weighed_sources: [PAGE_ATTACHED] }), keyed(1, { net: "" }), keyed(2)]);
  assert.ok(bad.refused, "the record was accepted");
  assert.match(bad.refused, NOT_WEIGHED);
  assert.match(bad.refused, /finding_net_invalid:2/, "the other finding's problem was not named in the same refusal");
});

test("a correction's patch is held to the same decisions", (t) => {
  const dir = run(t);
  assert.equal(whole(dir, [keyed(0), keyed(1), keyed(2)]).refused, null);
  const refused = SR.recordSynthesis(dir, { findings: { findings_patch: [keyed(0, { weighed_sources: [PAGE_IN_REASONS] })] } });
  assert.match(String(refused.refused ?? ""), NOT_WEIGHED, "a patch named a source the decision only mentions");
  const accepted = SR.recordSynthesis(dir, { findings: { findings_patch: [keyed(0, { weighed_sources: [PAGE_AGAINST] })] } });
  assert.equal(accepted.refused ?? null, null, accepted.refused);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "findings.json"), "utf8")).findings.find((f) => f.concern_key === "owner:a").weighed_sources, [PAGE_AGAINST]);
});

test("without a concern record the shape alone is checked, and a malformed list is still refused", (t) => {
  const dir = run(t, { record: null });
  assert.equal(SR.driverReadsFor(dir).weighedBy, null);
  const doc = { ...DOC, findings: [keyed(0, { weighed_sources: [PAGE_ATTACHED] }), keyed(1), keyed(2)] };
  assert.doesNotThrow(() => parseFindingsJson(JSON.stringify(doc)), "a republish without the decisions refused a well-shaped list");
  assert.throws(() => parseFindingsJson(JSON.stringify({ ...doc, findings: [keyed(0, { weighed_sources: [""] }), keyed(1), keyed(2)] })), /finding_weighed_sources_invalid/);
  assert.throws(() => parseFindingsJson(JSON.stringify({ ...doc, findings: [keyed(0, { weighed_sources: "x" }), keyed(1), keyed(2)] })), /finding_weighed_sources_invalid/);
});

test("the writer's check of joined sources counts the list as naming them", () => {
  const f = keyed(0);
  assert.deepEqual(joinedSourcesUnnamed(CONCERNS[0], f), ["r2", "p1"]);
  assert.deepEqual(joinedSourcesUnnamed(CONCERNS[0], { ...f, weighed_sources: [PAGE_FOR_OTHER_LOCALE, JOINED_REC] }), []);
});

// ── Nothing renders it ──────────────────────────────────────────────────────────────────────────────────────────────
// The demo run published twice, as it is and with the list on a finding: no published file but the findings record's own
// forensic copy carries the field or its entries, and the data file's findings are the same. The demo run holds no
// concern record, so this is the republish path too.
const DEMO = fileURLToPath(new URL("../../demo/multi-country-focus-search/run", import.meta.url));
const MARK = "weighed-entry-7731.example";
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

test("the report, the workbook and the data file read as they did", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "weighed-publish-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  process.env.CLEAROTRON_WORK_DIR ??= join(root, "ws");
  const { publishReport } = await import("../publish/index.mjs");
  const ExcelJS = (await import("exceljs")).default;
  const publishOne = async (name, withField) => {
    const runDir = join(root, `run-${name}`);
    cpSync(DEMO, runDir, { recursive: true });
    const doc = JSON.parse(readFileSync(join(runDir, "findings.json"), "utf8"));
    assert.ok(Array.isArray(doc.findings) && doc.findings.length, "the demo run has no findings");
    if (withField) doc.findings[0] = { ...doc.findings[0], weighed_sources: [`https://${MARK}/page`, "/mark/eu/77310001"] };
    writeFileSync(join(runDir, "findings.json"), JSON.stringify(doc, null, 2));
    const poolRoot = join(root, `pool-${name}`);
    mkdirSync(poolRoot, { recursive: true });
    const r = await publishReport({ runId: "fixture-weighed-2026-12-28", codename: "weighed", runDir, reportMd: join(runDir, "report.md"),
      auditMd: join(runDir, "audit.md"), findingsJson: join(runDir, "findings.json"), poolRoot, poolUrl: "https://trademark.test", customerKey: "generic", skipRegen: true });
    return { r, files: walk(poolRoot) };
  };
  const base = await publishOne("base", false), field = await publishOne("field", true);
  assert.ok(field.files.length && field.files.length === base.files.length, "the published file set changed");
  for (const p of field.files) {
    if (p.endsWith("findings.json")) continue;   // the findings record's own copy, kept for forensics, carries what the record holds
    let text;
    if (p.endsWith(".xlsx")) {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(p);
      text = wb.worksheets.flatMap((ws) => { const out = []; ws.eachRow((row) => out.push(JSON.stringify(row.values))); return out; }).join("\n");
    } else if (/\.(html|md|json|txt|csv|eml)$/.test(p)) text = readFileSync(p, "utf8");
    else continue;
    assert.doesNotMatch(text, /weighed_sources|weighed-entry-7731|77310001/, `${p.slice(root.length)} carries the field`);
  }
  const data = (files) => JSON.parse(readFileSync(files.find((p) => p.endsWith("report-data.json")), "utf8"));
  assert.deepEqual(data(field.files).findings, data(base.files).findings, "the data file's findings changed");
});

// ── Through the join as the record applies it ───────────────────────────────────────────────────────────────────────
// A joining decision names, under `join.weighs`, the joined items it weighs and on which side; the record cites each as the
// copy the host now holds (concern-record.mjs). What it names is weighed for this field, and what it leaves only attached
// is not. Any standing outside for, against or both is never weighed: the field reads an allowlist.
const { buildConcernRecord, applyDecisions, sourceStanding } = await import("../concern-record.mjs");
const { WEIGHED_STANDINGS } = await import("../weighed-sources.mjs");
const HALF = [
  "# Common-law findings — GLIMMERFEN", "## Findings — Mark: GLIMMERFEN", "<!-- clearotron:section=findings -->", "### Consumer-confusion risks",
  "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |", "|---|---|---|---|---|---|---|",
  "| \"Glimmerfen Quest\" | store.example | https://store.example/app/12/Glimmerfen_Quest | Ashvale Interactive | Ashvale Interactive | Direct conflict — identical title | Active |",
  "| \"Glimmerfen\" fan wiki | wiki.example | https://wiki.example/glimmerfen | not extracted | not extracted | Fan page | Describes the title |",
].join("\n");

test("a joined page the joining decision weighs is weighed for the field; one it answers neither is refused", () => {
  const r = buildConcernRecord({ halves: { a: HALF, b: "" }, scale: ["Low", "Manageable", "Medium", "High"],
    records: [{ uri: "/mark/eu/tm_glimmerfen-1", owner: "Ashvale Interactive Ltd" }], ownerSearches: [], flags: [] });
  const key = (t) => r.concerns.find(t)?.concernKey;
  const head = key((c) => c.evidence.records.length), store = key((c) => c.evidence.pages.some((p) => /store\.example/.test(p.url))),
    wiki = key((c) => c.evidence.pages.some((p) => /wiki\.example/.test(p.url)));
  assert.ok(head && store && wiki && new Set([head, store, wiki]).size === 3, "guard: three concerns");
  const first = (k, kind) => r.concerns.find((c) => c.concernKey === k).evidence[kind][0].id;
  const out = applyDecisions(r, [{ concernKey: head, outcome: "finding", band: "High", changesAdvice: { value: true, why: "an identical title in the field" },
    reasons: "the decision in words, with both sides", for: [first(head, "records")],
    join: { keys: [store, wiki], reason: "the store page credits the owner as developer; the wiki is the same product's page",
      shows: [{ key: store, item: first(store, "pages"), ground: "same-business" }, { key: wiki, item: first(wiki, "pages"), ground: "same-listing" }],
      // Every joined item is answered (concern-record.mjs joinAnswerProblems): the wiki page, neither, with its reason.
      weighs: [{ key: store, item: first(store, "pages"), side: "for" }, { key: wiki, item: first(wiki, "pages"), side: "neither", reason: "a fan page about the title; it says nothing of the owner's use" }] } }]);
  const host = out.record.concerns.find((c) => c.concernKey === head);
  if (!host?.decision || host.decision.outcome !== "finding") {
    // The record refused the join as written: the field's case is then not reached, and this guard says so rather than pass.
    assert.fail(`the invented join was refused: ${JSON.stringify(out.refusals).slice(0, 300)}`);
  }
  const weighed = weighedSourceTest(out.record);
  assert.equal(weighed(head, "https://store.example/app/12/Glimmerfen_Quest"), true, "the page the join weighs is not weighed for the field");
  assert.equal(weighed(head, "https://wiki.example/glimmerfen"), false, "a page the join answers neither counted as weighed");
  assert.deepEqual(sourceStanding(host).filter((s) => s.joinedFrom).map((s) => s.standing).sort(), ["for", "neither"]);
});

test("only for, against or both count as weighed", () => {
  assert.deepEqual([...WEIGHED_STANDINGS], ["for", "against", "both"]);
  for (const s of ["attached", "neither", "unanswered"]) assert.ok(!WEIGHED_STANDINGS.includes(s), s);
});
