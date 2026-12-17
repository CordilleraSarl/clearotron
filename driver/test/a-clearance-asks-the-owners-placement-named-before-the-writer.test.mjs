// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// Before the writer runs, a clearance asks one question about each owner its placement step named, as the Knockout asks,
// with no limit on how many, three at a time; the writer's and the reviewer's owner blocks read the answers. The step
// names the owners: code never chooses them. Every owner, mark, record and host here is invented, and every question
// goes to an executor the test supplies: nothing reaches a research service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { OWNER_CHECK_CONTRACT_KEY, askNamedOwners, namedOwnerCounts, ownerCheckService, ownersNamedForACheck } from "../clearance-owner-checks.mjs";
import { composeOwnerQuery, heldOwnerChecks as heldHere } from "../owner-use-check.mjs";
import { heldOwnerChecks as heldKnockout } from "../pipeline-knockout.mjs";
import { OWNER_USE_HEADING, OWNER_USE_NO_RESULT } from "../owner-use.mjs";
import { ownerUseExtra } from "../owner-use-block.mjs";
import { renderEntry, seatFields } from "../placement-form.mjs";
import { OWNER_NOT_STATED, validatePlacement } from "../placement-model.mjs";
import { paths } from "../run-record.mjs";
import { RunCancelled } from "../cancel.mjs";
import { STAGES } from "../stages.mjs";
import { sandboxManifest } from "../stage-context.mjs";
import { ownerUseFromRun } from "../../scripts/owner-use-from-run.mjs";
import { driverSource, onlyAt } from "./driver-source.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// Six owners on seven rows: four named, one named twice under two marks, one named with no owner on the register, two not named.
const PLACEMENTS = [
  { mark: "BRENNICK", owner: "Brennick Cider Works", jurisdiction: "EU", records: ["/mark/em/0001"], tier: "headline-candidate", reason: "r", owner_check: true },
  { mark: "BRENNICK GOLD", owner: "Brennick Cider Works", jurisdiction: "EU", records: ["/mark/em/0002"], tier: "sheet-2", reason: "r", owner_check: true },
  { mark: "HALVORN", owner: "Halvorn Optics Ltd", jurisdiction: "GB", records: ["/mark/gb/0003"], tier: "sheet-2", reason: "r", owner_check: true },
  { mark: "SEDGEWATER", owner: "Sedgewater Foods", jurisdiction: "", records: [], tier: "sheet-2", reason: "r", owner_check: true },
  { mark: "PELLUCID", owner: "Pellucid Tools GmbH", jurisdiction: "DE", records: ["/mark/de/0004"], tier: "headline-candidate", reason: "r", owner_check: true },
  { mark: "MARROWBY", owner: "Marrowby Ltd", jurisdiction: "EU", records: ["/mark/em/0005"], tier: "watchlist-annex", reason: "r" },
  { mark: "TOLLAND", owner: OWNER_NOT_STATED, jurisdiction: "EU", records: ["/mark/em/0006"], tier: "sheet-2", reason: "r", owner_check: true },
];
const BAND = { enumerated: [
  { record_id: "/mark/em/0001", classes: [33] }, { record_id: "/mark/em/0002", classes: ["32", 33] },
  { record_id: "/mark/gb/0003", classes: [9] }, { record_id: "/mark/de/0004", classes: [8] }, { record_id: "/mark/em/0005", classes: [30] },
] };

