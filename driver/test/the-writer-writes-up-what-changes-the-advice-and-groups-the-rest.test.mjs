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
//   · rank: within a risk band, the rights the writer marked full lead, in the writer's own order, ahead of a grouped
//     finding or a stronger enforcer meter; the framework's band still comes first, so no call moves a finding under a
//     lower band, and a record with no calls keeps the earlier order;
//   · on a graded product the writer's choice stands for the identical title too, which stays in the report, rated; the
//     one-country rung writes every finding in full;
//   · a record with no `write_up` anywhere plans, sorts and renders exactly as before;
//   · the parser takes the two values and refuses any other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assembleReportMd } from "../pipeline.mjs";
import { identicalLeftAsEntry, keepFloorsWrittenUpInFull, planWriteUps, writeShortEntries } from "../coverage-rows-run.mjs";
import { compareBlockingPower, consolidateFindings, inDispositionMode, parseFindingsJson, WRITE_UP_FORMS, FINDING_FIELDS } from "../findings-model.mjs";
import { writeUpForm } from "../write-up-form.mjs";
import { depthFor } from "../search-policy.mjs";
import { parseFrameworkManifest } from "../framework.mjs";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";
import { memberLine, shortEntryBody } from "../write-up-render.mjs";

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
  { ...finding(20, "RIFTWALKER", "Halloway Peel", "Manageable"), disposition: "withdrawn", withdrawn_reason: "the review rejected it" },
];
const LIVE = RECORD.filter((f) => f.disposition !== "withdrawn");
const FULL = [3, 4, 5, 6];   // the writer's full write-ups, and nothing else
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
    keepFloorsWrittenUpInFull(P, P.runDir, WORLDWIDE);
    const findings = JSON.parse(readFileSync(P.findings, "utf8")).findings;
    const plan = planWriteUps(findings, WORLDWIDE);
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

