// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// What each owner does with its mark, as the run found it: one record shape, four statuses that never read as one
// another, a status taken from the lookup's own record and never from the owner's name, and a block that is data.
// Every owner, mark and host here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OWNER_USE_HEADING, KNOCKOUT_OWNER_USE_HEADING, OWNER_USE_STATUSES, OWNER_USE_ANSWER_CHARS, OWNER_USE_NO_RESULT, OWNER_USE_NOT_CHECKED,
  fromOwnerCheck, knockoutOwnerUse, ownerUseBlock, ownerUseLine, ownerUseRecord, ownerUseDocument,
} from "../owner-use.mjs";

const check = (over = {}) => ({
  mark: "VELMORA", owner: "Quillan Brewing Co", recordIds: ["/mark/us/0001"], query: "What does Quillan Brewing Co sell under VELMORA?",
  preset: "pro-search", service: "research-service", ok: true, source: "https://quillan.example/products", payloadFile: "owner-quillan-0a1b2c.md",
  ts: "2026-12-01T10:00:00Z", ...over,
});

test("the four statuses are the only ones, and an unknown one is refused", () => {
  assert.deepEqual(OWNER_USE_STATUSES, ["found", "not found where looked", "looked, no answer", "no owner check or use check"]);
  assert.equal(OWNER_USE_NOT_CHECKED, OWNER_USE_STATUSES[3]);
  // The heading says what the lines read, and that the run's other research is not read into them.
  assert.equal(OWNER_USE_HEADING, "What each owner does with its mark, from the owner checks asked before rating and the use checks the writer recorded. Each line says whether one of them looked, where, and what it found, with the source. Other research the run holds is not read into these lines.");
  // A Knockout has no writer and no use checks: its heading names only the owner checks.
  assert.equal(KNOCKOUT_OWNER_USE_HEADING, "What each owner does with its mark, from the owner checks asked before rating. Each line says whether one of them looked, where, and what it found, with the source. Other research the run holds is not read into these lines.");
  assert.throws(() => ownerUseRecord({ owner: "Quillan", status: "none" }), /is not a status/);
});

test("a lookup's status is read from its own record: answered, no-result, failed and never sent", () => {
  const found = fromOwnerCheck(check(), "Quillan Brewing Co sells craft beer under VELMORA in bottles and cans.");
  assert.deepEqual([found.status, found.sells, found.sources, found.answer_file], ["found", "Quillan Brewing Co sells craft beer under VELMORA in bottles and cans.", ["https://quillan.example/products"], "research/owner-quillan-0a1b2c.md"]);
  assert.equal(found.where, "web research, research-service, pro-search");
  assert.equal(fromOwnerCheck(check(), OWNER_USE_NO_RESULT).status, "not found where looked");
  assert.equal(fromOwnerCheck(check({ ok: false, payloadFile: null, cause: "timeout" }), null).status, "looked, no answer");
  assert.equal(fromOwnerCheck(check(), null).status, "looked, no answer", "an answer that is not on disk is not an answer");
  const unsent = fromOwnerCheck(check({ ok: false, notRun: true }), null);
  assert.deepEqual([unsent.status, unsent.where], [OWNER_USE_NOT_CHECKED, null], "a lookup never sent searched nothing");
});

test("the status never comes from the owner's name: the same name reads by its lookup alone", () => {
  const telling = { ...check(), owner: "Quillan Beer and Brewing Supplies Ltd" };
  assert.equal(fromOwnerCheck({ ...telling, ok: false }, null).status, "looked, no answer");
  assert.equal(knockoutOwnerUse({ recordsDoc: { marks: [{ name: "VELMORA", records: [{ recordId: "/mark/us/0009", owner: "Quillan Beer and Brewing Supplies Ltd" }] }] }, checksDoc: null, names: ["VELMORA"] })[0].status, OWNER_USE_NOT_CHECKED);
});