/** A clearance run as placement leaves it, asked to name owners where `asked`. */
function run({ asked = true, placements = PLACEMENTS } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "owner-checks-"));
  const P = paths(dir);
  mkdirSync(join(dir, "_driver"), { recursive: true });
  writeFileSync(P.placementModel, JSON.stringify({ schema_version: 1, placements }));
  writeFileSync(P.registerNamedBand, JSON.stringify(BAND));
  writeFileSync(P.searchPolicy, JSON.stringify({ level: "full-country-search", web: { questionPreset: "xhigh" } }));
  writeFileSync(P.stageContracts, JSON.stringify({ "placement-inquiry": asked ? { placementForm: 1, [OWNER_CHECK_CONTRACT_KEY]: 1 } : { placementForm: 1 } }));
  return { dir, P };
}
const answers = {
  "Brennick Cider Works": "Brennick Cider Works makes and sells cider in bottles, https://brennick.example/ciders",
  "Halvorn Optics Ltd": OWNER_USE_NO_RESULT,
  "Pellucid Tools GmbH": "Pellucid Tools sells hand tools to trade buyers, https://pellucid.example/range",
};
/** An executor that answers from `answers`, fails Sedgewater's, and records what it was asked and how many at once. */
function executor() {
  const seen = { asked: [], peak: 0, live: 0 };
  const exec = async (task, { preset }) => {
    seen.asked.push({ task, preset });
    seen.live++; seen.peak = Math.max(seen.peak, seen.live);
    await new Promise((r) => setTimeout(r, 15));
    seen.live--;
    const owner = Object.keys(answers).find((o) => task.includes(`"${o}"`));
    return owner ? { ok: true, text: answers[owner] } : { ok: false, cause: "timeout" };
  };
  return { exec, seen };
}
const events = (P) => readFileSync(P.run, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.event === "clearance-owner-checks");

test("the placement form carries the step's owner_check as judgment, through the render and the validator", () => {
  assert.equal(seatFields({ owner_check: true }).owner_check, true);
  assert.equal(seatFields({ owner_check: "yes" }).owner_check, null, "only true names an owner");
  const e = renderEntry({ kind: "register", mark: "BRENNICK", owner: "Brennick Cider Works", jurisdiction: "EU", records: ["/mark/em/0001"] }, { tier: "sheet-2", reason: "r", owner_check: true });
  assert.equal(e.owner_check, true);
  assert.equal("owner_check" in renderEntry({ kind: "register", mark: "B", owner: "O", records: [] }, { tier: "sheet-2", reason: "r" }), false, "absent where the step did not name the owner");
  assert.doesNotThrow(() => validatePlacement({ ...PLACEMENTS[0] }, 0));
  assert.throws(() => validatePlacement({ ...PLACEMENTS[0], owner_check: "the owner sells cider" }, 0), /^Error: placement_owner_check_invalid:/);
});

test("the placement stage asks for it in one sentence, declares it judgment, and stamps the runs it asked", () => {
  const def = STAGES["placement-inquiry"];
  assert.equal(def.contract[OWNER_CHECK_CONTRACT_KEY], 1);
  const el = Object.entries(def.contractElements).find(([k]) => k.startsWith("owner_check: true"));
  assert.equal(el?.[1].class, "judgment");
  assert.ok(el[1].tokens.includes("placement_owner_check_invalid"));
});

test("the owners named: one per owner, its rows' marks with their records' classes, none for a row with no owner, and no limit", () => {
  const owed = ownersNamedForACheck({ placements: PLACEMENTS }, BAND);
  assert.deepEqual(owed.map((o) => [o.owner, o.recordIds, o.classes, o.filingMarks.map((f) => `${f.mark}:${f.classes.join(",")}`)]), [
    ["Brennick Cider Works", ["/mark/em/0001", "/mark/em/0002"], [32, 33], ["BRENNICK:33", "BRENNICK GOLD:32,33"]],
    ["Halvorn Optics Ltd", ["/mark/gb/0003"], [9], ["HALVORN:9"]],
    ["Sedgewater Foods", [], [], ["SEDGEWATER:"]],
    ["Pellucid Tools GmbH", ["/mark/de/0004"], [8], ["PELLUCID:8"]],
  ]);
  assert.match(composeOwnerQuery(owed[0]), /"Brennick Cider Works".*"BRENNICK" in class 33 and for "BRENNICK GOLD" in classes 32, 33/);
  // Forty owners named are forty owners asked: the Knockout's limit of three does not apply.
  const many = Array.from({ length: 40 }, (_, i) => ({ mark: `MARK${i}`, owner: `Invented Owner ${i} Ltd`, records: [], tier: "sheet-2", reason: "r", owner_check: true }));
  assert.equal(ownersNamedForACheck({ placements: many }, null).length, 40);
  assert.deepEqual(ownersNamedForACheck({ placements: PLACEMENTS.map(({ owner_check, ...r }) => r) }, BAND), [], "a row the step did not name is never asked about");
});

