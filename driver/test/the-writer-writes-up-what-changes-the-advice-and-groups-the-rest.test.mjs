// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the write-up plan, the markdown assembly and the page render, on an invented worldwide record
//
// THE WRITER WRITES UP WHAT CHANGES THE ADVICE AND GROUPS THE REST.
//
// On the worldwide rung every `adversarial` finding earned a full card. A live right in the ordered goods that did
// not change the advice had nowhere else to go: declining a live mark in an instructed class for want of room is
// refused, and a finding with no manageable category is `adversarial`. Measured in testing (2026-12-04) on a delivered
// two-word title: 91 of 93 live findings were `adversarial`, Manageable ones included, so 92 cards were written, and
// the first five on the page all concerned the second word while registrations of the first word started at card six.
//
// A finding may now carry `write_up: "grouped"`: kept, rated as it stands, and delivered through the short-entry and
// grouped-line forms the report already has, with no card of its own. These arms hold, on a record shaped like that
// one (invented names throughout):
//   · fewer cards: only the full write-ups are dispatched;
//   · retention: every live finding still reaches the report, as a card, a short entry or a grouped line;
//   · rank: the full write-ups take the first places on the page and in the markdown, ahead of a grouped finding of
//     the same band and a stronger enforcer meter;
//   · the identical-tier floor keeps its full card, and the one-country rung writes every finding in full;
//   · a record with no `write_up` anywhere plans, sorts and renders exactly as before;
//   · the parser takes the two values and refuses any other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assembleReportMd } from "../pipeline.mjs";
import { keepFloorsWrittenUpInFull, planWriteUps, writeShortEntries } from "../coverage-rows-run.mjs";
import { compareBlockingPower, consolidateFindings, inDispositionMode, parseFindingsJson, WRITE_UP_FORMS, FINDING_FIELDS } from "../findings-model.mjs";
import { writeUpForm } from "../write-up-form.mjs";
import { depthFor } from "../search-policy.mjs";
import { parseFrameworkManifest } from "../framework.mjs";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEMO_FRAMEWORK = join(HERE, "..", "..", "demo", "global-preliminary-search", "run", "_driver", "framework.json");
const FRAMEWORK_RAW = readFileSync(DEMO_FRAMEWORK, "utf8");
const FRAMEWORK = parseFrameworkManifest(JSON.parse(FRAMEWORK_RAW));
const WORLDWIDE = depthFor({ product: "global-preliminary-search" });
const ONE_COUNTRY = depthFor({ product: "full-country-search" });

// The ordered title is EMBERLOCK RIFT. The proposed lead was RIFT; EMBERLOCK came back with live registrations for
// the ordered goods. Findings 1-3 and 7-18 are RIFT-family marks of unrelated owners; 4-6 are EMBERLOCK registrations;
// 19 is the identical title, an identical-tier floor; 20 is withdrawn. The writer's calls mirror the measured shape:
// the registrations that change the advice are full, the RIFT crowd is grouped.
const reg = (j) => ({ uri: `/mark/${j.toLowerCase()}/inv-${j}-${Math.random().toString(16).slice(2, 8)}`, jurisdiction: j, classes: ["9", "41"] });
const finding = (ordinal, mark, owner, band, { enforcer = "low", write_up, disposition = "adversarial", jx = ["EM"] } = {}) => ({
  ordinal, mark, band, disposition, net: `${mark} is held for games in the ordered classes`,
  meters: { enforcer: { token: enforcer } }, quadrant: { x: 0.6, y: 0.6 }, source: { source_type: "register-vendor" },
  owner: { name: owner, registrations: jx.map(reg) },
  ...(write_up ? { write_up } : {}),
});
const RIFT_OWNERS = ["Halvane Interactive", "Corriway Games", "Tesmark Studios", "Pellory Ltd", "Wendrick Media", "Ostable Play",
  "Brisk Lantern Co", "Quarrow Digital", "Sennet Fable", "Morrin Works", "Calder Vey", "Ilvane Tech", "Rostmoor SA", "Tarnwell GmbH", "Yelden Oy"];
