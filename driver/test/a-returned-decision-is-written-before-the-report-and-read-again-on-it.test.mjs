// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier full — the one correction for a review's returned decisions, pure and end to end on the mock pipeline, with invented names
//
// A RETURNED DECISION IS WRITTEN BEFORE THE REPORT, AND READ AGAIN ON IT.
//
// Measured in testing, 2026-12-29: the recheck after the correction returned concerns, they were decided again after the
// writer's last pass, and the report was built from a writer that had not been handed them. The delivery check then ran
// the writer again whole and the whole review again, and that review returned concerns no pass was left to answer: the
// assessment was stated not completed. Now the recheck's decisions go to the writer in one correction before the report
// is built. A decision merely restated needs no pass; one that moved only in its band is carried by its band; one whose
// structured basis moved beyond its band has its touched findings read by the one review of a repair, whose one
// correction is terminal. A correction that did not carry its decisions leaves them owed to the writer, as before.
//
// The correction after the review of a repair is terminal: nothing reviews it. What it was handed and did not carry, a
// decision that moved beyond its band whose finding came back unchanged, and a change outside its scope its note does
// not name each end the assessment not completed. Every decision a correction was handed is read again on the findings
// the report publishes, and a writer repair that was not handed a decision the writer owes leaves it owed.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pinEnv, envFrom } from "../../shared/env-aliases.mjs";
import { driverDir } from "../../shared/driver-dir.mjs";
import { basisMoves, changedOutsideScope, coveredFindingLabels, decisionsNotWritten, deliveredThrough, movedBeyondBand, movedLine, noteNamesFinding,
  printsBefore, restated, untouchedAgainst } from "../returned-decisions.mjs";
import { DECIDED_BANDS, DECIDED_BANDS_CARRIED, DECIDED_MOVED, KNOCK_ON_DECIDED, repairFollowup } from "../repair-composers.mjs";
import { REGISTER_STEPS, RESTATED_STEPS } from "./mock-stage-fixtures.mjs";

// ── PURE: WHAT COUNTS AS A DECISION NOT WRITTEN ──────────────────────────────────────────────────────────────────────
const RECORD = { concerns: [
  { concernKey: "owner:velmora", decision: { outcome: "finding", band: "High", for: [] }, evidence: { records: [{ id: "r1", uri: "/mark/zz/vel-0001" }] } },
  { concernKey: "owner:zorvex", decision: { outcome: "set-aside" }, evidence: { records: [{ id: "r2", uri: "/mark/zz/zor-0001" }] } },
  { concernKey: "owner:kestrel", decision: { outcome: "joined", into: "owner:velmora" }, evidence: { records: [{ id: "r3", uri: "/mark/zz/kes-0001" }] } },
  { concernKey: "owner:quillon", decision: { outcome: "finding", band: "Low", for: [] }, evidence: { records: [{ id: "r4", uri: "/mark/zz/qui-0001" }] } },
] };
const finding = (ordinal, key, band, more = {}) => ({ ordinal, mark: "VELMORA", ...(key ? { concern_key: key } : {}), band,
  owner: { name: "Invented Holder", registrations: [] }, ...more });
const kinds = (out) => out.map((c) => `${c.concernKey}:${c.kind}`).sort();

test("a decision carried, a withdrawn finding and a joined concern read as written; a missing citation is not a contradiction", () => {
  const doc = { findings: [finding(1, "owner:velmora", "High"), finding(2, "owner:zorvex", "Medium", { disposition: "withdrawn" }), finding(3, "owner:quillon", "Low")] };
  assert.deepEqual(decisionsNotWritten(RECORD, doc, ["owner:velmora", "owner:zorvex", "owner:kestrel"]), []);
  assert.deepEqual([...deliveredThrough(RECORD, ["owner:kestrel"])].sort(), ["owner:kestrel", "owner:velmora"]);
});

test("a wrong band, a missing decided finding and a set-aside still published are each a decision not written", () => {
  assert.deepEqual(kinds(decisionsNotWritten(RECORD, { findings: [finding(1, "owner:velmora", "Medium")] }, ["owner:velmora"])), ["owner:velmora:band-changed"]);
  assert.deepEqual(kinds(decisionsNotWritten(RECORD, { findings: [finding(3, "owner:quillon", "Low")] }, ["owner:velmora"])), ["owner:velmora:finding-missing"]);
  assert.deepEqual(kinds(decisionsNotWritten(RECORD, { findings: [finding(1, "owner:velmora", "High"), finding(2, "owner:zorvex", "Low")] }, ["owner:zorvex"])), ["owner:zorvex:set-aside-delivered"]);
  // A concern no correction was handed is not read: no blanket gate on the writer's notices.
  assert.deepEqual(decisionsNotWritten(RECORD, { findings: [finding(1, "owner:velmora", "High"), finding(3, "owner:quillon", "High")] }, ["owner:velmora"]), []);
});