test("asked before the writer: one question per named owner, at the run's own preset, three at a time, every owner recorded", async () => {
  const { dir, P } = run();
  try {
    const { exec, seen } = executor();
    const rec = await askNamedOwners(dir, { exec, service: "invented-service" });
    assert.equal(seen.asked.length, 4);
    assert.ok(seen.asked.every((a) => a.preset === "xhigh"), "the frozen policy's question preset");
    assert.equal(seen.peak, 3, "three at a time");
    assert.deepEqual([rec.asked_to_name, rec.named], [true, 4]);
    assert.deepEqual(rec.checks.map((c) => [c.owner, c.ok, c.service]), [
      ["Brennick Cider Works", true, "invented-service"], ["Halvorn Optics Ltd", true, "invented-service"],
      ["Sedgewater Foods", false, "invented-service"], ["Pellucid Tools GmbH", true, "invented-service"],
    ]);
    assert.deepEqual(JSON.parse(readFileSync(P.ownerChecks, "utf8")), rec);
    assert.equal(readFileSync(P.ownerCheck, "utf8").trim().split("\n").length, 4, "one ledger line per question");
    assert.ok(existsSync(join(dir, "research", rec.checks[0].payloadFile)));
    const [ev] = events(P);
    assert.deepEqual([ev.owners, ev.questions, ev.asked, ev.reused, ev.answered, ev.unanswered, ev.not_sent], [4, 4, 4, 0, 3, 1, 0]);
    assert.equal(ev.named_without_owner, 1, "a named row whose record states no owner is counted, though it cannot be asked about");
    assert.equal(rec.named_without_owner, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a resumed run asks only what it holds no answer to; the held-answer rule is the Knockout's own", async () => {
  assert.equal(heldHere, heldKnockout);
  const { dir, P } = run();
  try {
    await askNamedOwners(dir, executor());
    const { exec, seen } = executor();
    const rec = await askNamedOwners(dir, { exec, service: "invented-service" });
    assert.deepEqual(seen.asked.map((a) => a.task.match(/"([^"]+)"/)[1]), ["Sedgewater Foods"], "only the one that did not answer");
    assert.equal(rec.checks.length, 4);
    assert.deepEqual([events(P)[1].reused, events(P)[1].asked], [3, 1]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a repeated placement pass that names a new owner: the writer's stale-repair re-dispatch asks it, and only it, first", async () => {
  const src = driverSource("repair-review-run.mjs");
  const entry = src.slice(onlyAt(src, "  synthesis: async (ctx) => {"), onlyAt(src, '"placement-inquiry": async (ctx) =>'));
  assert.ok(entry.indexOf("await askNamedOwners(ctx.paths.runDir)") > -1 && entry.indexOf("await askNamedOwners(ctx.paths.runDir)") < entry.indexOf('repairStage("synthesis")'),
    "the owners are asked before the writer is dispatched again");
  const { dir, P } = run();
  try {
    await askNamedOwners(dir, { exec: executor().exec, service: "s" });
    // The repeated pass names one more owner.
    const again = [...PLACEMENTS, { mark: "MARROWBY", owner: "Marrowby Ltd", jurisdiction: "EU", records: ["/mark/em/0005"], tier: "sheet-2", reason: "r", owner_check: true }]
      .map((r) => (r.owner === "Marrowby Ltd" && !r.owner_check ? null : r)).filter(Boolean);
    writeFileSync(P.placementModel, JSON.stringify({ schema_version: 1, placements: again }));
    const { exec, seen } = executor();
    const rec = await askNamedOwners(dir, { exec, service: "s" });
    assert.deepEqual(seen.asked.map((a) => a.task.match(/"([^"]+)"/)[1]).sort(), ["Marrowby Ltd", "Sedgewater Foods"], "the new owner, and the one that did not answer before");
    assert.equal(rec.named, 5);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("with no research service, every named owner is recorded as not asked; with none named, the record still says so", async () => {
  const { dir, P } = run();
  try {
    assert.equal(ownerCheckService(dir, { env: {} }).exec, null);
    const rec = await askNamedOwners(dir, { env: {} });
    assert.deepEqual(rec.checks.map((c) => c.notRun), [true, true, true, true]);
    assert.equal(events(P)[0].not_sent, 4);
    assert.match(events(P)[0].why, /no research credential/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const none = run({ placements: PLACEMENTS.map(({ owner_check, ...r }) => r) });
  try {
    const rec = await askNamedOwners(none.dir, { env: {} });
    assert.deepEqual([rec.asked_to_name, rec.named, rec.checks], [true, 0, []], "asked to name owners, and named none");
  } finally { rmSync(none.dir, { recursive: true, force: true }); }
  const older = run({ asked: false, placements: PLACEMENTS.map(({ owner_check, ...r }) => r) });
  try {
    assert.equal((await askNamedOwners(older.dir, { env: {} })).asked_to_name, false, "a run whose placement was never asked");
  } finally { rmSync(older.dir, { recursive: true, force: true }); }
});

test("a stop is not an unanswered check: it ends the step", async () => {
  const { dir } = run();
  try {
    await assert.rejects(askNamedOwners(dir, { exec: async () => { throw new RunCancelled("owner-check"); }, service: "s" }), RunCancelled);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the writer's and the reviewer's blocks read the answers; every other owner reads no owner check or use check; both sandboxes carry them", async () => {
  const { dir, P } = run();
  try {
    const rec = await askNamedOwners(dir, { exec: executor().exec, service: "invented-service" });
    const lines = ownerUseExtra({ paths: P }, { stage: "synthesis" }).split("\n");
    assert.equal(lines[0], OWNER_USE_HEADING);
    const line = (o) => lines.find((l) => l.startsWith(`- ${o} `));
    assert.match(line("Brennick Cider Works"), /\(proprietor of the filings for "BRENNICK" and "BRENNICK GOLD"\), records \/mark\/em\/0001, \/mark\/em\/0002: found\. the answer, kept whole in research\/owner-brennick-cider-works-[0-9a-f]{10}\.md: "Brennick Cider Works makes and sells cider/);
    assert.match(line("Brennick Cider Works"), /source https:\/\/brennick\.example\/ciders\. asked of web research, invented-service, xhigh; on /);
    assert.match(line("Halvorn Optics Ltd"), /: not found where looked\./);
    assert.match(line("Sedgewater Foods"), /: looked, no answer\./);
    assert.match(line("Marrowby Ltd"), /: no owner check or use check$/);
    assert.match(line(OWNER_NOT_STATED), /: no owner check or use check$/);
    // The reviewer reads the same answers, and the writer's own check where the run asked nothing first.
    writeFileSync(P.findings, JSON.stringify({ findings: [{ ordinal: 1, owner: { name: "Marrowby Ltd" }, use_check: { source: "https://marrowby.example/shop", question: "q" } }] }));
    const review = ownerUseExtra({ paths: P }, { stage: "refute" });
    assert.match(review, /- Marrowby Ltd .*: found\. source https:\/\/marrowby\.example\/shop\. asked of the writer's own use check/);
    assert.match(review, /- Brennick Cider Works .*: found\. the answer/);
    for (const stage of ["synthesis", "narrative-refutation"]) {
      const inputs = sandboxManifest(stage, P).map((r) => r.path);
      assert.ok(inputs.includes(P.ownerChecks), `${stage}: the checks`);
      for (const c of rec.checks.filter((x) => x.payloadFile)) assert.ok(inputs.includes(join(dir, "research", c.payloadFile)), `${stage}: ${c.owner}'s answer`);
      assert.ok(!inputs.includes(join(dir, "research")), `${stage}: never the research folder`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("offline: the checks asked before the writer are counted apart from the writer's own use checks", async () => {
  const { dir, P } = run();
  try {
    await askNamedOwners(dir, executor());
    writeFileSync(P.findings, JSON.stringify({ findings: [{ ordinal: 1, owner: { name: "Marrowby Ltd" }, use_check: { source: "https://marrowby.example/shop" } }] }));
    const got = ownerUseFromRun(dir);
    assert.deepEqual(got.beforeRating, { asked_to_name: true, named: 4, sent: 4, answered: 3, not_sent: 0 });
    assert.equal(got.writersUseChecks, 1);
    const r = spawnSync(process.execPath, [join(REPO, "scripts", "owner-use-from-run.mjs"), "--run", dir], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim().split("\n")[1], "  before the writer: placement was asked to name owners; 4 named, 4 sent, 3 answered, 0 not sent; the writer's own use checks: 1");
    assert.doesNotMatch(r.stdout, /Brennick|Halvorn|Sedgewater|Pellucid|Marrowby/, "counts only");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("offline: a saved run's named owners are counted with nothing sent, and asked only on --ask", () => {
  assert.deepEqual(namedOwnerCounts({ placements: PLACEMENTS }, BAND), { rows_named: 6, owners: 4, questions: 4, rows_without_owner: 1 });
  const { dir, P } = run();
  try {
    // No research service in the child's environment, so even --ask can send nothing from a test.
    const env = { ...process.env, PERPLEXITY_API_KEY: "" };
    const count = spawnSync(process.execPath, [join(REPO, "scripts", "owner-checks-from-run.mjs"), "--run", dir], { encoding: "utf8", env });
    assert.equal(count.status, 0, count.stderr);
    assert.equal(count.stdout.trim(), "owner-checks-from-run: 6 row(s) named, 4 owner(s), 4 distinct question(s); 1 named row(s) state no owner");
    assert.equal(existsSync(P.ownerChecks), false, "counting writes nothing and asks nothing");
    const ask = spawnSync(process.execPath, [join(REPO, "scripts", "owner-checks-from-run.mjs"), "--run", dir, "--ask"], { encoding: "utf8", env });
    assert.equal(ask.status, 0, ask.stderr);
    assert.match(ask.stdout, /asked: 0 answered, 0 unanswered, 4 not sent/);
    assert.equal(JSON.parse(readFileSync(P.ownerChecks, "utf8")).checks.length, 4);
    assert.doesNotMatch(count.stdout + ask.stdout, /Brennick|Halvorn|Sedgewater|Pellucid|owner-checks-[a-z0-9]{6}/, "counts only, and no run folder");
    assert.equal(spawnSync(process.execPath, [join(REPO, "scripts", "owner-checks-from-run.mjs"), "--run", join(dir, "nowhere")], { encoding: "utf8", env }).status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a fact decides nothing: only the writer's two dispatches and the offline command ask, and only the owner blocks read the checks", () => {
  const importers = execFileSync("git", ["grep", "-l", "-E", String.raw`from "\.\.?/(driver/)?clearance-owner-checks\.mjs"|from "\.\./driver/clearance-owner-checks\.mjs"`, "--", "*.mjs"], { cwd: REPO, encoding: "utf8" })
    .trim().split("\n").filter((f) => !f.includes("/test/")).sort();
  assert.deepEqual(importers, ["driver/repair-review-run.mjs", "driver/steps/synthesis.mjs", "scripts/owner-checks-from-run.mjs"]);
});