test("a Knockout group: every owner of a filing handed, its lookup where made, one record per question", () => {
  const recordsDoc = { marks: [
    { name: "VELMORA", records: [{ recordId: "/mark/us/0001", owner: "Quillan Brewing Co" }, { recordId: "/mark/us/0002", owner: "Orvett Labs" }, { recordId: "/mark/us/0003", owner: "Orvett Labs" }] },
    { name: "VELMORA ONE", records: [{ recordId: "/mark/us/0004", owner: "Quillan Brewing Co" }] },
    { name: "TARSEN", records: [{ recordId: "/mark/us/0099", owner: "Not In This Group" }] },
  ] };
  const checksDoc = { checks: [check(), check({ mark: "VELMORA ONE", recordIds: ["/mark/us/0004"] })] };
  const rs = knockoutOwnerUse({ recordsDoc, checksDoc, names: ["VELMORA", "VELMORA ONE"], answerOf: () => "Quillan sells beer." });
  assert.deepEqual(rs.map((r) => [r.owner, r.status, r.records]), [
    ["Quillan Brewing Co", "found", ["/mark/us/0001"]],
    ["Orvett Labs", OWNER_USE_NOT_CHECKED, ["/mark/us/0002", "/mark/us/0003"]],
  ], "the second name's identical question is one record, and another group's filing is not listed");
});

