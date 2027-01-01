// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// clearance-owner-checks.mjs — THE OWNERS A CLEARANCE'S PLACEMENT STEP NAMED, ASKED ONE QUESTION EACH BEFORE THE WRITER RUNS.
//
// The placement step marks a row `owner_check: true` where its rating could turn on what the owner sells today. Code
// never chooses which owners to ask, by a threshold or otherwise: it asks the ones the step named, one question per
// owner, as the Knockout asks (owner-use-check.mjs), and records each answer. The writer's and the reviewer's owner
// blocks then read them (owner-use-block.mjs).
//
// AS THE KNOCKOUT ASKS, WITHOUT ITS LIMIT. The question is the Knockout's: what the owner sells, naming its filings'
// marks and classes. An identical question is asked once. Three are asked at a time. There is no limit on how many
// owners are asked: every owner named is asked, and the run log counts them.
//
// AT THE RUN'S OWN TIER. On a run whose searches are its own AI program's, each question is a research session on the
// tier ruled for the run's product (own-search-questions.mjs, runQuestionTier); otherwise Perplexity at the frozen
// policy's question preset. With neither, each named owner's row says the question was not sent, and reads `not looked
// for`.
//
// THE RECORD. `_driver/owner-checks.json` holds one row per owner named, written even when none is, with whether the
// placement step was asked to name owners at all (its contract key). Each question asked is a line in
// `_driver/owner-check.jsonl`, and its answer lands under `research/`. A resumed run asks again only what it holds no
// answer to (heldOwnerChecks). The step never throws but for a stop, and never withholds a report.
//
// OFFLINE, scripts/owner-checks-from-run.mjs counts what a saved run's placement named, sending nothing, and asks the
// questions on a saved run only when told to: a replay that runs the writer as a single stage reads them from there.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RESEARCH_PROVIDERS } from "./driver.config.mjs";
import { RunCancelled, stopsWithTheRun } from "./cancel.mjs";
import { ownSearchOn, ownSearchQuestioner } from "./engine/mcp/own-search.mjs";
import { readRunChoices } from "./engine/run-choices.mjs";
import { note, runLog } from "./log.mjs";
import { runQuestionTier } from "./own-search-questions.mjs";
import { composeOwnerQuery, heldOwnerChecks, keepCheckIds, runOwnerChecks } from "./owner-use-check.mjs";
import { OWNER_NOT_STATED } from "./placement-model.mjs";
import { paths } from "./run-record.mjs";
import { webResearchCapability } from "./web-research.mjs";

const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const ownerKey = (s) => one(s).toLowerCase();
const idOf = (x) => one(typeof x === "string" ? x : x?.record_id ?? x?.recordId ?? x?.id ?? x?.uri);
const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** The contract key that marks a run whose placement step was asked to name owners (stages.mjs, placement-inquiry). */
export const OWNER_CHECK_CONTRACT_KEY = "placementOwnerCheck";

/**
 * The owners the placement step named, one per owner, as the Knockout's owed rows: { mark, owner, recordIds, classes,
 * filingMarks }. A row with no owner on the register cannot be asked about. Each filing mark carries its records' classes
 * from the named band. PURE.
 * @param {{placements?: object[]}} placementsDoc  placements.json
 * @param {{enumerated?: object[]}|null} bandDoc  register-named-band.json, for each record's classes
 */
export function ownersNamedForACheck(placementsDoc, bandDoc = null) {
  const band = new Map((bandDoc?.enumerated ?? []).map((e) => [idOf(e).toLowerCase(), e]));
  const classesOf = (id) => (band.get(id.toLowerCase())?.classes ?? []).map(Number).filter(Number.isFinite);
  const byOwner = new Map();
  for (const row of placementsDoc?.placements ?? []) {
    if (row?.owner_check !== true) continue;
    const owner = one(row.owner);
    if (!owner || owner === OWNER_NOT_STATED) continue;
    const g = byOwner.get(ownerKey(owner)) ?? { owner, mark: one(row.mark), recordIds: [], classes: new Set(), filingMarks: new Map() };
    const ids = (Array.isArray(row.records) ? row.records : []).map(idOf).filter(Boolean);
    g.recordIds.push(...ids.filter((id) => !g.recordIds.includes(id)));
    const fm = one(row.mark);
    const f = fm ? (g.filingMarks.get(fm.toUpperCase()) ?? { mark: fm, classes: new Set() }) : null;
    if (f) g.filingMarks.set(fm.toUpperCase(), f);
    for (const c of ids.flatMap(classesOf)) { g.classes.add(c); f?.classes.add(c); }
    byOwner.set(ownerKey(owner), g);
  }
  return [...byOwner.values()].map((g) => ({
    mark: g.mark, owner: g.owner, recordIds: g.recordIds, classes: [...g.classes].sort((a, b) => a - b),
    filingMarks: [...g.filingMarks.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, f]) => ({ mark: f.mark, classes: [...f.classes].sort((a, b) => a - b) })),
  }));
}

/**
 * What a placement named, counted, with nothing sent: the rows named, the owners and distinct questions they come to,
 * and the rows named whose register record states no owner, which cannot be asked about. PURE.
 */