test("a finding left without its concern's key is read by its evidence, band included", () => {
  const keyless = (band) => finding(1, null, band, { owner: { name: "Invented Holder", registrations: [{ uri: "/mark/zz/vel-0001" }] } });
  assert.deepEqual(decisionsNotWritten(RECORD, { findings: [keyless("High")] }, ["owner:velmora"]), []);
  assert.deepEqual(kinds(decisionsNotWritten(RECORD, { findings: [keyless("Low")] }, ["owner:velmora"])), ["owner:velmora:band-changed"]);
});

test("a correction stays in scope on its concerns' findings, the four answers and the narrative, and nowhere else", () => {
  const call = (findings, extra = {}) => ({ findings: { schema_version: 5, findings, coverage: [{ area: "register / EU", state: "covered", note: "read" }], actions: [], ...extra },
    narrative: { verdict: "One live registration conditions reliance." } });
  const before = call([finding(1, "owner:velmora", "Medium"), finding(3, "owner:quillon", "Low")]);
  const inScope = call([finding(1, "owner:velmora", "High"), finding(3, "owner:quillon", "Low")], { four_answers: { registrability: { read: "x", token: "registrable" } } });
  inScope.narrative = { verdict: "One live registration for the same goods conditions reliance." };
  assert.deepEqual(changedOutsideScope(before, inScope, RECORD, ["owner:velmora"]), []);
  const otherFinding = call([finding(1, "owner:velmora", "High"), finding(3, "owner:quillon", "Medium")]);
  assert.deepEqual(changedOutsideScope(before, otherFinding, RECORD, ["owner:velmora"]), ["finding 3"]);
  const otherLine = call([finding(1, "owner:velmora", "High"), finding(3, "owner:quillon", "Low")]);
  otherLine.findings.coverage = [{ area: "register / EU", state: "covered", note: "read again" }];
  assert.deepEqual(changedOutsideScope(before, otherLine, RECORD, ["owner:velmora"]), ['the coverage line "register / EU"']);
});

// ── PURE: WHAT MOVED IN A DECISION, AND WHAT A CORRECTION MAY CHANGE ─────────────────────────────────────────────────
const DECIDED = { outcome: "finding", band: "High", changesAdvice: { value: true, why: "it meets the goods" }, reasons: "first reasons",
  grounds: [{ input: "Prior Use", value: "strong", items: ["r1"], shows: "a sale", position: "none", sameGoods: false }], for: ["r1", "r2"] };
const AGAIN = (d) => ({ concerns: [{ concernKey: "owner:velmora", decision: d, evidence: { records: [{ id: "r1", uri: "/mark/zz/vel-0001" }] } }],
  history: [{ concernKey: "owner:velmora", decision: DECIDED, returnedWith: "an invented question" }] });

test("what moved is read from the structured fields the writer is shown, never from rewording alone", () => {
  const reworded = { ...DECIDED, reasons: "the same decision in other words", changesAdvice: { value: true, why: "other words" }, grounds: [{ ...DECIDED.grounds[0], shows: "other words" }] };
  assert.deepEqual(basisMoves(DECIDED, reworded), []);
  assert.equal(restated(AGAIN(reworded), "owner:velmora"), true);
  assert.equal(movedLine(AGAIN(reworded), AGAIN(reworded).concerns[0]), "  moved since the decision your finding was written from: its wording only");
  const moved = { ...DECIDED, band: "Manageable", changesAdvice: { value: false, why: "x" }, grounds: [{ ...DECIDED.grounds[0], items: ["r1", "r12"] }] };
  assert.equal(movedLine(AGAIN(moved), AGAIN(moved).concerns[0]),
    "  moved since the decision your finding was written from: band High → Manageable; Prior Use cited items: added r12; changes the advice: yes → no");
  assert.equal(movedBeyondBand(DECIDED, { ...DECIDED, band: "Low" }), false, "a band alone is carried by the band");
  assert.equal(movedBeyondBand(DECIDED, moved), true);
  assert.equal(movedLine(AGAIN(DECIDED), AGAIN(DECIDED).concerns[0]), "", "nothing moved, nothing said");
});