test("the block: the ruled heading, one line of data per owner, a long answer cut and pointed to", () => {
  assert.equal(ownerUseBlock([]), "", "no owner, no block");
  const long = "Beer. ".repeat(400);
  const block = ownerUseBlock([
    fromOwnerCheck(check(), long),
    ownerUseRecord({ owner: "Orvett Labs", records: ["/mark/us/0002"], status: OWNER_USE_NOT_CHECKED }),
  ]);
  const [heading, first, second] = block.split("\n");
  assert.equal(heading, OWNER_USE_HEADING);
  assert.match(first, /^- Quillan Brewing Co, records \/mark\/us\/0001: found\. the answer, kept whole in research\/owner-quillan-0a1b2c\.md: "Beer\./);
  assert.match(first, /…" \(cut\)\. source /);
  assert.ok(first.length < OWNER_USE_ANSWER_CHARS + 400);
  assert.match(first, /source https:\/\/quillan\.example\/products\. asked of web research, research-service, pro-search; on 2026-12-01T10:00:00Z; the question: "What does Quillan Brewing Co sell under VELMORA\?"$/);
  assert.equal(second, "- Orvett Labs, records /mark/us/0002: no owner check or use check");
  for (const word of ["open to cancellation", "weak", "unenforceable", "Low", "Medium", "High"]) assert.ok(!block.includes(word), `the block reads no conclusion: ${word}`);
});

test("a looked-for owner and a never-looked-for one read apart on their own line", () => {
  const looked = ownerUseLine(fromOwnerCheck(check({ ok: false, payloadFile: null }), null));
  const never = ownerUseLine(ownerUseRecord({ owner: "Quillan Brewing Co", records: ["/mark/us/0001"], status: OWNER_USE_NOT_CHECKED }));
  assert.match(looked, /: looked, no answer\. asked of /);
  assert.match(never, /: no owner check or use check$/);
});

test("the run's record carries the level and a digest of what it holds", () => {
  const doc = ownerUseDocument([ownerUseRecord({ owner: "Orvett Labs", status: OWNER_USE_NOT_CHECKED })], { level: "knockout" });
  assert.deepEqual([doc.schema, doc.level, doc.owners.length, doc.sha256.length], [1, "knockout", 1, 64]);
});

// ── a clearance ────────────────────────────────────────────────────────────────────────────────────────────────────
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as OWNER_USE from "../owner-use.mjs";
import { clearanceOwnerUse } from "../owner-use.mjs";
import { ownerUseExtra } from "../owner-use-block.mjs";
import { paths } from "../run-record.mjs";

const ROWS = [
  { mark: "VELMORA", owner: "Quillan Brewing Co", records: ["/mark/eu/0001", { record_id: "/mark/eu/0002" }] },
  { mark: "VELMORA ONE", owner: "Quillan Brewing Co", records: ["/mark/eu/0003"] },
  { mark: "VELLMOR", owner: "Orvett Labs GmbH", records: ["/mark/eu/0004"] },
  { mark: "VELMO", owner: "Tarnfeld Ltd", records: ["/mark/eu/0005"] },
];

test("a clearance: every owner of a placement row once, with its rows' marks and records", () => {
  const rs = clearanceOwnerUse({ rows: ROWS });
  assert.deepEqual(rs.map((r) => [r.owner, r.status, r.marks, r.records]), [
    ["Quillan Brewing Co", OWNER_USE_NOT_CHECKED, ["VELMORA", "VELMORA ONE"], ["/mark/eu/0001", "/mark/eu/0002", "/mark/eu/0003"]],
    ["Orvett Labs GmbH", OWNER_USE_NOT_CHECKED, ["VELLMOR"], ["/mark/eu/0004"]],
    ["Tarnfeld Ltd", OWNER_USE_NOT_CHECKED, ["VELMO"], ["/mark/eu/0005"]],
  ]);
});

test("a clearance's lines read the owner checks and the writer's use checks, and no research is matched to an owner by its name", () => {
  // No code decides from a question's wording which owner it is about: the matcher and its inputs are gone.
  for (const gone of ["ownerNameForms"]) assert.equal(gone in OWNER_USE, false, `${gone} is not exported`);
  const rs = clearanceOwnerUse({
    rows: ROWS,
    // Research answers and failed calls are not inputs: passed anyway, they change no line.
    answers: [{ task: "What does Orvett Labs sell under VELLMOR?", text: "Orvett Labs sells lab glassware.", ts: "2026-12-01T09:00:00Z" }],
    failed: [{ task: "What does Tarnfeld Ltd sell under VELMO?", ts: "2026-12-01T09:05:00Z" }],
    useChecks: [{ owner: "Quillan Brewing Co", source: OWNER_USE_NO_RESULT, question: "Quillan Brewing Co use of VELMORA" }],
  });
  const by = Object.fromEntries(rs.map((r) => [r.owner, r]));
  assert.equal(by["Quillan Brewing Co"].status, "not found where looked", "the writer's check that found nothing");
  assert.deepEqual([by["Orvett Labs GmbH"].status, by["Tarnfeld Ltd"].status], [OWNER_USE_NOT_CHECKED, OWNER_USE_NOT_CHECKED],
    "an owner the research asked about, but no owner check or use check looked for, says exactly that");
  assert.equal(ownerUseLine(by["Orvett Labs GmbH"]), "- Orvett Labs GmbH (proprietor of the filings for \"VELLMOR\"), records /mark/eu/0004: no owner check or use check");
});

test("the writer's block reads no research answer; the reviewer's adds the writer's own checks; each writes the run's record", () => {
  const dir = mkdtempSync(join(tmpdir(), "owner-use-"));
  try {
    const P = paths(dir);
    mkdirSync(join(dir, "_driver"), { recursive: true });
    writeFileSync(P.placementModel, JSON.stringify({ placements: ROWS }));
    // An answer on disk that names an owner: a first attempt must not be handed it.
    writeFileSync(P.researchAnswers, `${JSON.stringify({ ts: "2026-12-01T09:00:00Z", session: "x-synthesis", task: "What does Orvett Labs sell?", text: "Lab glassware." })}\n`);
    const writer = ownerUseExtra({ paths: P }, { stage: "synthesis" });
    assert.equal(writer.split("\n")[0], OWNER_USE_HEADING);
    assert.equal(writer.split("\n").filter((l) => l.endsWith(`: ${OWNER_USE_NOT_CHECKED}`)).length, 3, "every owner, none looked up before the writer");
    assert.deepEqual(JSON.parse(readFileSync(P.ownerUse, "utf8")).stage, "synthesis");
    writeFileSync(P.findings, JSON.stringify({ findings: [{ ordinal: 1, owner: { name: "Orvett Labs GmbH" }, use_check: { source: "https://orvett.example/catalogue", question: "Orvett Labs use of VELLMOR" } }] }));
    const reviewer = ownerUseExtra({ paths: P }, { stage: "refute" });
    assert.match(reviewer, /^- Orvett Labs GmbH \(proprietor of the filings for "VELLMOR"\), records \/mark\/eu\/0004: found\. source https:\/\/orvett\.example\/catalogue\. asked of the writer's own use check; the question: "Orvett Labs use of VELLMOR"$/m);
    const doc = JSON.parse(readFileSync(P.ownerUse, "utf8"));
    assert.deepEqual([doc.level, doc.stage, doc.owners.length], ["clearance", "refute", 3]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── offline, from a saved run ──────────────────────────────────────────────────────────────────────────────────────
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ownerUseFromRun } from "../../scripts/owner-use-from-run.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("offline, a saved clearance: the lines the reviewer's block reads, the writer's check and the rest with no check, and no research matched by name", () => {
  const dir = mkdtempSync(join(tmpdir(), "owner-use-run-"));
  try {
    const P = paths(dir);
    mkdirSync(join(dir, "_driver"), { recursive: true });
    writeFileSync(P.placementModel, JSON.stringify({ placements: ROWS }));
    writeFileSync(P.researchAnswers, `${JSON.stringify({ ts: "2026-12-01T09:00:00Z", session: "x-synthesis", task: "What does Orvett Labs sell under VELLMOR?", text: "Lab glassware." })}\n`);
    writeFileSync(P.readingLog, [
      { tool: "perplexity_research", ok: true, args: { task: "What does Orvett Labs sell under VELLMOR?", preset: "pro-search" } },
      { tool: "perplexity_research", ok: false, args: { task: "What does Tarnfeld Ltd sell under VELMO?" }, ts: "2026-12-01T09:05:00Z" },
    ].map((r) => JSON.stringify(r)).join("\n") + "\n");
    writeFileSync(P.findings, JSON.stringify({ findings: [{ ordinal: 1, owner: { name: "Quillan Brewing Co" }, use_check: { source: OWNER_USE_NO_RESULT } }] }));
    const got = ownerUseFromRun(dir);
    assert.equal(got.level, "clearance");
    assert.deepEqual(got.records.map((r) => [r.owner, r.status]), [
      ["Quillan Brewing Co", "not found where looked"], ["Orvett Labs GmbH", OWNER_USE_NOT_CHECKED], ["Tarnfeld Ltd", OWNER_USE_NOT_CHECKED],
    ], "the research answer and the failed call that name an owner are not read into its line");
    const out = join(dir, "owner-use.json");
    const r = spawnSync(process.execPath, [join(REPO, "scripts", "owner-use-from-run.mjs"), "--run", dir, "--json", out], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split("\n"), [
      "owner-use-from-run: clearance, 3 owner(s): found 0; not found where looked 1; looked, no answer 0; no owner check or use check 2",
      "  before the writer: no owner checks kept (the run predates them); the writer's own use checks: 1",
    ]);
    assert.doesNotMatch(r.stdout, /Quillan|Orvett|Tarnfeld/, "counts only");
    assert.equal(JSON.parse(readFileSync(out, "utf8")).owners.length, 3);
    assert.equal(spawnSync(process.execPath, [join(REPO, "scripts", "owner-use-from-run.mjs"), "--run", join(dir, "nowhere")], { encoding: "utf8" }).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("offline, the demo's saved Knockout: every owner of a held filing, each with the lookup the run made", () => {
  const got = ownerUseFromRun(join(REPO, "demo", "knockout-search", "run"));
  assert.equal(got.level, "knockout");
  assert.ok(got.records.length >= 1);
  for (const r of got.records) assert.ok(OWNER_USE_STATUSES.includes(r.status));
  const checks = JSON.parse(readFileSync(join(REPO, "demo", "knockout-search", "run", "_driver", "owner-checks.json"), "utf8")).checks;
  assert.ok(got.records.filter((r) => r.status !== OWNER_USE_NOT_CHECKED).length >= 1 || checks.length === 0, "a lookup the run made reads as one");
});

test("every dispatch of the clearance review is handed the owner lines as the run holds them when it is dispatched", () => {
  // Five dispatches open a review session, and none resumes another (no engine resumes by key): the full review, the review
  // after a repair, the two verdict rechecks after a correction, and the review asked again over a degenerate verdict. An
  // owner check asked for a newly named owner before the writer's repeat is not in the research file, so a review that is
  // not handed the block as the run holds it then cannot see it.
  const files = ["dispatch-extras.mjs", "repair-review-run.mjs", "steps/correction-cycle.mjs", "steps/verdict-gate.mjs"];
  const sites = files.flatMap((f) => {
    const src = readFileSync(join(REPO, "driver", f), "utf8");
    assert.doesNotMatch(src, /skip: \[[^\]]*"refute-owner-use"/, `${f} skips the owner lines by name`);
    return [...src.matchAll(/stage\("narrative-refutation", ctx/g)].map((m) => ({ f, near: src.slice(Math.max(0, m.index - 400), m.index + 900) }));
  });
  assert.equal(sites.length, 5, "a dispatch of the review was added or removed: say here whether it is handed the owner lines");
  for (const { f, near } of sites)
    assert.match(near, /composeDispatchExtra\("narrative-refutation"|extra: ownerLines|ownerLines\]|ownerUseExtra\(ctx, \{ stage: "refute" \}\)/, `a review dispatched in ${f} is not handed the owner lines`);
});