export function namedOwnerCounts(placementsDoc, bandDoc = null) {
  const named = (placementsDoc?.placements ?? []).filter((r) => r?.owner_check === true);
  const owed = ownersNamedForACheck(placementsDoc, bandDoc);
  return {
    rows_named: named.length, owners: owed.length, questions: new Set(owed.map((o) => composeOwnerQuery(o))).size,
    rows_without_owner: named.filter((r) => !one(r.owner) || one(r.owner) === OWNER_NOT_STATED).length,
  };
}

/**
 * The service the run's questions go to, as the Knockout chooses it: own search on the run's own tier, else Perplexity
 * where the credential is set, else none, with why. IMPURE (reads the run and the environment).
 * @returns {{exec: Function|null, service: string|null, why?: string}}
 */
export function ownerCheckService(runDir, { env = process.env } = {}) {
  if (ownSearchOn(runDir)) {
    const choices = readRunChoices(runDir);
    const can = webResearchCapability({ service: "own", engine: choices.state === "recorded" ? choices.engine : null, stillPerplexity: [] });
    if (!can.ok) return { exec: null, service: null, why: `own search is not available: ${can.why}` };
    const tier = runQuestionTier(runDir);
    if (!tier) return { exec: null, service: null, why: "own search: no question tier is ruled for this run's product" };
    return { exec: stopsWithTheRun(runDir, "owner-check", ownSearchQuestioner(runDir, { tier })), service: `own:${String(can.search).toLowerCase()}` };
  }
  if (!env.PERPLEXITY_API_KEY) return { exec: null, service: null, why: "no research credential is set" };
  return { exec: stopsWithTheRun(runDir, "owner-check", (task, { preset }) => RESEARCH_PROVIDERS.perplexity.research(task, { preset })), service: "perplexity" };
}

/**
 * Ask the owners the placement step named, before the writer runs, and write the run's record. NEVER THROWS but for a
 * stop. `exec`/`service`: injected by a test; otherwise ownerCheckService. Returns the record written.
 */
export async function askNamedOwners(runDir, { exec = undefined, service = undefined, concurrency = 3, now, env = process.env } = {}) {
  const P = paths(runDir);
  try {
    const asked = readJsonOr(P.stageContracts)?.["placement-inquiry"]?.[OWNER_CHECK_CONTRACT_KEY] === 1;
    const placements = readJsonOr(P.placementModel), band = readJsonOr(P.registerNamedBand);
    const owed = ownersNamedForACheck(placements, band);
    const preset = readJsonOr(P.searchPolicy)?.web?.questionPreset ?? null;
    let prior = [];
    try { prior = JSON.parse(readFileSync(P.ownerChecks, "utf8")).checks ?? []; } catch { /* first pass */ }
    const { held, ask } = heldOwnerChecks(prior, owed, { runDir, preset });
    // Chosen only where an owner is to be asked: a run that named none, or holds every answer, sets nothing up.
    const chosen = !ask.length ? { exec: null, service: null, why: "nothing to ask" } : exec === undefined ? ownerCheckService(runDir, { env }) : { exec, service: service ?? null };
    // A QUESTION NEVER SENT is recorded as never sent, owner by owner: an owner with no row would read as one nobody named.
    const send = chosen.exec ?? (async () => ({ ok: false, notRun: true, cause: chosen.why ?? "no research service" }));
    if (ask.length) mkdirSync(join(runDir, "research"), { recursive: true });
    const rows = ask.length ? await runOwnerChecks({
      owners: ask, exec: send, runDir, ledgerPath: P.ownerCheck, rawDir: P.webResults, preset: preset ?? undefined,
      concurrency, service: chosen.service, ...(now ? { now } : {}),
    }) : [];
    const answers = new Map(ask.map((o, j) => [o, rows[j]]));
    const checks = owed.map((o, i) => held.get(i) ?? answers.get(o));
    const withoutOwner = namedOwnerCounts(placements, band).rows_without_owner;
    // Each check keeps the id a decision's ground cites it by: a held one its own, one asked again the id it had, a new one
    // the next (owner-use-check.mjs keepCheckIds).
    const record = { schema: 1, level: "clearance", asked_to_name: asked, named: owed.length, named_without_owner: withoutOwner, checks: keepCheckIds(prior, checks) };
    writeFileSync(P.ownerChecks, JSON.stringify(record, null, 2) + "\n");
    runLog(runDir, {
      event: "clearance-owner-checks", asked_to_name: asked, owners: owed.length, named_without_owner: withoutOwner,
      questions: new Set(ask.map((o) => composeOwnerQuery(o))).size, asked: ask.length, reused: held.size,
      answered: checks.filter((c) => c?.ok).length, unanswered: checks.filter((c) => c && !c.ok && !c.notRun).length,
      not_sent: checks.filter((c) => c?.notRun).length, service: chosen.service ?? null, preset,
      ...(chosen.exec || !ask.length ? {} : { why: chosen.why ?? null }),
    });
    return record;
  } catch (e) {
    if (e instanceof RunCancelled) throw e;
    note(`clearance owner checks skipped (non-fatal): ${String(e?.message ?? e).slice(0, 160)}`);
    runLog(runDir, { event: "clearance-owner-checks-failed", cause: String(e?.message ?? e).slice(0, 300) });
    return null;
  }
}