test("a finding of a decision that moved beyond its band must come back changed in more than its band", () => {
  const moved = { ...DECIDED, against: ["r2"], for: ["r1"] };
  const rec = AGAIN(moved);
  const f = { ordinal: 1, concern_key: "owner:velmora", band: "High", legal_position: "as first written" };
  const prints = printsBefore(rec, { findings: { findings: [f] } }, ["owner:velmora"]);
  assert.deepEqual(Object.keys(prints), ["owner:velmora"]);
  assert.equal(untouchedAgainst(rec, prints, [{ ...f, band: "Low" }]).length, 1, "a band changed alone is still unchanged");
  assert.deepEqual(untouchedAgainst(rec, prints, [{ ...f, legal_position: "now weighs r2 against" }]), []);
  assert.deepEqual(printsBefore(AGAIN({ ...DECIDED, reasons: "reworded" }), { findings: { findings: [f] } }, ["owner:velmora"]), {}, "a reworded decision asks no change");
});

test("a finding without its key is named and scoped by its one evidence match, never by a guess", () => {
  const keyless = { ordinal: 2, band: "High", owner: { name: "Invented Holder", registrations: [{ uri: "/mark/zz/vel-0001" }] } };
  assert.deepEqual(coveredFindingLabels(RECORD, { findings: [keyless] }, ["owner:velmora"]), ["finding 2"]);
  const twice = { concerns: [...RECORD.concerns, { concernKey: "owner:velmora two", decision: { outcome: "finding", band: "High" }, evidence: { records: [{ id: "r9", uri: "/mark/zz/vel-0001" }] } }] };
  assert.deepEqual(coveredFindingLabels(twice, { findings: [keyless] }, ["owner:velmora"]), [], "an ambiguous match names nothing");
});

test("the correction after a review of a repair may change what its flags and its note name, and an action of an item", () => {
  const call = (findings, actions = []) => ({ findings: { schema_version: 5, findings, coverage: [], actions }, narrative: {} });
  const a = finding(1, "owner:velmora", "High"), b = finding(3, "owner:quillon", "Low");
  const step = (ordinals, text) => ({ id: "1", kind: "condition", text, ordinals });
  const before = call([a, b], [step([1], "check the register")]);
  const changedB = { ...b, legal_position: "changed" };
  assert.deepEqual(changedOutsideScope(before, call([a, changedB], [step([1], "check the register")]), RECORD, ["owner:velmora"]), ["finding 3"]);
  assert.deepEqual(changedOutsideScope(before, call([a, changedB], [step([1], "check the register")]), RECORD, ["owner:velmora"], { note: "finding 3 changed too: the decision required it" }), []);
  assert.equal(noteNamesFinding("item 3 changed, QUILLON too", b), false, "only \"finding N\" names a finding");
  assert.deepEqual(changedOutsideScope(before, call([a, changedB], [step([1], "check the register")]), RECORD, ["owner:velmora"], { flagged: { ordinals: [3], labels: [] } }), []);
  assert.deepEqual(changedOutsideScope(before, call([a, b], [step([1], "confirm the register")]), RECORD, ["owner:velmora"]), [], "an action of a handed finding is in scope");
  assert.deepEqual(changedOutsideScope(before, call([a, b], [step([3], "check the register")]), RECORD, ["owner:velmora"]).length, 1, "an action moved to another finding is not");
  assert.deepEqual(changedOutsideScope(before, call([a, { ...b, disposition: "withdrawn", withdrawn_reason: "x" }], [step([1], "check the register")]), RECORD, ["owner:velmora"]), [],
    "a finding withdrawn from the reader's page is not read");
});

test("design's lines for a correction handed decisions: what moved, and a knock-on named as finding N", () => {
  const m = repairFollowup("synthesis:recheck-returns", { narrative: "n.md", findings: "f.json", items: ["finding 2"] });
  assert.ok(m.includes(DECIDED_MOVED) && m.includes(KNOCK_ON_DECIDED));
  assert.ok(m.indexOf(DECIDED_BANDS_CARRIED) < m.indexOf(DECIDED_MOVED), "the moved line follows the band line");
  const read = repairFollowup("synthesis:recheck-returns", { narrative: "n.md", findings: "f.json", items: ["finding 2"], read: true });
  assert.ok(!read.includes("Nothing reviews this pass again") && read.includes("Carry each decision into BOTH deliverables. The driver checks that each finding below carries its decision."));
  const post = (decided) => repairFollowup("synthesis:post-repair-corrective", { narrative: "n.md", findings: "f.json", items: ["finding 1"], renumbered: false, worklist: "", review: "r", decided });
  assert.ok(post(true).includes(DECIDED_MOVED) && post(true).includes(KNOCK_ON_DECIDED));
  assert.ok(!post(false).includes(DECIDED_MOVED) && !post(false).includes(KNOCK_ON_DECIDED));
  const first = repairFollowup("synthesis:corrective", { narrative: "n.md", findings: "f.json", scope: { scoped: true, ordinals: [1] }, worklist: "", review: "r", decided: true });
  assert.ok(first.includes(DECIDED_MOVED) && first.includes(KNOCK_ON_DECIDED));
});