test("fewer cards: on the worldwide rung only the writer's full write-ups are dispatched", () => {
  const plan = planWriteUps(RECORD, WORLDWIDE);
  assert.deepEqual([...plan.cardOrdinals].sort((a, b) => a - b), FULL);
  const before = planWriteUps(withoutCalls(RECORD), WORLDWIDE);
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
  const writtenFirst = [3, 4, 5, 6];   // Moderate, full
  const { md } = assemble(RECORD);
  assert.deepEqual(mdCardOrder(md).slice(0, 4).sort((a, b) => a - b), writtenFirst, `markdown order ${mdCardOrder(md).join(",")}`);
  const onPage = page(RECORD);
  assert.deepEqual(onPage.slice(0, 4).sort((a, b) => a - b), writtenFirst, `page order ${onPage.join(",")}`);
  // The band comes first: the grouped Moderate findings 1 and 2 follow the full Moderate ones, and the Manageable band
  // follows them, the identical title in the writer's order with the rest. The page folds that band behind one heading.
  const manageable = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
  assert.deepEqual(mdCardOrder(md).slice(4), [1, 2, ...manageable], `the markdown's order is wrong (${mdCardOrder(md).join(",")})`);
  assert.deepEqual(onPage.slice(4), [1, 2, ...manageable], `the page's order is wrong (${onPage.join(",")})`);
  assert.deepEqual(onPage.slice(0, mdCardOrder(md).length), mdCardOrder(md), "the page and the markdown order the cards differently");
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

test("the identical title the writer grouped stays a short entry at every rating: in the report, rated, and written down for review", () => {
  for (const [band, material] of [["Very High", true], ["High", true], ["Moderate", true], ["Manageable", false]]) {
    const record = RECORD.map((f) => (f.ordinal === 19 ? { ...f, band } : f));
    const { plan, md, findings } = assemble(record);
    assert.equal(findings.find((f) => f.ordinal === 19).write_up, "grouped", `${band}: the record no longer says what the writer chose`);
    assert.ok(!plan.cardOrdinals.includes(19), `${band}: the code wrote it up in full`);
    assert.match(md, /Nolvane Ltd/, `${band}: it left the markdown`);
    assert.ok(page(record).includes(19), `${band}: it left the page`);
    const shape = { floors: { in_class_identical_or_near: [{ mark_text: "EMBERLOCK RIFT", owner_name: "Nolvane Ltd", tier: "identical" }] } };
    assert.deepEqual(identicalLeftAsEntry(shape, findings, plan.entryOrdinals, FRAMEWORK), [{ ordinal: 19, band, material }]);
  }
});

test("the one-country rung writes every finding in full; the writer's grouped call changes nothing there", () => {
  for (const f of LIVE) assert.equal(writeUpForm(ONE_COUNTRY, f), "full", `finding ${f.ordinal}`);
});

test("a record with no write_up plans, sorts and renders as before", () => {
  const bare = withoutCalls(RECORD);
  for (const f of bare) assert.equal(writeUpForm(WORLDWIDE, f), f.disposition === "adversarial" ? "full" : "entry");
  const sorted = [...bare].sort((a, b) => compareBlockingPower(a, b, inDispositionMode(bare), FRAMEWORK)).map((f) => f.ordinal);
  // The sort with no calls is the earlier key order: disposition band, framework band, then the enforcer meter, then
  // the number. Findings 1 and 2 carry the stronger meter in the Moderate band.
  assert.deepEqual(sorted, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);   // 20, withdrawn, sorts last and renders nowhere
  // `full` written out plans the same cards as absent on an adversarial finding; only the order inside a band may follow the writer's rank.
  const explicit = bare.map((f) => ({ ...f, write_up: "full" }));
  assert.deepEqual(planWriteUps(explicit, WORLDWIDE).cardOrdinals, planWriteUps(bare, WORLDWIDE).cardOrdinals);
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

test("a floor the writer grouped is written back only where every finding is written in full", () => {
  const P = runDir(RECORD);
  try {
    const was = readFileSync(P.findings, "utf8");
    for (const product of ["global-preliminary-search", "multi-country-focus-search"]) {
      assert.deepEqual(keepFloorsWrittenUpInFull(P, P.runDir, depthFor({ product })), [], `${product}: the writer's choice was replaced`);
      assert.equal(readFileSync(P.findings, "utf8"), was, `${product}: the record moved`);
    }
    assert.deepEqual(keepFloorsWrittenUpInFull(P, P.runDir, ONE_COUNTRY), [19]);
    const after = JSON.parse(readFileSync(P.findings, "utf8")).findings;
    assert.equal(after.find((f) => f.ordinal === 19).write_up, "full");
    assert.deepEqual(after.filter((f) => f.ordinal !== 19), RECORD.filter((f) => f.ordinal !== 19), "another finding changed");
    assert.deepEqual(keepFloorsWrittenUpInFull(P, P.runDir, ONE_COUNTRY), [], "a second pass found more to clear");
  } finally { rmSync(P.runDir, { recursive: true, force: true }); }
});

test("folding a right's records keeps a full write-up when any of them was written up in full", () => {
  const a = finding(1, "EMBERLOCK", "Vantry Games Ltd", "Moderate", { write_up: "grouped", jx: ["GB"] });
  const b = finding(2, "EMBERLOCK", "Vantry Games Ltd", "Manageable", { write_up: "full", jx: ["US"] });
  const c = finding(3, "EMBERLOCK", "Vantry Games Ltd", "Manageable", { write_up: "grouped", jx: ["DE"] });
  const fold = (fs) => consolidateFindings(fs, FRAMEWORK).findings;
  assert.equal(fold([a, b]).length, 1, "premise: one right");
  assert.equal(fold([a, b])[0].write_up, "full", "the most severe record was grouped and the fold dropped the full call");
  assert.equal(fold([a, c])[0].write_up, "grouped", "every record grouped: the right stays grouped");
  const { write_up: _none, ...bare } = a;   // eslint-disable-line no-unused-vars
  assert.equal(fold([bare, c])[0].write_up, undefined, "a record with no call and a grouped one: the right keeps no call");
});

test("the page still shows every live finding; below the risk, a full write-up keeps its card and only the grouped fold", () => {
  const kinds = (html) => ({ full: (html.match(/<div class="card"/g) ?? []).length, folded: (html.match(/<div class="card compact"/g) ?? []).length });
  const withCalls = pageHtml(RECORD), without = pageHtml(withoutCalls(RECORD));
  assert.deepEqual([...page(RECORD)].sort((a, b) => a - b), LIVE.map((f) => f.ordinal), "a live finding left the page");
  // The band that sets the risk (Moderate) keeps every card, grouped or not. Below it, the thirteen grouped Manageable
  // findings fold, the identical title among them. With no calls on record, the band alone folds.
  assert.deepEqual(kinds(withCalls), { full: 6, folded: 13 });
  const kept = pageHtml(RECORD.map((f) => (f.ordinal === 19 ? { ...f, write_up: "full" } : f)));
  assert.deepEqual(kinds(kept), { full: 7, folded: 12 }, "a full write-up below the risk was folded");
  assert.deepEqual(kinds(without), { full: 6, folded: 13 }, "a record with no write-up calls no longer folds by band");
});

test("two equally rated full write-ups keep the writer's order when their enforcer meters point the other way", () => {
  // The writer ranked finding 1 first for the full title and goods; finding 2's owner has the stronger enforcer meter.
  const pair = (calls) => [
    finding(1, "EMBERLOCK", "Vantry Games Ltd", "Moderate", { enforcer: "low", ...(calls ? { write_up: "full" } : {}) }),
    finding(2, "RIFT LEGENDS", "Tesmark Studios", "Moderate", { enforcer: "high", ...(calls ? { write_up: "full" } : {}) }),
  ];
  assert.deepEqual(mdCardOrder(assemble(pair(true)).md), [1, 2], "the markdown put the enforcer meter above the writer's rank");
  assert.deepEqual(page(pair(true)), [1, 2], "the page put the enforcer meter above the writer's rank");
  // The fallback: a record with no calls, every archived one, still leads with the stronger enforcer meter.
  assert.deepEqual(mdCardOrder(assemble(pair(false)).md), [2, 1]);
  assert.deepEqual(page(pair(false)), [2, 1]);
});

test("no call moves a finding under a lower band: a grouped High leads a full Moderate", () => {
  const record = [
    finding(1, "EMBERLOCK", "Vantry Games Ltd", "Moderate", { write_up: "full" }),
    finding(2, "RIFT LEGENDS", "Tesmark Studios", "High", { write_up: "grouped" }),
  ];
  assert.deepEqual(mdCardOrder(assemble(record).md), [2, 1]);
  assert.deepEqual(page(record), [2, 1]);
});

// A graded report in which the writer grouped a crowd of the client's own mark, one serious competitor and one mark in
// another script. The record the release writes for each: its rating, owner, record and link, on every surface.
const CROWD = [
  finding(1, "EMBERLOCK ARENA", "Doskel Entertainment", "High", { write_up: "full" }),
  finding(2, "EMBERLOCK VAULT", "Orsted Play", "Moderate", { write_up: "full" }),
  finding(3, "EMBERLOCK RIFT", "Nolvane Ltd", "Moderate", { write_up: "grouped", jx: ["DE", "FR"] }),
  finding(4, "エンバーロック", "Sennet KK", "Manageable", { write_up: "grouped", jx: ["JP"] }),
  ...["Pellory Ltd", "Wendrick Media", "Ostable Play"].map((o, i) => finding(5 + i, "EMBERLOCK RIFT", o, "Manageable", { write_up: "grouped", jx: ["DE"] })),
].map((f) => ({ ...f, source: { source_type: "register-vendor", resolved_link: `https://records.example.test${f.owner.registrations[0].uri}` } }));
const crowdShape = (own) => ({ floors: { in_class_identical_or_near: CROWD.filter((f) => own.includes(f.ordinal)).map((f) => ({ record_id: f.owner.registrations[0].uri, mark_text: f.mark, owner_name: f.owner.name, tier: "identical" })) } });

test("a crowd of the client's own mark stays short, and each right keeps its owner, rating, record and place on the page and in the markdown", () => {
  for (const product of ["global-preliminary-search", "multi-country-focus-search"]) {
    const depth = depthFor({ product }), P = runDir(CROWD);
    try {
      writeFileSync(P.bandShape, JSON.stringify(crowdShape([3, 4, 5, 6, 7])));
      assert.deepEqual(keepFloorsWrittenUpInFull(P, P.runDir, depth), []);
      const plan = planWriteUps(CROWD, depth);
      assert.deepEqual(plan.cardOrdinals, [1, 2], `${product}: the two the writer wrote up, the serious competitor among them, and no other`);
      for (const o of plan.cardOrdinals) writeFileSync(P.reportCard(String(o)), "### Full detail\n\n- **Use.** Invented.\n");
      writeShortEntries(P, plan.entrySingles);
      assembleReportMd(P, CROWD, plan.assembledOrdinals, { grouped: plan.groupedMembers, byRight: plan.byRight });
      const md = readFileSync(P.report, "utf8");
      const html = renderHtml(parseReport(P.report), structuredClone(CROWD), [], { runId: "crowd", framework: FRAMEWORK });
      for (const f of CROWD) {
        // Each right's own part of the markdown: its card or entry, or its line in the grouped section.
        const own = md.split(/^(?=## )/m).find((c) => c.includes(`\n- ord: ${f.ordinal}\n`)) ?? md.split("\n").find((l) => l.startsWith(`- **#${f.ordinal} `)) ?? "";
        const at = html.indexOf(`id="c${f.ordinal}"`), card = html.slice(at, html.indexOf('id="c', at + 5) < 0 ? undefined : html.indexOf('id="c', at + 5));
        assert.ok(at > 0, `${product} ${f.ordinal}: not on the page`);
        for (const [what, text] of [["owner", f.owner.name], ["mark", f.mark], ["conclusion", f.net], ["rating", f.band], ["source", f.source.resolved_link]]) {
          assert.ok(card.toLowerCase().includes(text.toLowerCase()), `${product} ${f.ordinal}: the page lost its ${what}`);
          if (f.write_up === "grouped") assert.ok(own.toLowerCase().includes(text.toLowerCase()), `${product} ${f.ordinal}: the markdown lost its ${what}`);
        }
      }
      // One order on both: by rating, then the writer's. The markdown's grouped section follows its cards.
      const cards = [...html.matchAll(/<div class="card[^"]*" id="c(\d+)"/g)].map((m) => Number(m[1]));
      assert.deepEqual(cards, [1, 2, 3, 4, 5, 6, 7], product);
      assert.deepEqual(mdCardOrder(md), cards.filter((o) => plan.assembledOrdinals.includes(o)), product);
      // For review only: every such right left short, with the ones rated medium or higher marked, another script included.
      assert.deepEqual(identicalLeftAsEntry(crowdShape([3, 4, 5, 6, 7]), CROWD, plan.entryOrdinals, FRAMEWORK).map((r) => [r.ordinal, r.material]),
        [[3, true], [4, false], [5, false], [6, false], [7, false]]);
    } finally { rmSync(P.runDir, { recursive: true, force: true }); }
  }
});

test("the review list names the right that is the record, never another owner's use of the same word", () => {
  const web = { ordinal: 8, mark: "EMBERLOCK RIFT", band: "Moderate", write_up: "grouped", owner: { name: "Orvane Podcast", registrations: [] } };
  assert.deepEqual(identicalLeftAsEntry(crowdShape([3]), [...CROWD, web], [3, 5, 8], FRAMEWORK).map((r) => r.ordinal), [3]);
  assert.deepEqual(identicalLeftAsEntry(null, CROWD, [3], FRAMEWORK), [], "no band shape: nothing to list");
});

test("on paper every conflict left short keeps its rated line: the index prints whole, on a graded report that has one, and nowhere else", () => {
  const P = runDir(CROWD);
  try {
    const plan = planWriteUps(CROWD, WORLDWIDE);
    writeShortEntries(P, plan.entrySingles); assembleReportMd(P, CROWD, plan.assembledOrdinals, { grouped: plan.groupedMembers, byRight: plan.byRight });
    const html = (findings, gradedWriteUps) => renderHtml(parseReport(P.report), structuredClone(findings), [], { runId: "paper", framework: FRAMEWORK, ...(gradedWriteUps == null ? {} : { gradedWriteUps }) });
    const opens = /'beforeprint',function\(\)\{document\.querySelectorAll\('details\.rrow'\)/, graded = html(CROWD, true);
    assert.match(graded, opens);
    // The index holds a line for each: its mark, its owner and its rating. A right in several countries is one line.
    const rows = [...graded.matchAll(/<a class="keyrow"[\s\S]*?<\/a>/g)].map((m) => m[0]);
    for (const f of CROWD) assert.ok(rows.some((r) => r.includes(`>${f.ordinal}</span>`) && r.includes(f.mark) && r.includes(f.owner.name) && r.includes(f.band)), `${f.ordinal} has no line in the index`);
    assert.doesNotMatch(html(CROWD, false), opens, "a product that writes every finding in full prints as it did");
    assert.equal(html(CROWD, false), html(CROWD, null), "a run with no frozen policy reads the same");
    assert.doesNotMatch(html(CROWD.map((f) => ({ ...f, write_up: "full" })), true), opens, "nothing left short: nothing to add to the paper");
  } finally { rmSync(P.runDir, { recursive: true, force: true }); }
});

test("on paper a conflict left short names its own source: its register numbers as the card gives them, or its web page, and a written-up one is unchanged", () => {
  const P = runDir(CROWD);
  try {
    const right = (n, over) => ({ ...CROWD.find((f) => f.write_up === "grouped"), ordinal: n, mark: `QUILLMERE ${n}`, ...over });
    const regs = (n) => Array.from({ length: n }, (_, i) => ({ uri: `/mark/gb/invented-${i + 1}`, classes: ["9"] }));
    const register = { source_type: "register-vendor", resolved_link: "" };
    const findings = [
      right(1, { write_up: "full", owner: { name: "Osmer Vale", registrations: regs(1) }, source: register }),
      right(2, { owner: { name: "Tarn Fields", registrations: regs(2) }, source: register }),
      right(3, { owner: { name: "Yelden Oy", registrations: regs(9) }, source: register }),
      right(4, { owner: { name: "Orvane Podcast", registrations: [] }, source: { source_type: "common-law-web", resolved_link: "https://www.podcast.example.test/show" } }),
      right(5, { owner: { name: "Dorne Kits", registrations: [{ uri: "/mark/eu/018000001", classes: ["9"] }] }, source: { source_type: "register-vendor", resolved_link: "https://records.example.test/mark/eu/018000001" } }),
    ];
    // An office number with a page, one without, and records the run never fetched, which the card cites by their address.
    const recordLinks = new Map([["/mark/gb/invented-1", { office: "gb", label: "GB 3000001", href: "https://office.example.test/3000001" }], ["/mark/gb/invented-2", { office: "gb", label: "GB 3000002", href: null, reason: "no-page" }]]);
    writeShortEntries(P, []); assembleReportMd(P, CROWD, [], { grouped: [], byRight: true });
    const html = (over = {}) => renderHtml(parseReport(P.report), structuredClone(findings), [], { runId: "paper", framework: FRAMEWORK, gradedWriteUps: true, recordLinks, ...over });
    const page = html(), after = (n) => page.match(new RegExp(`<a class="keyrow"[^>]*><span class="kn"[^>]*>${n}</span>[\\s\\S]*?</a>(<div class="ksrc">[\\s\\S]*?</div>)?`))?.[1] ?? null;
    assert.equal(after(1), null, "its card prints whole, record and all");
    const record = { uri: "/mark/gb/invented-1", office: "gb", applicationNumber: "3000001", registrationNumber: "7770001" };
    assert.match(html({ recordsByUri: new Map([["/mark/gb/invented-1", record]]) }).match(/<div class="ksrc">[\s\S]*?<\/div>/)[0], />GB 7770001<\/a>/, "the registration number, as the card's own row shows it");
    assert.match(shortEntryBody(findings[3]), /^- Source: https:\/\/www\.podcast\.example\.test\/show$/m); assert.match(memberLine(findings[3]), / · https:\/\/www\.podcast\.example\.test\/show$/);
    assert.equal(after(2), '<div class="ksrc"><a href="https://office.example.test/3000001" target="_blank" rel="noopener noreferrer">GB 3000001</a> \u00b7 GB 3000002</div>');
    assert.equal((after(3).match(/ \u00b7 /g) ?? []).length, 8, "eight numbers, then the line for the rest"); assert.match(after(3), /\/mark\/gb\/invented-8 \u00b7 All 9 in the audit workbook<\/div>$/);
    assert.equal(after(4), '<div class="ksrc"><a href="https://www.podcast.example.test/show" target="_blank" rel="noopener noreferrer">podcast.example.test</a></div>');
    assert.match(html({ recordLinks: undefined }), /<div class="ksrc"><a href="https:\/\/records\.example\.test\/mark\/eu\/018000001"[^>]*>\/mark\/eu\/018000001<\/a><\/div>/, "a register with pages of its own is linked as the card links it");
    assert.match(page, /\.ksrc\{display:none\}@media print\{[^<]*\.ksrc\{display:block/, "on paper only");
    assert.match(page, /@media print\{[^<]*\.keyrow\{break-inside:avoid\}\.ksrc\{display:block;break-before:avoid;break-inside:avoid;/, "an entry and its source line stay on one page");
    assert.doesNotMatch(html({ gradedWriteUps: false }), /ksrc/, "a product that writes every finding in full prints as it did");
  } finally { rmSync(P.runDir, { recursive: true, force: true }); }
});