const RECORD = [
  finding(1, "RIFT RUNNERS", RIFT_OWNERS[0], "Moderate", { enforcer: "medium", write_up: "grouped" }),
  finding(2, "RIFTBORNE", RIFT_OWNERS[1], "Moderate", { enforcer: "medium", write_up: "grouped" }),
  finding(3, "RIFT LEGENDS", RIFT_OWNERS[2], "Moderate", { write_up: "full" }),
  finding(4, "EMBERLOCK", "Vantry Games Ltd", "Moderate", { write_up: "full", jx: ["GB"] }),
  finding(5, "EMBERLOCK", "Vantry Games Ltd", "Moderate", { write_up: "full", jx: ["EM"] }),
  finding(6, "EMBERLOCK ARENA", "Doskel Entertainment", "Moderate", { write_up: "full", jx: ["US"] }),
  ...RIFT_OWNERS.slice(3).map((o, i) => finding(7 + i, `RIFT ${["WARDENS", "SAGA", "PATROL", "FORGE", "TACTICS", "ODYSSEY", "LINE", "CALL", "STORM", "HOLD", "GATE", "QUEST"][i]}`, o, "Manageable", { write_up: "grouped" })),
  finding(19, "EMBERLOCK RIFT", "Nolvane Ltd", "Manageable", { write_up: "grouped", jx: ["DE"] }),
  { ...finding(20, "RIFTWALKER", "Arden Peel", "Manageable"), disposition: "withdrawn", withdrawn_reason: "the review rejected it" },
];
const LIVE = RECORD.filter((f) => f.disposition !== "withdrawn");
const FULL = [3, 4, 5, 6, 19];   // the writer's full write-ups, plus the identical-tier floor
const BAND_SHAPE = { floors: { in_class_identical_or_near: [{ mark_text: "EMBERLOCK RIFT", tier: "identical" }] } };
const withoutCalls = (fs) => fs.map(({ write_up, ...f }) => f);   // eslint-disable-line no-unused-vars

function runDir(findings) {
  const dir = mkdtempSync(join(tmpdir(), "write-up-advice-"));
  mkdirSync(join(dir, "cards"), { recursive: true });
  mkdirSync(join(dir, "_driver"), { recursive: true });
  writeFileSync(join(dir, "_driver", "framework.json"), FRAMEWORK_RAW);
  const P = {
    runDir: dir, report: join(dir, "report.md"), reportOverview: join(dir, "overview.md"),
    findings: join(dir, "findings.json"), reportCardsDir: join(dir, "cards"), bandShape: join(dir, "_driver", "band-shape.json"),
    reportCard: (ord) => join(dir, "cards", `${ord}.md`),
  };
  writeFileSync(P.reportOverview, "---\ntitle: t\n---\n\n# Scope\n\nA scope paragraph.\n");
  writeFileSync(P.findings, JSON.stringify({ schema_version: 7, findings }));
  writeFileSync(P.bandShape, JSON.stringify(BAND_SHAPE));
  return P;
}

/** The markdown as the delivery step assembles it: plan, card files for the dispatched set, short entries, assembly. */
function assemble(input) {
  const P = runDir(input);
  try {
    keepFloorsWrittenUpInFull(P, P.runDir);
    const findings = JSON.parse(readFileSync(P.findings, "utf8")).findings;
    const plan = planWriteUps(findings, WORLDWIDE, BAND_SHAPE);
    for (const ord of plan.cardOrdinals) writeFileSync(P.reportCard(String(ord)), "### Full detail\n\n- Source: register record\n");
    writeShortEntries(P, plan.entrySingles);   // the code-composed short entries, as delivery writes them
    assembleReportMd(P, findings, plan.assembledOrdinals, { grouped: plan.groupedMembers, byRight: plan.byRight });
    return { plan, md: readFileSync(P.report, "utf8"), findings };
  } finally { rmSync(P.runDir, { recursive: true, force: true }); }
}
const mdCardOrder = (md) => [...md.matchAll(/^- ord:\s*(\d+)\s*$/gm)].map((m) => Number(m[1]));

const FRONT = ["---", "type: clearance-clearance", "matter: write-up-advice", "title: EMBERLOCK RIFT",
  "overall_label: MEDIUM", "overall_badge: l3", "classes: 9, 41", "jurisdiction: Worldwide", "run: 2026-12-04", "---", ""].join("\n");