// ── THE MESSAGES: DESIGN'S WORDING (2026-12-29) ──────────────────────────────────────────────────────────────────────
const OPENING_TAIL = "After your correction, the independent review read the record again and returned the concerns below to the decision, and each has been decided again. Carry each decision into BOTH deliverables. Nothing reviews this pass again; the driver checks that each finding below carries its decision.";
test("the correction for the recheck's returns opens on its own words, carries decided bands, and names the items its decisions cover", () => {
  const m = repairFollowup("synthesis:recheck-returns", { narrative: "narrative.md", findings: "findings.json", items: ["finding 2"] });
  assert.ok(m.startsWith("This is a fresh session: your earlier synthesis is not in your context, and you do NOT redo it from scratch. The driver holds the record it last accepted from you; your earlier work is in narrative.md and findings.json — open them for the items named below — and your inputs are listed below. "));
  assert.ok(m.includes(OPENING_TAIL));
  assert.ok(m.includes(DECIDED_BANDS_CARRIED) && !m.includes(DECIDED_BANDS));
  assert.ok(m.includes("THE DECISIONS BELOW NAME THESE ITEMS: finding 2. Change only those items and the narrative passages that discuss them. Everything else in the record stays as the driver last accepted it from you."));
  assert.ok(!m.includes("The reviewer's flags, verbatim:"), "the pass carries no flags");
});

test("a correction handed decisions taken again carries the band line for them; one with flags alone keeps the old line", () => {
  const post = (decided) => repairFollowup("synthesis:post-repair-corrective", { narrative: "n.md", findings: "f.json", items: ["finding 1"], renumbered: false, worklist: "", review: "r", decided });
  assert.ok(post(true).includes(DECIDED_BANDS_CARRIED) && !post(true).includes(DECIDED_BANDS));
  assert.ok(post(true).includes("THE FLAGS AND THE DECISIONS BELOW NAME THESE ITEMS: finding 1. Change only those items and the narrative passages that discuss them."));
  assert.ok(post(false).includes(DECIDED_BANDS) && post(false).includes("THE FLAGS NAME THESE ITEMS: finding 1. Change only the items the flags are about"));
  const first = (decided) => repairFollowup("synthesis:corrective", { narrative: "n.md", findings: "f.json", scope: null, worklist: "", review: "r", decided });
  assert.ok(first(true).includes(DECIDED_BANDS_CARRIED) && !first(true).includes(DECIDED_BANDS));
  assert.ok(first(false).includes(DECIDED_BANDS));
});

// ── END TO END ON THE MOCK PIPELINE ──────────────────────────────────────────────────────────────────────────────────
const TEMP_DIRS = [];
after(() => { for (const d of TEMP_DIRS) rmSync(d, { recursive: true, force: true }); });
const HERE = dirname(fileURLToPath(import.meta.url));
pinEnv(process.env, "CLEAROTRON_REPORTS_URL", envFrom(process.env, "CLEAROTRON_REPORTS_URL") || "https://trademark.test");
process.env.CORSEARCH_SESSION_KEY ||= "test-offline";
process.env.PERPLEXITY_API_KEY ||= "test-offline";
process.env.CLEAROTRON_PLAN_DISPATCH ||= "off";
process.env.CLEAROTRON_BAND_TRUTH_GATE ||= "0";
process.env.CLEAROTRON_REGISTER_GAP_CLAMP ||= "0";
process.env.CLEAROTRON_SATPROBE_CODESIDE ||= "0";
const JOB = { id: "test-job", msgId: "<test@x>", forwarder: "requester", forwarderDomain: "example.com",
  ref: "TMP8442", markName: "PROJECT NOVAPULSE", classes: [9, 41], provider: "corsearch", product: "full-country-search" };
const ENGINES = {
  claude: { CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: join(HERE, "mock-claude.mjs") },
  codex: { CLEAROTRON_AI: "openai-agent", CLEAROTRON_CODEX_PATH: join(HERE, "mock-codex.mjs"), CLEAROTRON_AI_BILLING: "api-key", CODEX_API_KEY: "sk-codex-dummy" },
};
const KNOBS = ["MOCK_VERDICT", "MOCK_SKEPTIC", "MOCK_FINDINGS_N", "MOCK_CONCERN_RETURN", "MOCK_REDECIDED_BAND", "MOCK_WRITER_KEYS", "MOCK_RETURN_WRITE",
  "MOCK_ACTIONS", "MOCK_ACTIONS_REPAIR", "MOCK_POST_REPAIR_FLAGS", "MOCK_FAIL_STAGE", "MOCK_REDECIDED_REASONS", "MOCK_REDECIDED_GROUNDS",
  "MOCK_DECISION_SPLIT", "MOCK_SPLIT_OUTCOME", "MOCK_RETURN_NAMES_PASS"];
const ENGINE_KEYS = ["CLEAROTRON_CLAUDE_PATH", "CLEAROTRON_CODEX_PATH", "CLEAROTRON_AI_BILLING", "CODEX_API_KEY"];
const RETURNED = "owner:mystery owner llc";   // the mock's first concern decided a finding: an invented owner
const KEYED = { MOCK_WRITER_KEYS: "1", MOCK_REDECIDED_BAND: "High" };   // the first decision is the scale's top band, the new one High
const RECHECK = { MOCK_VERDICT: "CONDITIONAL", MOCK_CONCERN_RETURN: "recheck", ...KEYED };
const STEPS = { MOCK_VERDICT: "CONDITIONAL", MOCK_ACTIONS: "both-faults", MOCK_ACTIONS_REPAIR: "restate", ...KEYED };

async function once(engine, knobs, root, codename) {
  for (const k of [...KNOBS, ...ENGINE_KEYS]) delete process.env[k];
  for (const [k, v] of Object.entries({ ...ENGINES[engine], CLEAROTRON_WORK_DIR: root, CLEAROTRON_REPORTS_DIR: join(root, "pool"),
    CLEAROTRON_MAX_RETRIES: "0", CLEAROTRON_RECOVERY_MAX: "0", MOCK_SKEPTIC: "no flags surfaced", MOCK_FINDINGS_N: "2", ...knobs })) pinEnv(process.env, k, v);
  const { pipeline } = await import(`../pipeline.mjs?bust=${Math.random()}`);
  return pipeline({ ...JOB }, codename ? { codename } : {});
}
// A part not completed parks once; the resumed pass, with the same knobs, delivers what the run holds.
async function deliver(engine, knobs) {
  const root = mkdtempSync(join(tmpdir(), "clearotron-returned-written-"));
  TEMP_DIRS.push(root);
  const first = await once(engine, knobs, root, null);
  const res = first.postponed ? await once(engine, knobs, root, first.codename) : first;
  const events = readFileSync(driverDir(res.runDir, "run.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const cut = events.findIndex((e, i) => i > 0 && e.event === "start" && e.resume === true);
  const pass = cut < 0 ? events : events.slice(0, cut);
  const { runId } = JSON.parse(readFileSync(join(res.runDir, "status.json"), "utf8"));
  const data = (() => { try { return JSON.parse(readFileSync(join(root, "pool", runId, "report-data.json"), "utf8")); } catch { return null; } })();
  const decided = JSON.parse(readFileSync(join(res.runDir, "concern-record.json"), "utf8")).concerns.find((c) => c.concernKey === RETURNED)?.decision ?? null;
  return {
    res, parked: Boolean(first.postponed), pass,
    notCompleted: existsSync(driverDir(res.runDir, "not-completed", "assessment.json")),
    // The keyed writer writes a finding for each decided concern alone, and on these runs the returned concern is the one.
    published: (data?.findings ?? []).map((f) => f.band ?? f.risk?.band),
    decided,
    carried: pass.filter((e) => e.event === "returned-decisions-correction"),
    stages: pass.filter((e) => e.event === "stage").map((e) => `${e.stage}:${e.trigger}`),
    staleRepair: pass.filter((e) => e.event === "delivery-stale-repair").flatMap((e) => e.stages),
    keptOwed: pass.filter((e) => e.event === "writer-decisions-kept-owed").length,
    notWritten: pass.filter((e) => e.event === "concern-return-not-written"),
    ncReason: (() => { try { return JSON.parse(readFileSync(driverDir(res.runDir, "not-completed", "assessment.json"), "utf8")).reason; } catch { return null; } })(),
    restatedRow: pass.some((e) => e.event === "returned-decisions-restated"),
    // The writer and review dispatches over every pass, a resume's included.
    allStages: events.filter((e) => e.event === "stage" && /^(synthesis|narrative-refutation)$/.test(e.stage)).map((e) => `${e.stage}:${e.trigger}`),
    writerMessage: (opening) => readdirSync(driverDir(res.runDir)).filter((f) => f.startsWith("synthesis.attempt") && f.includes(".dispatch.txt"))
      .map((f) => readFileSync(driverDir(res.runDir, f), "utf8")).find((m) => m.includes(opening)) ?? null,
  };
}
const ends = (d, trigger) => d.carried.filter((e) => e.trigger === trigger).map((e) => e.end ?? (e.carried ? "carried" : "not carried"));
// What ran after the recheck, and after the terminal correction: nothing may review that correction.
const afterRecheck = (d) => d.allStages.slice(d.allStages.indexOf("narrative-refutation:verdict-recheck") + 1);
const reviewsAfterTerminal = (d) => { const at = d.allStages.indexOf("synthesis:post-repair-corrective"); return at < 0 ? [] : d.allStages.slice(at + 1).filter((x) => x.startsWith("narrative-refutation:")); };
const SAME = { MOCK_WRITER_KEYS: "1" };   // a re-decision on the same band: the scale's top, as first decided
const REWORDED = { MOCK_REDECIDED_REASONS: "mock: decided again on the question the review returned, on the goods it named" };
const MOVED = { MOCK_REDECIDED_GROUNDS: "moved" };   // the re-decision weighs the concern's last item against it
const TWO = { MOCK_DECISION_SPLIT: "owner:mock second filing", MOCK_SPLIT_OUTCOME: "finding" };   // a second decided finding
const SAMEBAND = { ...RECHECK, MOCK_REDECIDED_BAND: "" }, STEPSSAME = { ...STEPS, MOCK_REDECIDED_BAND: "" };

for (const engine of Object.keys(ENGINES)) {
  // ── THE RECHECK ROUTE ──
  test(`${engine}: the recheck's returned decision is written before the report, and no review runs after it`, async () => {
    const d = await deliver(engine, { ...RECHECK, MOCK_CONCERN_RETURN: "recheck,late", MOCK_RETURN_WRITE: "carry" });
    assert.deepEqual(ends(d, "recheck-returns"), ["settled"]);
    assert.ok(d.writerMessage(OPENING_TAIL)?.includes(`[${RETURNED}]`), "the correction was not handed the decision in its own words");
    assert.deepEqual(afterRecheck(d), ["synthesis:recheck-returns"], "a writer or review ran after the correction");
    assert.deepEqual([d.decided?.band, d.published, d.notCompleted], ["High", ["High"], false]);
  });

  test(`${engine}: a decision restated, or only reworded, needs no writer pass and keeps its finding`, async () => {
    for (const knobs of [{}, REWORDED]) {
      const d = await deliver(engine, { ...SAMEBAND, ...SAME, ...knobs });
      assert.ok(d.restatedRow, "the restated decision was not recognised");
      assert.deepEqual(afterRecheck(d), [], "a writer or review ran for a decision that did not move");
      assert.deepEqual([d.published, d.notCompleted], [["Very High"], false]);
    }
  });

  test(`${engine}: a decision whose basis moved, with its finding updated, has that finding read by the one review of a repair`, async () => {
    const d = await deliver(engine, { ...SAMEBAND, ...SAME, ...MOVED, MOCK_RETURN_WRITE: "update" });
    assert.deepEqual(ends(d, "recheck-returns"), ["review-of-repair"]);
    // The writer was handed what moved, and told to change the finding for it.
    const m = d.writerMessage(DECIDED_MOVED);
    assert.match(m ?? "", /moved since the decision your finding was written from: for: removed r\d+; against: added r\d+/);
    assert.deepEqual(afterRecheck(d), ["synthesis:recheck-returns", "narrative-refutation:post-repair-review"], "not one review of a repair, or more after it");
    assert.deepEqual([d.published, d.notCompleted], [["Very High"], false]);
  });

  test(`${engine}: a decision whose basis moved, with its finding sent back unchanged, stays owed and takes the existing recovery`, async () => {
    const d = await deliver(engine, { ...SAMEBAND, ...SAME, ...MOVED, MOCK_RETURN_WRITE: "carry" });
    assert.deepEqual(ends(d, "recheck-returns"), ["owed"]);
    assert.ok(d.carried[0].untouched?.length, "the unchanged finding was not named");
    assert.ok(d.staleRepair.includes("synthesis"), "the owed decision was not handed to the writer at delivery");
  });

  // An owed review of a repair decides what it returns even where it reads the whole record, and a return its decision
  // cannot answer is still the assessment not completed.
  test(`${engine}: an owed review that reads the whole record decides its return; one its decision cannot answer ends not completed`, async () => {
    const d = await deliver(engine, { ...RECHECK, MOCK_CONCERN_RETURN: "recheck,late", MOCK_RETURN_WRITE: "nothing" });
    assert.deepEqual(afterRecheck(d), ["synthesis:recheck-returns", "synthesis:stale-repair", "narrative-refutation:stale-repair", "synthesis:post-repair-corrective"],
      "not the writer's run, one review of a repair and its one correction");
    assert.ok(d.pass.some((e) => e.event === "concerns-redecided-after-repair-review"), "the whole review's return was not decided");
    assert.deepEqual([d.notCompleted, d.decided?.band, d.published], [false, "High", ["High"]]);
    assert.deepEqual(reviewsAfterTerminal(d), []);
    const cannot = await deliver(engine, { ...RECHECK, MOCK_CONCERN_RETURN: "recheck,late", MOCK_RETURN_WRITE: "nothing",
      MOCK_RETURN_NAMES_PASS: "1", MOCK_FAIL_STAGE: "THIS PASS: the review returned&&[late review]" });
    assert.deepEqual([cannot.parked, cannot.notCompleted, cannot.published, cannot.res.verdict], [true, true, [], null]);
    assert.equal(cannot.decided, null, "a decision was stood behind a return nothing answered");
  });

  test(`${engine}: a correction for the recheck's returns that writes nothing or keeps the old band leaves the decision owed`, async () => {
    for (const mode of ["nothing", "old-band"]) {
      const d = await deliver(engine, { ...RECHECK, MOCK_RETURN_WRITE: mode });
      assert.deepEqual(ends(d, "recheck-returns"), ["owed"], mode);
      assert.equal(d.carried[0].writerKeptOwed, true, mode);
      assert.ok(d.staleRepair.includes("synthesis"), `${mode}: the decision was not handed to the writer at delivery`);
      assert.deepEqual([d.decided?.band, d.published], ["High", ["High"]], mode);
    }
  });

  test(`${engine}: an unrelated change in the correction for the recheck's returns is read by the review of a repair`, async () => {
    const d = await deliver(engine, { ...RECHECK, ...TWO, MOCK_RETURN_WRITE: "stray" });
    assert.deepEqual(ends(d, "recheck-returns"), ["review-of-repair"]);
    assert.ok(d.carried[0].outside.includes("finding 2"));
    assert.deepEqual(afterRecheck(d), ["synthesis:recheck-returns", "narrative-refutation:post-repair-review"]);
    assert.equal(d.notCompleted, false);
  });

  // ── THE ACTION ROUTE: THE TERMINAL CORRECTION ──
  test(`${engine}: on the action route, a returned decision the terminal correction carries is published as decided`, async () => {
    const d = await deliver(engine, { ...STEPS, MOCK_CONCERN_RETURN: "repair", MOCK_RETURN_WRITE: "carry" });
    assert.deepEqual(ends(d, "post-repair-corrective"), ["carried"]);
    assert.deepEqual([d.decided?.band, d.published, d.notCompleted], ["High", ["High"], false]);
    assert.deepEqual(reviewsAfterTerminal(d), []);
  });

  test(`${engine}: on the action route, a terminal correction that writes nothing or keeps the old band ends not completed, with no review after it`, async () => {
    for (const mode of ["nothing", "old-band"]) {
      const d = await deliver(engine, { ...STEPS, MOCK_CONCERN_RETURN: "repair", MOCK_RETURN_WRITE: mode });
      assert.deepEqual(ends(d, "post-repair-corrective"), ["not carried"], mode);
      assert.deepEqual(d.notWritten.map((e) => e.concerns.map((c) => `${c.concern}:${c.kind}`)), [[`${RETURNED}:band-changed`]], mode);
      assert.deepEqual([d.notCompleted, d.published, d.res.verdict], [true, [], null], mode);
      assert.deepEqual(reviewsAfterTerminal(d), [], `${mode}: a review ran after the terminal correction`);
    }
  });

  test(`${engine}: on the action route, a moved basis needs its finding changed; a reworded one does not`, async () => {
    const untouched = await deliver(engine, { ...STEPSSAME, MOCK_CONCERN_RETURN: "repair", ...MOVED, MOCK_RETURN_WRITE: "carry" });
    assert.deepEqual([ends(untouched, "post-repair-corrective"), untouched.ncReason, untouched.published], [["not carried"], "concern_return_not_written:1", []]);
    assert.deepEqual(reviewsAfterTerminal(untouched), []);
    const updated = await deliver(engine, { ...STEPSSAME, MOCK_CONCERN_RETURN: "repair", ...MOVED, MOCK_RETURN_WRITE: "update" });
    assert.deepEqual([ends(updated, "post-repair-corrective"), updated.notCompleted, updated.published], [["carried"], false, ["Very High"]]);
    const reworded = await deliver(engine, { ...STEPSSAME, MOCK_CONCERN_RETURN: "repair", ...REWORDED, MOCK_RETURN_WRITE: "carry" });
    assert.deepEqual([ends(reworded, "post-repair-corrective"), reworded.notCompleted, reworded.published], [["carried"], false, ["Very High"]]);
  });

  test(`${engine}: on the action route, an unrelated change ends not completed; a knock-on named "finding N" passes`, async () => {
    const stray = await deliver(engine, { ...STEPS, MOCK_CONCERN_RETURN: "repair", ...TWO, MOCK_RETURN_WRITE: "stray" });
    assert.ok(stray.carried[0].outside.includes("finding 2"));
    assert.deepEqual([stray.notCompleted, stray.ncReason?.startsWith("terminal_correction_outside_scope:"), stray.published], [true, true, []]);
    assert.deepEqual(reviewsAfterTerminal(stray), [], "a review ran after the terminal correction");
    const named = await deliver(engine, { ...STEPS, MOCK_CONCERN_RETURN: "repair", ...TWO, MOCK_RETURN_WRITE: "knock-on" });
    assert.deepEqual([ends(named, "post-repair-corrective"), named.notCompleted], [["carried"], false]);
  });

  test(`${engine}: on the action route, a flag alone is corrected as before, and the restated steps are delivered`, async () => {
    const flag = JSON.stringify([{ kind: "fact", text: "the action \"1\": the restated step names no ground the finding carries (mock).", lines: ["action:1"] }]);
    const d = await deliver(engine, { ...STEPS, MOCK_POST_REPAIR_FLAGS: flag });
    assert.deepEqual(d.carried, [], "a correction of flags alone was handed decisions");
    assert.ok(d.stages.includes("synthesis:post-repair-corrective"));
    assert.equal(d.notCompleted, false);
    const receipt = JSON.parse(readFileSync(driverDir(d.res.runDir, "predelivery-lint.json"), "utf8"));
    assert.deepEqual(receipt.failures.filter((f) => /^action/.test(f)), []);
    assert.ok(!readFileSync(join(d.res.runDir, "report.md"), "utf8").includes(REGISTER_STEPS["check-the-register"]) && RESTATED_STEPS.length === 2);
  });

  // ── THE COMBINED CASE: step faults at delivery beside a recheck return ──
  // The step faults' repair is the writer's only turn after a decision it has not carried: it leaves the decision owed,
  // and the end is the decided band on the reader's page or the assessment not completed. Where a decision's basis moved,
  // the one review of a repair reads both that correction's change and the step repair's.
  test(`${engine}: a writer's step repair does not hide a decision the writer owes, and one review of a repair reads both changes`, async () => {
    for (const mode of ["nothing", "old-band"]) {
      const owed = await deliver(engine, { ...STEPS, MOCK_CONCERN_RETURN: "recheck", MOCK_RETURN_WRITE: mode });
      assert.equal(owed.keptOwed, 1, `${mode}: the step repair settled the writer on a decision it was not handed`);
      assert.ok(owed.staleRepair.includes("synthesis"), `${mode}: the owed decision was not handed to the writer at delivery`);
      assert.deepEqual([owed.decided?.band, owed.published, owed.notCompleted], ["High", ["High"], false], mode);
    }
    // A late return, by the review after the writer's run on the owed decision: that review is a review of a repair and
    // decides it, and its one correction is the last.
    const late = await deliver(engine, { ...STEPS, MOCK_CONCERN_RETURN: "recheck,late", MOCK_RETURN_WRITE: "nothing" });
    assert.deepEqual([late.notCompleted, late.published], [false, ["High"]], "a late return the review after the writer's run makes");
    assert.deepEqual(reviewsAfterTerminal(late), []);
    const carried = await deliver(engine, { ...STEPS, MOCK_CONCERN_RETURN: "recheck", MOCK_RETURN_WRITE: "carry" });
    assert.deepEqual([carried.keptOwed, ends(carried, "recheck-returns"), carried.published], [0, ["settled"], ["High"]]);
    assert.ok(!carried.staleRepair.includes("synthesis"), "the writer was run again over a decision it had carried");
    const moved = await deliver(engine, { ...STEPSSAME, MOCK_CONCERN_RETURN: "recheck", ...MOVED, MOCK_RETURN_WRITE: "update" });
    assert.deepEqual(ends(moved, "recheck-returns"), ["review-of-repair"]);
    assert.deepEqual(afterRecheck(moved).filter((x) => x.startsWith("narrative-refutation:")), ["narrative-refutation:post-repair-review"], "not one review of a repair");
    assert.deepEqual([moved.notCompleted, moved.published], [false, ["Very High"]]);
  });
}