/** The page as publishing renders it: the assembled markdown parsed, with the record the seam left. Card ids in order. */
function pageHtml(input) {
  const { md, findings } = assemble(input);
  const dir = mkdtempSync(join(tmpdir(), "write-up-page-"));
  try {
    writeFileSync(join(dir, "r.report.md"), md.replace(/^---\n[\s\S]*?\n---\n/, FRONT));
    return renderHtml(parseReport(join(dir, "r.report.md")), findings, [], { runId: "write-up-advice", framework: FRAMEWORK });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const page = (input) => [...pageHtml(input).matchAll(/<div class="card[^"]*" id="c(\d+)"/g)].map((m) => Number(m[1]));

test("fewer cards: on the worldwide rung only the full write-ups and the identical floor are dispatched", () => {
  const plan = planWriteUps(RECORD, WORLDWIDE, BAND_SHAPE);
  assert.deepEqual([...plan.cardOrdinals].sort((a, b) => a - b), FULL);
  const before = planWriteUps(withoutCalls(RECORD), WORLDWIDE, BAND_SHAPE);
  assert.equal(before.cardOrdinals.length, LIVE.length, "premise: without the writer's call every live adversarial finding is a card");
  assert.ok(plan.cardOrdinals.length < before.cardOrdinals.length / 3, `cards ${plan.cardOrdinals.length} against ${before.cardOrdinals.length}`);
});

test("retention: every live finding still reaches the markdown, as a card, a short entry or a grouped line", () => {
  const { plan, md } = assemble(RECORD);
  const reached = new Set([...plan.cardOrdinals, ...plan.entrySingles.map((f) => f.ordinal), ...plan.groupedMembers.map((f) => f.ordinal)]);
  assert.deepEqual([...reached].sort((a, b) => a - b), LIVE.map((f) => f.ordinal), "a live finding left the plan");
  for (const f of LIVE) {
    const asBlock = mdCardOrder(md).includes(f.ordinal);
    const asLine = md.includes(`- **#${f.ordinal} `);
    assert.ok(asBlock || asLine, `finding ${f.ordinal} is in the record and nowhere in the markdown`);
  }
  assert.doesNotMatch(md, /RIFTWALKER/, "the withdrawn finding reached the report");
});

test("rank: the full write-ups lead the markdown and the page, ahead of grouped findings with a stronger enforcer meter", () => {
  const writtenFirst = [3, 4, 5, 6];   // Moderate, full; the floor (Manageable) follows them
  const { md } = assemble(RECORD);
  assert.deepEqual(mdCardOrder(md).slice(0, 4).sort((a, b) => a - b), writtenFirst, `markdown order ${mdCardOrder(md).join(",")}`);
  const onPage = page(RECORD);
  assert.deepEqual(onPage.slice(0, 4).sort((a, b) => a - b), writtenFirst, `page order ${onPage.join(",")}`);
  // The identical floor is a full write-up at Manageable. The markdown puts it straight after the full Moderate ones.
  // The page keeps full cards for the band that sets the risk and folds every lower band behind one heading, so there
  // the floor leads the folded Manageable cards instead.
  assert.equal(mdCardOrder(md)[4], 19, `the markdown puts the identical floor elsewhere (${mdCardOrder(md).join(",")})`);
  assert.deepEqual(onPage.slice(4, 7), [1, 2, 19], `the page's top band or its folded cards are out of order (${onPage.join(",")})`);
  // The premise the ordering overturns: without the writer's call, the grouped findings 1 and 2 lead on the meter.
  const was = page(withoutCalls(RECORD));
  assert.deepEqual(was.slice(0, 2), [1, 2], `premise: the stronger enforcer meter led the page (${was.join(",")})`);
});

test("the markdown orders cards by the framework's band, as the page does", () => {
  const record = [
    finding(1, "RIFT HOLLOW", "Pellory Ltd", "Manageable", { enforcer: "unknown" }),
    finding(2, "EMBERLOCK", "Vantry Games Ltd", "Moderate"),
  ];
  const { md } = assemble(record);
  assert.deepEqual(mdCardOrder(md), [2, 1], "a Manageable card sat above a Moderate one in the markdown");
  assert.deepEqual(page(record), [2, 1]);
});

test("the identical-tier floor keeps its full card whatever the writer called it", () => {
  const floor = RECORD.find((f) => f.ordinal === 19);
  assert.equal(writeUpForm(WORLDWIDE, floor, { floorTier: "identical" }), "full");
  assert.equal(writeUpForm(WORLDWIDE, floor, { floorTier: null }), "entry", "premise: without the floor the call is honoured");
});

test("the one-country rung writes every finding in full; the writer's grouped call changes nothing there", () => {
  for (const f of LIVE) assert.equal(writeUpForm(ONE_COUNTRY, f), "full", `finding ${f.ordinal}`);
});

test("a record with no write_up plans, sorts and renders as before", () => {
  const bare = withoutCalls(RECORD);
  for (const f of bare) assert.equal(writeUpForm(WORLDWIDE, f), f.disposition === "adversarial" ? "full" : "entry");
  const sorted = [...bare].sort((a, b) => compareBlockingPower(a, b, inDispositionMode(bare), FRAMEWORK)).map((f) => f.ordinal);
  // `full` written out is the same as absent.
  const explicit = bare.map((f) => ({ ...f, write_up: "full" }));
  assert.deepEqual([...explicit].sort((a, b) => compareBlockingPower(a, b, true, FRAMEWORK)).map((f) => f.ordinal), sorted);
  assert.deepEqual(planWriteUps(explicit, WORLDWIDE, BAND_SHAPE).cardOrdinals, planWriteUps(bare, WORLDWIDE, BAND_SHAPE).cardOrdinals);
});

test("the parser takes full and grouped, refuses any other value, and the tool describes the field", () => {
  assert.deepEqual(WRITE_UP_FORMS, ["full", "grouped"]);
  for (const v of WRITE_UP_FORMS) assert.ok(FINDING_FIELDS.write_up.about.includes(v), `the field description does not name ${v}`);
  const doc = (write_up) => JSON.stringify({ schema_version: 7, rated_under_framework: FRAMEWORK.framework_key, findings: [{
    ordinal: 1, mark: "RIFT SAGA", owner: { name: "Corriway Games", registrations: [] }, band: "Moderate", disposition: "adversarial",
    net: "RIFT SAGA is held for games in the ordered classes", legal_position: "Similar marks for the same goods.",
    practical_position: "The owner trades in the field.", meters: { mark_similarity: { token: "medium", basis: "verified-from-record" },
      goods_proximity: { token: "high", basis: "verified-from-record" }, use: { token: "confirmed", basis: "verified-from-record" },
      enforcer: { token: "low", basis: "inferred-from-signal" } }, quadrant: { x: 0.6, y: 0.7 }, source: { source_type: "register-vendor" },
    ...(write_up === undefined ? {} : { write_up }),
  }] });
  const parsed = (w) => { try { return parseFindingsJson(doc(w)); } catch (e) { return e; } };
  const baseline = parsed(undefined);
  assert.ok(!(baseline instanceof Error), `premise: the invented finding parses without the key (${baseline?.message})`);
  assert.equal(baseline.findings[0].write_up, undefined, "an absent call was filled in");
  for (const v of WRITE_UP_FORMS) assert.equal(parsed(v).findings[0].write_up, v);
  assert.match(String(parsed("sometimes").message), /^finding_write_up_invalid:sometimes/);
});

test("a floor the writer grouped is written back as a full write-up; nothing else in the record moves", () => {
  const P = runDir(RECORD);
  try {
    assert.deepEqual(keepFloorsWrittenUpInFull(P, P.runDir), [19]);
    const after = JSON.parse(readFileSync(P.findings, "utf8")).findings;
    assert.equal(after.find((f) => f.ordinal === 19).write_up, undefined);
    assert.deepEqual(after.filter((f) => f.ordinal !== 19), RECORD.filter((f) => f.ordinal !== 19), "another finding changed");
    assert.deepEqual(keepFloorsWrittenUpInFull(P, P.runDir), [], "a second pass found more to clear");
  } finally { rmSync(P.runDir, { recursive: true, force: true }); }
});

test("folding a right's records keeps a full write-up when any of them was written up in full", () => {
  const a = finding(1, "EMBERLOCK", "Vantry Games Ltd", "Moderate", { write_up: "grouped", jx: ["GB"] });
  const b = finding(2, "EMBERLOCK", "Vantry Games Ltd", "Manageable", { write_up: "full", jx: ["US"] });
  const c = finding(3, "EMBERLOCK", "Vantry Games Ltd", "Manageable", { write_up: "grouped", jx: ["DE"] });
  const fold = (fs) => consolidateFindings(fs, FRAMEWORK).findings;
  assert.equal(fold([a, b]).length, 1, "premise: one right");
  assert.equal(fold([a, b])[0].write_up, undefined, "the most severe record was grouped and the fold dropped the full call");
  assert.equal(fold([a, c])[0].write_up, "grouped", "every record grouped: the right stays grouped");
});

test("the page still shows every live finding, with the same full and folded cards; only the prose sessions fall", () => {
  const kinds = (html) => ({ full: (html.match(/<div class="card"/g) ?? []).length, folded: (html.match(/<div class="card compact"/g) ?? []).length });
  const withCalls = pageHtml(RECORD), without = pageHtml(withoutCalls(RECORD));
  assert.deepEqual([...page(RECORD)].sort((a, b) => a - b), LIVE.map((f) => f.ordinal), "a live finding left the page");
  // The page's fold keys on the framework's band, not on the writer's call: a grouped Moderate finding is still a full
  // card in the band that sets the risk. The write-up change does not move that; whether it should is a separate call.
  assert.deepEqual(kinds(withCalls), kinds(without), "the page's card kinds moved: the measurement posted with this change is wrong");
  assert.deepEqual(kinds(withCalls), { full: 6, folded: 13 });
});
