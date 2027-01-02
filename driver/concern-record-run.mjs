// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// concern-record-run.mjs — the concern record as a run builds, keeps and hands it on.
//
// On a graded clearance across several countries or worldwide, the one judgement before the writer is made on this
// record (concern-record.mjs). This module reads what the earlier steps left in the run folder, builds the record,
// keeps it at concern-record.json, takes the deciding step's, the writer's and the review's calls against it, writes
// the decision back where the register's own surfaces read it, and renders the blocks each step is handed.
//
// The route is the one the register grouping already keys on: the product the run froze (group-entries.mjs). Knockout,
// a single-country search and a run with no frozen product never reach this module.

import { registerCapabilities } from "./register-unreachable.mjs";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { runLog } from "./log.mjs";
import { dirname, join } from "node:path";
import { driverDir, paths } from "./run-record.mjs";
import {
  applyContests, applyDecisions, applyReview, applyWriterEntries, buildConcernRecord, positionContradictions, readerPages,
  groundsLines, recordReadingOwed, renderConcern, renderConcernRecord, reviewQueue, writerContradictions, writerEntriesFromFindings, CONCERN_RECORD_FILE, RUN_KEY,
} from "./concern-record.mjs";
import { readSearchCoverage } from "./search-coverage.mjs";
import { movedLine } from "./returned-decisions.mjs";
import { goodsUnread, openedRecordIds } from "./register-groups.mjs";
import { recordNotServed } from "./goods-evidence.mjs";
import { normalizeRecordUri } from "../providers/_shared/record-uri.mjs";
import { checksForConcern, heldOwnerCheckRows, renderHeldCheck } from "./decision-owner-checks.mjs";   // the answers the run holds, on each concern
import { FROZEN_METHOD_FILE, readFrozenMethod } from "./framework-method.mjs";
import { INLINE_RECORD_BYTES, concernAsServed, isInParts, keepBatchScope, logServedAsRead, readBatchScope, batchClasses, servedConcernAnswer } from "./decision-batches.mjs";
import { heldFiling, isLiveRegistration, quoteFound } from "./held-records.mjs";
import { TERM_NOT_IN_FILING, termEntries } from "./concern-record.mjs";
import { answerBudget } from "../shared/answer-parts.mjs";

export const REGISTER_GROUPS_FILE = "register-groups.json";
export const CONCERN_CONTRADICTIONS_FILE = "concern-contradictions.json";
/** Above this size the record is handed as a file the step reads in parts, not inline. */
export { INLINE_RECORD_BYTES } from "./decision-batches.mjs";

/** Whether this run takes the one judgement before the writer: the product it froze. PURE. */
// EVERY CLEARANCE RUN TAKES THE ONE DECISION: worldwide, multi-country and full country alike. Grouping stays a setting of
// the product (group-entries.mjs groupEntriesApply); where it is off, the register hands on every record line by line
// (register-groups.mjs). Knockout keeps its own lane and never reaches this module.
export const onConcernRoute = () => true;

const readJsonOr = (f, fallback = null) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback; } catch { return fallback; } };
const readTextOr = (f) => { try { return existsSync(f) ? readFileSync(f, "utf8") : null; } catch { return null; } };
const writeAtomic = (f, text) => { writeFileSync(`${f}.tmp`, text); renameSync(`${f}.tmp`, f); };

export const concernRecordPath = (P) => P.concernRecord ?? join(P.runDir, CONCERN_RECORD_FILE);

/** The sceptic's flags as the record carries them: one per bullet of its rendered file, with the owners and pages it names. PURE. */
export function flagsFromSkeptic(text, ownerNamesKnown = []) {
  const out = [];
  let i = 0;
  for (const ln of String(text ?? "").split("\n")) {
    const m = ln.match(/^\s*[-*]\s+(.*\S)\s*$/);
    if (!m) continue;
    const body = m[1];
    if (/^no flags surfaced\b/i.test(body)) continue;
    const lower = body.toLowerCase();
    out.push({
      id: `s${++i}`, text: body,
      owners: ownerNamesKnown.filter((o) => o && lower.includes(String(o).toLowerCase())),
      urls: body.match(/https?:\/\/[^\s)>\]]+/g) ?? [],
    });
  }
  return out;
}

/**
 * Everything the record is built from, read from the run folder. IMPURE (reads files). A file that is absent gives
 * nothing, and the record says so where it matters: an owner with no search row is not searched.
 */
export function readConcernInputs(P, ctx = {}) {
  const halves = {};
  for (const h of ["a", "b", "m"]) { const t = readTextOr(P.commonLawHalf(h)); if (t != null) halves[h] = t; }
  if (!Object.keys(halves).length) { const t = readTextOr(P.commonLaw); if (t != null) halves.all = t; }
  // The register's preparation (register-groups.mjs, schema register-groups/2): each group with what it owes before its
  // answer, and each record kept out of every group with why.
  const groupsDoc = readJsonOr(driverDir(P.runDir, REGISTER_GROUPS_FILE));
  const groups = (groupsDoc?.groups ?? []).map((g) => ({
    groupId: g.groupId, group: g.group ?? null, owners: g.owners ?? [], recordIds: g.recordIds ?? [], reason: null,
    lineKeys: g.lineKeys ?? [], goodsToRead: g.goodsToRead ?? [], lineOfRecord: g.lineOfRecord ?? null,
    lines: g.lines ?? null, records: g.records ?? null, live: g.live ?? null, lapsed: g.lapsed ?? null,
  }));
  const records = (groupsDoc?.individual ?? []).map((r) => ({ uri: r.recordId ?? r.uri, owner: r.owner ?? null, why: r.why ?? null,
    list: r.list ?? null, status: r.status ?? null, trademark: r.trademark ?? null })).filter((r) => r.uri);
  // The run's floors, the rows the live-filings warning reconciles (stage-dispatch.mjs): null when the shape holds no slice.
  const floorSlice = readJsonOr(P.bandShape)?.floors?.in_class_identical_or_near;
  const floors = Array.isArray(floorSlice) ? floorSlice.map((r) => r?.record_id).filter(Boolean) : null;
  const pageOwners = Object.entries(halves).flatMap(([h, t]) => readerPages(t, h).map((p) => p.owner)).filter(Boolean);
  const owners = [...new Set([...records.map((r) => r.owner), ...pageOwners].filter(Boolean))];
  let coverage = { forms: [], ownerSearches: () => [] };
  // Read with the register's own script index, as the report's local names are (steps/overview-and-cards.mjs): on a register
  // that holds no native script, a completed question that sent a form's verified Latin spelling asked that form.
  try { coverage = readSearchCoverage(P.runDir, { nativeScriptIndex: registerCapabilities(ctx.register)?.nativeScriptIndex ?? null }); } catch { /* unreadable records read as unsearched, below */ }
  // No owner-use input: on this route the decision runs the use check itself, and the owner-use file is written later, at
  // the writer's and the review's dispatch (owner-use-block.mjs). Read here, a rebuild after the writer would see every
  // checked owner's evidence move and decide again what nothing upstream changed.
  const bands = ctx.framework?.bands ?? [];
  return {
    halves,
    scale: bands.map((b) => b.label).reverse(),   // the framework lists highest first; the record reads lowest first
    groups, records, floors,
    ownerSearches: coverage.ownerSearches(owners),
    forms: coverage.forms ?? [],
    flags: flagsFromSkeptic(readTextOr(P.skepticFlags), owners),
    groupsPresent: !!groupsDoc,
  };
}

/** Build the record from the run and keep it. IMPURE. Returns the record and what it was built from, in counts. */
export function buildAndKeepConcernRecord(P, ctx = {}) {
  const inputs = readConcernInputs(P, ctx);
  const record = buildConcernRecord(inputs);
  record.built = {
    halves: Object.keys(inputs.halves), groupsFile: inputs.groupsPresent, groups: inputs.groups.length,
    individual: inputs.records.length, keptApart: inputs.records.filter((r) => r.why).length, flags: inputs.flags.length,
    forms: inputs.forms.length,
  };
  writeAtomic(concernRecordPath(P), JSON.stringify(record, null, 2) + "\n");
  return record;
}

export const readConcernRecord = (P) => readJsonOr(concernRecordPath(P));

/**
 * A REBUILD AFTER THE EVIDENCE MOVED KEEPS WHAT STILL STANDS. Each concern of the rebuilt record whose fingerprint as built
 * matches the held one keeps the held concern whole (its decision, its splits, the writer's and the review's entries, and for
 * a register group still in parts, the parts it has run and what they named and split out); a
 * concern whose evidence changed, or is new, is undecided again, and so is anything joined to or from it, since a join
 * moved its pages. The run's own decisions are kept, for the step to revise with the concerns it decides again. Returns the
 * record and the keys left to decide. PURE.
 */
export function carryDecisions(held, rebuilt) {
  const heldBy = new Map((held?.concerns ?? []).map((c) => [c.concernKey, c]));
  const changed = new Set();
  for (const c of rebuilt.concerns) {
    const h = heldBy.get(c.concernKey);
    // A REGISTER GROUP PART-WAY THROUGH ITS PARTS is kept as it stands where its evidence is unchanged: the parts it has run,
    // the filing each named and the filings it split out, decided there, are finished work (decision-batches.mjs).
    const inParts = Boolean(h && !h.decision && isInParts(h));
    if (!h || !h.builtHash || h.builtHash !== c.builtHash || (!h.decision && !inParts)) changed.add(c.concernKey);
  }
  // THE CONCERNS SPLIT OUT OF A CONCERN THAT CHANGED GO WITH IT: they are not carried (below), and the concern is decided
  // again whole. A concern joined to one of them is joined to a concern that changed, so the join rule hands it back too.
  for (const h of held?.concerns ?? []) if (h.splitFrom && changed.has(h.splitFrom.key)) changed.add(h.concernKey);
  // A join ties two concerns: if either side changed, both are decided again.
  let grew = true;
  while (grew) {
    grew = false;
    for (const h of held?.concerns ?? []) {
      if (h.decision?.outcome !== "joined") continue;
      const pair = [h.concernKey, h.decision.into];
      if (pair.some((k) => changed.has(k)) && !pair.every((k) => changed.has(k))) { pair.forEach((k) => changed.add(k)); grew = true; }
    }
  }
  const concerns = [];
  for (const c of rebuilt.concerns) {
    if (changed.has(c.concernKey)) { concerns.push(c); continue; }
    concerns.push(heldBy.get(c.concernKey));
    // The concerns split out of a kept concern stay with it, each as a concern of its own: one a record saved by an
    // earlier build gave its group's parts keeps none of them.
    for (const h of held.concerns) if (h.splitFrom?.key === c.concernKey) concerns.push(h.parts === undefined ? h : withoutParts(h));
  }
  const keys = [...changed].filter((k) => concerns.some((c) => c.concernKey === k));
  return { record: { ...rebuilt, concerns, run: held?.run ?? null, ...(held?.runReview ? { runReview: held.runReview } : {}), history: [...(held?.history ?? []), ...keys.map((k) => ({ concernKey: k, rebuilt: "evidence-changed", decision: heldBy.get(k)?.decision ?? null }))] }, keys };
}

const withoutParts = (c) => { const { parts, ...rest } = c; return rest; };

/** Rebuild the record from the run's files as they now stand, keeping every decision that still stands. IMPURE. */
export function rebuildKeepingDecisions(P, ctx = {}) {
  const held = readConcernRecord(P);
  const inputs = readConcernInputs(P, ctx);
  const rebuilt = buildConcernRecord(inputs);
  const { record, keys } = held ? carryDecisions(held, rebuilt) : { record: rebuilt, keys: rebuilt.concerns.map((c) => c.concernKey) };
  record.built = { ...(held?.built ?? {}), rebuiltAt: "stale-repair", groupsFile: inputs.groupsPresent };
  keep(P, record);
  return { record, keys };
}
/** The concerns the review returned to the deciding step and that are not yet decided again. PURE. */
export const returnedConcernKeys = (record) => (record?.concerns ?? []).filter((c) => c.review?.verdict === "returned" && !c.decision).map((c) => c.concernKey);
/** The question the review returned the run's own decisions with, while they are not yet sent again; null otherwise. PURE. */
export const runReturnedWith = (record) => (record && !record.run && record.runReview?.verdict === "returned" ? String(record.runReview.question ?? "") || "(no question)" : null);
const keep = (P, record) => writeAtomic(concernRecordPath(P), JSON.stringify(record, null, 2) + "\n");

/**
 * The filings the decisions end, as the recall join reads them (recall-reconciliation.mjs `decision`): every record of a
 * concern decided as a finding or a set-aside, or joined into one that was, by name; and every record of a register
 * group so decided, by its group. Lower-cased, in the register's own form and normalised. Empty without a record. IMPURE.
 */
export function decisionRecallEndings(P) {
  const byName = new Set(), byGroup = new Set();
  const record = readConcernRecord(P);
  const decided = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c.decision]));
  const ends = (d) => d && (d.outcome === "finding" || d.outcome === "set-aside" || (d.outcome === "joined" && ends(decided.get(d.into))));
  const add = (set, u) => { if (!u) return; set.add(String(u).toLowerCase()); const n = normalizeRecordUri(u); if (n) set.add(n.toLowerCase()); };
  for (const c of record?.concerns ?? []) {
    if (!ends(c.decision)) continue;
    for (const r of c.evidence?.records ?? []) add(byName, r.uri);
    for (const g of c.evidence?.groups ?? []) for (const u of g.recordIds ?? []) add(byGroup, u);
  }
  return { byName, byGroup };
}

/**
 * THE FLOORS AS THE DECISION ANSWERED THEM, in the shape the floor duty reconciles (floor-duty.mjs reconcileFloorDuty):
 * `placements`, one entry per concern decided as a finding (or joined into one), naming every record it covers with the
 * decision's reason; and `groundOf`, the decision's reason for a record whose concern was set aside. null where the run
 * holds no concern record, which is every run off the one-decision route. IMPURE (reads the record).
 */
export function decisionFloorInputs(P) {
  const record = readConcernRecord(P);
  if (!record || !Array.isArray(record.concerns)) return null;
  const byKey = new Map(record.concerns.map((c) => [c.concernKey, c]));
  const settle = (c) => (c?.decision?.outcome === "joined" ? byKey.get(c.decision.into) ?? null : c);
  const uris = (c) => [...(c.evidence?.records ?? []).map((r) => r.uri), ...(c.evidence?.groups ?? []).flatMap((g) => g.recordIds ?? [])].filter(Boolean);
  const placements = [], setAside = new Map();
  for (const c of record.concerns) {
    const host = settle(c), d = host?.decision;
    if (!d) continue;
    const why = String(d.changesAdvice?.why ?? "").trim();
    if (d.outcome === "finding") placements.push({ records: uris(c), tier: `decision:${d.band}`, reason: why || `decided ${d.band}`, concern: host.concernKey });
    else if (d.outcome === "set-aside") for (const u of uris(c)) setAside.set(String(u).trim().toLowerCase(), { uri: u, ground: why, by: "decision", concern: host.concernKey });
  }
  return { placements, groundOf: (u) => setAside.get(String(u ?? "").trim().toLowerCase()) ?? null };
}

// ── The three calls ─────────────────────────────────────────────────────────────────────────────────────────

const undecided = (record) => record.concerns.filter((c) => !c.decision).map((c) => c.concernKey);

/** A reading-log row of the deciding step's own sessions (stage-dispatch.mjs `stageSessionKey`), or of none named. PURE. */
export const isDecisionRow = (row) => !row?.session || /-concern-decision(?:$|[-_.])/.test(String(row.session));

/**
 * WHAT THE DECIDING STEP HAS READ, from the run's reading log: the records whose body it opened (band_record), the records
 * whose goods reached it whole, and the lines the band tools showed it (band_shape parts, band_lookup group pages). Only
 * its own sessions count: what placement or the writer read is not read by the decision. A log that cannot be read shows
 * nothing read. IMPURE (reads the log).
 *
 * A RECORD'S GOODS ARE READ when they reached the decision whole: its goods view (`goods: true`) with every part of the
 * view, or the whole record, every part of it. One part of a record served in parts is not its goods read: a first
 * part can hold the goods in other languages and none of the English. A goods view of a body that is not a record shows
 * no goods, so it reads none. A record is one the run cannot serve only by a reason that says so (goods-evidence.mjs
 * `recordNotServed`): a record a batch left out, or one asked for wrongly, is still to be read.
 */
export function decisionReading(P, { session = null } = {}) {
  const rows = [];
  let text = "";
  try { text = existsSync(P.readingLog) ? readFileSync(P.readingLog, "utf8") : ""; } catch { text = ""; }
  for (const ln of text.split("\n")) {
    if (!ln.trim()) continue;
    let r; try { r = JSON.parse(ln); } catch { continue; }
    if (isDecisionRow(r)) rows.push(r);
  }
  const all = readingOf(rows);
  if (!session) return all;
  // IN A RUN DECIDED IN SESSIONS, A READ COUNTS FOR THE DECISION THE SESSION THAT MADE IT SENDS. A concern is decided with
  // what its own session read, the goods the driver served it there included. A register group in parts is also decided
  // with what each of its parts' sessions read. A concern split out of a group is not decided with what the group's
  // sessions read: it is served its own filings' goods where it is decided. A row with no session counts wherever it
  // stands, as before sessions.
  const groupSessions = new Map();
  for (const r of rows) if (r?.served_with && String(r.concern ?? "").startsWith("group:") && r.session) groupSessions.set(r.concern, (groupSessions.get(r.concern) ?? new Set()).add(r.session));
  const scoped = new Map();
  const forConcern = (key) => {
    if (!scoped.has(key)) {
      const its = groupSessions.get(key) ?? new Set();
      scoped.set(key, readingOf(rows.filter((r) => !r?.session || r.session === session || its.has(r.session))));
    }
    return scoped.get(key);
  };
  return { ...all, for: forConcern };
}

/** What a set of the decision's reading-log rows read (decisionReading). PURE. */
function readingOf(rows) {
  const opened = openedRecordIds(rows);
  const served = new Set(), shownRecords = new Set(opened), unavailable = new Set();
  const key = (u) => normalizeRecordUri(u) || String(u ?? "");
  // Per record, the parts of its goods view and of the whole record that reached the step.
  const reads = new Map();
  for (const r of rows) {
    if (r?.ok === true) {
      for (const k of Array.isArray(r.served_lines) ? r.served_lines : []) served.add(k);
      for (const id of Array.isArray(r.served) ? r.served : []) shownRecords.add(key(id));
    }
    // A record the step asked for and the run holds no body of: tried, and not readable this run. Its goods cannot be
    // opened whatever the step does, so the decision names it as goods not read instead (concern-record.mjs).
    if (recordNotServed(r) && r?.args?.record_id) unavailable.add(key(r.args.record_id));
    if (r?.tool !== "band_record" || r.ok !== true || !r?.args?.record_id) continue;
    const view = r.args.goods === true ? "goods" : "record";
    if (view === "goods" && r.goods_view === "unparsable") continue;
    const n = Math.max(1, Math.floor(Number(r.args.parts ?? r.parts ?? 1)) || 1), part = Math.max(1, Math.floor(Number(r.args.part ?? r.part ?? 1)) || 1);
    const at = reads.get(key(r.args.record_id)) ?? {};
    const v = at[view] ?? { n, parts: new Set() };
    v.n = Math.max(v.n, n); v.parts.add(part);
    at[view] = v; reads.set(key(r.args.record_id), at);
  }
  for (const id of opened) unavailable.delete(id);
  const whole = (v) => Boolean(v) && Array.from({ length: v.n }, (_, i) => i + 1).every((p) => v.parts.has(p));
  const goodsRead = new Set([...reads].filter(([, at]) => whole(at.goods) || whole(at.record)).map(([k]) => k));
  // What reached the step of a record whose goods it has not read, said in the refusal so the step reads only the rest.
  const partRead = (u) => {
    const at = reads.get(key(u));
    const say = (v, what) => `${[...v.parts].sort((a, b) => a - b).join(", ")} of ${v.n} parts of its ${what} read`;
    return !at || goodsRead.has(key(u)) ? null : [at.goods ? say(at.goods, "goods") : null, at.record ? say(at.record, "record") : null].filter(Boolean).join("; ") || null;
  };
  return {
    opened: opened.size, goodsRead: goodsRead.size, served: served.size, unavailable: unavailable.size,
    unreadGoods: (g) => goodsUnread(g, goodsRead),
    unavailableGoods: (g) => goodsUnread(g, goodsRead).filter((id) => unavailable.has(key(id))),
    unreadRecords: (uris) => (uris ?? []).filter((u) => !goodsRead.has(key(u))),
    unavailableRecords: (uris) => (uris ?? []).filter((u) => !goodsRead.has(key(u)) && unavailable.has(key(u))),
    partRead,
    unreadLines: (g) => {
      const onLine = new Map();
      for (const [rec, line] of Object.entries(g?.lineOfRecord ?? {})) if (line) onLine.set(line, [...(onLine.get(line) ?? []), key(rec)]);
      return (g?.lineKeys ?? []).filter((k) => !served.has(k) && !(onLine.get(k) ?? []).some((id) => shownRecords.has(id)));
    },
  };
}

/**
 * The deciding step's call: a batch of decisions, and the run's own decisions once. Standing decisions are kept
 * whatever else in the batch is refused; the answer names every refusal and every concern still undecided, so the
 * step can finish inside its turn. IMPURE (reads and writes the record).
 */
export function recordConcernDecisionsCall(P, params = {}) {
  const record = readConcernRecord(P);
  if (!record) return { error: `no ${CONCERN_RECORD_FILE} in this run — the driver builds it before this step` };
  // A SESSION HANDED A BATCH decides that batch (decision-batches.mjs): what it names from outside is served to it first.
  const scope = readBatchScope(P.runDir);
  if (scope) return batchDecisionsCall(P, record, params, scope);
  const decisions = Array.isArray(params.decisions) ? params.decisions : [];
  const { record: next, refusals } = applyDecisions(record, decisions, params.run ?? undefined, decisionReading(P), ratingContext(P));
  // A batch decides some concerns; "no decision" on the rest is the open list, not a refusal of this call.
  const real = refusals.filter((r) => !(r.problems.length === 1 && r.problems[0] === "no decision"));
  keep(P, next);
  const open = undecided(next);
  return {
    accepted: decisions.length - real.filter((r) => r.concernKey).length,
    refused: real,
    undecided: open.length, undecidedKeys: open.slice(0, 200),
    runDecided: !!next.run,
  };
}

// ── A batch's call ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A concern outside the batch, served with its goods (design's text). */
export const NOT_IN_BATCH = (k) => `${k} is not in this batch. It is served below with its goods and is now part of this batch: send the decision again with its items in view`;
/** The records a served concern did not fit in the answer with (design's text). */
export const DID_NOT_FIT = (n, ids) => `${n} of its live records did not fit in this answer: read each with band_record {"record_id": "<uri>", "goods": true} before you send the decision again (${ids.join(", ")})`;
/** A group in parts answered before its last part (design's text). */
export const ANSWERED_BEFORE_LAST_PART = (g) => `${g} is answered in its last part. In this part, split out what would change the advice on its own, and name \`nearest\``;
/** A part that names no filing under `nearest` (design's text). */
export const PART_NAMES_NONE = (k, g) => `part ${k} of ${g} names no filing under \`nearest\`: name the filing of this part that stays in the group and whose goods sit nearest the client's offer, with its term quoted`;
/** A `nearest` filing that is not this part's, or does not stay in the group (design's text). */
export const NOT_OF_THIS_PART = (id) => `\`nearest\` names ${id}, which is not a filing of this part that stays in the group`;
/** The run's own decisions sent from a batch (the step message's words). */
export const RUN_AFTER_EVERY_BATCH = "The run's own decisions (`run`) are sent once, after every batch.";

/** The tool's answer size, as the band tools are given it: five sixths of the engine's, else the band tools' own part size. */
const answerChars = () => Math.max(4096, answerBudget() ? Math.floor(answerBudget() / 1.2) : 70000);
const recKey = (u) => (normalizeRecordUri(u) || String(u ?? "")).toLowerCase();

/**
 * THE CALL OF A SESSION HANDED A BATCH. It decides the concerns of its batch, and any it names from outside: a decision on,
 * or a join that takes in, a concern outside the batch is refused once, and that concern is served in the answer with its
 * goods, logged as read by this session, and from then on is part of the batch. A concern split out here joins the batch.
 * In a part of a register group that is not its last, the group is not answered: its entry takes filings out with \`split\`
 * and names, under \`nearest\`, the filing of the part that stays in the group nearest the offer, its term quoted. The run's
 * own decisions are sent once, after every batch, and only where the scope says so. The answer lists only the batch's
 * undecided concerns. IMPURE (reads and writes the record, the scope and the reading log).
 */
export function batchDecisionsCall(P, record, params, scope) {
  const decisions = Array.isArray(params.decisions) ? params.decisions : [];
  const session = String(process.env.CLEAROTRON_GATHER_SESSION_KEY ?? scope.session ?? "");
  const classes = batchClasses(P.runDir);
  const keys = new Set(scope.keys ?? []);
  const part = scope.part ?? null, lastPart = part && part.k >= part.of;
  const inScope = (k) => keys.has(k) || (part && k === part.group);
  const pulled = [], early = [], served = [];
  const pull = (k) => {
    if (inScope(k) || pulled.includes(k)) return;
    const c = record.concerns.find((x) => x.concernKey === k);
    if (!c) return;
    pulled.push(k); keys.add(k);
    const s = concernAsServed(P.runDir, record, c, classes);
    served.push(s);
  };
  const kept = [];
  for (const d of decisions) {
    const k = d?.concernKey;
    const outside = [k, ...(Array.isArray(d?.join?.keys) ? d.join.keys : [])].filter((x) => x && record.concerns.some((c) => c.concernKey === x) && !inScope(x));
    if (outside.length) { outside.forEach(pull); early.push({ concernKey: k ?? null, problems: outside.map(NOT_IN_BATCH) }); continue; }
    kept.push(d);
  }
  // A part of a group that is not its last: the group's entry takes filings out and names the nearest that stays.
  let partEntry = null;
  const rating = ratingContext(P);
  if (part && !lastPart) {
    const i = kept.findIndex((d) => d?.concernKey === part.group);
    if (i >= 0) {
      const d = kept[i];
      kept.splice(i, 1);
      if (d.outcome !== undefined && d.outcome !== null) early.push({ concernKey: part.group, problems: [ANSWERED_BEFORE_LAST_PART(part.group)] });
      else partEntry = d;
    }
  }
  const run = scope.run === "refused" ? undefined : params.run ?? undefined;
  if (params.run !== undefined && scope.run === "refused") early.push({ concernKey: null, problems: [RUN_AFTER_EVERY_BATCH] });
  const parts = [];
  let base = record;
  if (partEntry) {
    const problems = partProblems(P, base, part, partEntry, rating);
    if (problems.length) early.push({ concernKey: part.group, problems });
    else if (Array.isArray(partEntry.split) && partEntry.split.length) {
      // The splits are the decision's own (applyDecisions): applied here alone, the group's answer still to come.
      const { record: split, refusals } = applyDecisions(base, [{ concernKey: part.group, split: partEntry.split }], undefined, null, null);
      // The group's own answer is refused for want of an outcome, as it must be here; any other refusal is a split's.
      const real = refusals.filter((r) => r.concernKey === part.group && !(r.problems.length === 1 && r.problems[0] === "no decision") && !r.problems.some((x) => x.startsWith("outcome must be one of")));
      if (real.length) early.push(...real); else base = split;
    }
    if (!problems.length) parts.push(termEntries(partEntry.nearest));
  }
  const { record: next, refusals } = applyDecisions(base, kept, run, decisionReading(P, { session }), rating);
  if (parts.length) {
    const g = next.concerns.find((c) => c.concernKey === part.group);
    if (g) g.parts = { ...(g.parts ?? {}), named: { ...(g.parts?.named ?? {}), [part.k]: parts[0] } };
  }
  // The concerns split out in this call are this batch's: decided here, with their filings in view.
  for (const c of next.concerns) if (c.splitFrom && !record.concerns.some((x) => x.concernKey === c.concernKey)) keys.add(c.concernKey);
  keep(P, next);
  keepBatchScope(P.runDir, { ...scope, keys: [...keys] });
  const servedAnswer = served.length ? servedConcernAnswer(served, answerChars(), DID_NOT_FIT) : null;
  if (servedAnswer) logServedAsRead(P.runDir, session, { concerns: servedAnswer.concerns }, classes);
  const mine = (k) => keys.has(k) || (lastPart && k === part.group);
  // A batch owes no run decisions unless its scope says so: their absence is no refusal of this call.
  const runOwed = scope.run === "owed";
  const real = refusals.filter((r) => !(r.problems.length === 1 && r.problems[0] === "no decision"))
    .filter((r) => runOwed || r.concernKey || !(r.problems.length === 1 && r.problems[0] === "the run's own decisions are missing"))
    .filter((r) => !r.concernKey || mine(r.concernKey) || kept.some((d) => d?.concernKey === r.concernKey));
  const open = next.concerns.filter((c) => mine(c.concernKey) && !c.decision).map((c) => c.concernKey);
  const owesNearest = part && !lastPart && !next.concerns.find((c) => c.concernKey === part.group)?.parts?.named?.[part.k];
  const answer = {
    accepted: kept.length - real.filter((r) => r.concernKey && kept.some((d) => d?.concernKey === r.concernKey)).length,
    refused: [...early, ...real],
    undecided: open.length, undecidedKeys: open.slice(0, 200),
    ...(part ? { part: `${part.k} of ${part.of} of ${part.group}`, ...(owesNearest ? { nearestOwed: true } : {}) } : {}),
    runDecided: !!next.run,
  };
  return servedAnswer ? { ...answer, served: servedAnswer.text } : answer;
}

/**
 * What a part's entry lacks, [] when nothing: at least one filing under \`nearest\`, each a filing of this part that stays in
 * the group (not one its splits take out), a live registration, with its term found in that filing's own goods. PURE given
 * the run's files (through \`rating.filing\`).
 */
function partProblems(P, record, part, d, rating) {
  const g = record.concerns.find((c) => c.concernKey === part.group);
  const slice = new Set((g?.parts?.slices?.[part.k - 1] ?? []).map(recKey));
  const leaving = new Set((Array.isArray(d.split) ? d.split : []).flatMap((x) => (Array.isArray(x?.records) ? x.records : [])).map(recKey));
  const stays = (u) => slice.has(recKey(u)) && !leaving.has(recKey(u)) && (g?.evidence?.groups ?? []).some((x) => (x.recordIds ?? []).some((r) => recKey(r) === recKey(u)));
  const named = termEntries(d.nearest);
  if (!named.length) return [PART_NAMES_NONE(part.k, part.group)];
  const p = [];
  for (const t of named) {
    if (!stays(t.record)) { p.push(NOT_OF_THIS_PART(t.record || "no record")); continue; }
    const f = rating.filing(t.record, null);
    if (!isLiveRegistration(f.kind)) { p.push(NOT_OF_THIS_PART(t.record)); continue; }
    if (f.held && f.listed && !quoteFound(t.term, f.texts)) p.push(TERM_NOT_IN_FILING(t.record, null));
  }
  return p;
}

/**
 * The writer's call: its contests. Its write-up choice travels on each finding (`write_up`) and is read from the
 * findings after the writer, with `syncWriterFromFindings`. IMPURE.
 */
export function recordWriteUpsCall(P, params = {}) {
  const record = readConcernRecord(P);
  if (!record) return { error: `no ${CONCERN_RECORD_FILE} in this run` };
  const { record: next, refusals } = applyContests(record, Array.isArray(params.contests) ? params.contests : []);
  keep(P, next);
  return { refused: refusals, contested: next.concerns.filter((c) => c.writer?.contest).map((c) => c.concernKey) };
}

/** After the writer: each decided finding's write-up, from the finding that writes it, and what is owed. IMPURE. */
export function syncWriterFromFindings(P, findingsDoc) {
  const record = readConcernRecord(P);
  if (!record) return { refusals: [] };
  const findings = Array.isArray(findingsDoc?.findings) ? findingsDoc.findings : [];
  const { record: next, refusals } = applyWriterEntries(record, writerEntriesFromFindings(findings));
  keep(P, next);
  return { refusals };
}

/**
 * NEW GOODS TEXT GOES BACK TO THE DECISION. A delivered finding that rested on a record whose goods were cut or unread,
 * and that the run now holds whole, was decided on less than the record says: its concern is returned to the decision
 * with the record and the goods it now has, as a review's return is (concern-record.mjs applyReview). Matched by the
 * record, in the concern's own records or its groups, never by a finding's number. Returns the keys returned. IMPURE.
 */
export function returnForNewGoods(P, faults = []) {
  const record = readConcernRecord(P);
  if (!record) return [];
  const key = (u) => (normalizeRecordUri(u) || String(u ?? "")).toLowerCase();
  const verdicts = new Map();
  for (const f of faults) {
    const u = key(f?.uri);
    if (!u) continue;
    const c = record.concerns.find((x) => x.decision && x.decision.outcome !== "joined"
      && [...(x.evidence?.records ?? []).map((r) => r.uri), ...(x.evidence?.groups ?? []).flatMap((g) => g.recordIds ?? [])].some((r) => key(r) === u));
    if (!c) continue;
    const goods = (Array.isArray(f.goods) ? f.goods : []).map((g) => String(g?.text ?? g?.goods ?? g ?? "").trim()).filter(Boolean);
    const q = `the complete goods statement of ${f.uri} is now held (it was ${f.state ?? "cut"} when this was decided)${goods.length ? `: ${goods.join(" | ").slice(0, 1500)}` : ""}`;
    const v = verdicts.get(c.concernKey);
    verdicts.set(c.concernKey, { concernKey: c.concernKey, verdict: "returned", question: v ? `${v.question}; ${q}` : q });
  }
  if (!verdicts.size) return [];
  const { record: next, returned } = applyReview(record, [...verdicts.values()]);
  keep(P, next);
  return returned;
}

/**
 * The concerns decided again, as the writer's repair is handed them: each with its decision now, and under it what moved
 * since the decision its finding was written from (returned-decisions.mjs movedLine). PURE.
 */
export const redecidedForWriter = (record, keys = []) => (record?.concerns ?? []).filter((c) => keys.includes(c.concernKey))
  .map((c, i, all) => [renderConcern(c, i, all), movedLine(record, c)].filter(Boolean).join("\n")).join("\n");
/** The run's own decisions as the writer's repair is handed them after they were sent again: the overall position. PURE. */
export const redecidedRunForWriter = (record) => Object.entries(record?.run?.overallPosition ?? {})
  .map(([k, a]) => `  ${k}: ${a?.token ?? "—"} — ${String(a?.read ?? "").trim()}`).join("\n");

/** The review's call: upheld, returned to the deciding step with a question, or a writing defect for the writer. IMPURE. */
export function recordConcernReviewCall(P, params = {}) {
  const record = readConcernRecord(P);
  if (!record) return { error: `no ${CONCERN_RECORD_FILE} in this run` };
  const { record: next, refusals, returned } = applyReview(record, Array.isArray(params.verdicts) ? params.verdicts : []);
  keep(P, next);
  return { refused: refusals, returned };
}

/**
 * After the writer: where the delivered findings and four answers contradict the decisions. Kept beside the record and
 * returned, so the review is handed them and the run can send a concern back. IMPURE.
 */
export function checkWriterAgainstDecisions(P, findingsDoc) {
  const record = readConcernRecord(P);
  if (!record) return [];
  const findings = Array.isArray(findingsDoc?.findings) ? findingsDoc.findings : [];
  const out = [...writerContradictions(record, findings), ...positionContradictions(record, findingsDoc?.four_answers ?? null)];
  const decidedSufficient = record.run?.coverageJudgement?.sufficient;
  const writtenSufficient = findingsDoc?.coverage_judgment?.sufficient;
  if (typeof decidedSufficient === "boolean" && writtenSufficient !== decidedSufficient) {
    out.push({ concernKey: null, kind: "coverage-changed", detail: `decided ${decidedSufficient ? "sufficient" : "not sufficient"}, written ${writtenSufficient === undefined ? "none" : writtenSufficient ? "sufficient" : "not sufficient"}` });
  }
  writeAtomic(driverDir(P.runDir, CONCERN_CONTRADICTIONS_FILE), JSON.stringify({ contradictions: out }, null, 2) + "\n");
  return out;
}

// ── What each step is handed ────────────────────────────────────────────────────────────────────────────────

/**
 * The record with every owner check the run holds riding the concern it bears on, in the lines the deciding step reads
 * (decision-owner-checks.mjs): the answer, or "no answer" with its cause. A check rides a concern that names its owner or
 * holds one of its filings, and no other; a concern no check bears on carries nothing, so no absence is printed for it.
 * The writer is handed the same lines wherever it reads a decision, so an unanswered check reaches it as unanswered.
 * IMPURE (reads the run's checks and their answers).
 */
export function withHeldChecks(P, record) {
  if (!record || !Array.isArray(record.concerns)) return record;
  const { checks, answerOf } = heldOwnerCheckRows(P);
  if (!checks.length) return record;
  return { ...record, concerns: record.concerns.map((c) => {
    // Each held check carries the id the run gave it (owner-use-check.mjs withCheckIds), so a ground can cite it. A
    // concern holds the checks of the concerns joined into it as well, as it holds their pages and records.
    const held = checksOn(c, joinedInto(record, c), checks).map((k) => `  ${k.checkId} ${renderHeldCheck(k, k.ok ? answerOf(k.payloadFile) : null).trimStart()}`);
    return held.length ? { ...c, heldChecks: held } : c;
  }) };
}

/** The checks that bear on a concern, or on any of `also` (the concerns a join brings into it), once each, in the run's order. PURE. */
const checksOn = (c, also, checks) => checks.filter((k) => [c, ...also].some((x) => checksForConcern(x, [k]).length));
/** The concerns joined into `c`. PURE. */
const joinedInto = (record, c) => (record?.concerns ?? []).filter((x) => x.decision?.outcome === "joined" && x.decision.into === c.concernKey);

/**
 * A concern's held checks as a ground cites them: each by the id the run gave it, whose owner, and whether it gave an
 * answer. `also` are the concerns its join takes in or holds, whose checks it holds with their pages and records. IMPURE.
 */
export function heldCheckIds(P) {
  const { checks } = heldOwnerCheckRows(P);
  return (c, also = []) => checksOn(c, also, checks).map((k) => ({ id: k.checkId, owner: k.owner ?? null, answered: Boolean(k.ok) }));
}

/**
 * The line an owner check's reply ends with (design's text): the id a ground cites it by on each concern it bears on, so an
 * answer given in this session is citable as one held before it. Empty when it bears on no concern undecided or decided
 * for itself. IMPURE (reads the run's concern record).
 */
export function checkCitedAs(P, row) {
  const record = readConcernRecord(P);
  if (!row?.checkId || !Array.isArray(record?.concerns)) return "";
  // A check on a concern joined into another is cited on the concern that holds it.
  const on = [...new Set(record.concerns.filter((c) => checksForConcern(c, [row]).length)
    .map((c) => (c.decision?.outcome === "joined" ? c.decision.into : c.concernKey)).filter(Boolean))];
  return on.length ? `A ground on ${on.join(" or ")} cites this check as ${row.checkId}` : "";
}

/**
 * What a finding's grounds are held to (concern-record.mjs `groundsProblems`): the inputs the run's frozen framework
 * method rates, and each concern's held checks. A run whose framework states no method rates by its band alone, and owes
 * no grounds. IMPURE (reads the run's frozen framework and method).
 */
export function ratingContext(P) {
  let manifest = null;
  try { manifest = JSON.parse(readFileSync(P.framework ?? paths(P.runDir).framework, "utf8")); } catch { manifest = null; }
  const method = manifest ? readFrozenMethod(driverDir(P.runDir, FROZEN_METHOD_FILE), manifest).method : null;
  const inputs = Array.isArray(method?.inputs) ? method.inputs.map((i) => ({ label: i.label, values: [...i.values], ordered: i.ordered === true })) : [];
  // Each filing a level cites, as its own record says it is (held-records.mjs heldFiling): read once per call.
  const classes = batchClasses(P.runDir), filings = new Map();
  const filing = (uri, fallbackStatus = null) => {
    const k = recKey(uri);
    if (!filings.has(k)) filings.set(k, heldFiling(P.runDir, uri, { classes, fallbackStatus }));
    return filings.get(k);
  };
  return { inputs, heldChecks: heldCheckIds(P), filing };
}

/** The record as the deciding step reads it: inline when it fits, else the file it reads in parts. IMPURE (writes the view). */
export function concernRecordForDecision(P, { only = null } = {}) {
  const record = readConcernRecord(P);
  if (!record) return { text: "", bytes: 0, concerns: 0, unverified: 0, file: null };
  const shown = only ? record.concerns.filter((c) => only.includes(c.concernKey)) : record.concerns;
  // What each concern still owes of its reading, as the step's reads stand when it is handed the record: the same count the
  // refusal gives, so the view never asks again for goods already read.
  const reading = decisionReading(P);
  const owing = (c) => ({ records: recordReadingOwed(c, reading, c.decision).flatMap((o) => o.ids),
    groups: Object.fromEntries((c.evidence?.groups ?? []).map((g) => [g.id, reading.unreadGoods(g)])) });
  const view = withHeldChecks(P, { ...record, concerns: shown.map((c) => ({ ...c, readOwed: owing(c) })) });
  const r = renderConcernRecord(view);
  const file = driverDir(P.runDir, "concern-record.txt");
  writeAtomic(file, r.text + "\n");
  return { ...r, file, inline: r.bytes <= INLINE_RECORD_BYTES };
}

/**
 * THE CLIENT'S FORMS AS THE REGISTER SEARCHES LEFT THEM, word for word as the session for the run's own decisions reads
 * them (decision-batches.mjs runDecisionsView), for the writer and the review. A form the register refused in its own
 * script and searched by its Latin spelling reaches them as the decision holds it, searched, with that reason; a form no
 * search asked, as not searched, with why. The register's refusals stay in the coverage ledger they read as before. ""
 * where the record holds no forms. PURE.
 */
export const formsBlock = (record) => (Array.isArray(record?.forms) && record.forms.length ? renderConcernRecord({ ...record, concerns: [] }).text.trim() : "");

/**
 * HOW THE WRITER READS THE FORMS BLOCK (design's text, kind P: an instruction on reading its own input, never a sentence a
 * client reads). A writer that had the register's refusals in view took a refused script question for an unsearched form;
 * and a form searched only by its Latin spelling must not be reported as searched in its own script either.
 */
export const FORMS_READING = "Report what was searched from this list as it stands. A form whose state is searched-found or searched-negative was searched; where it was searched only by its Latin spelling, say that, and claim no search in its own script. A question the register refused in another script does not make that form unsearched. Call a form not searched only where its state is not-searched, asked but unanswered where it is no-answer, and counted but not read where it is counted-not-read. Where an earlier stage's notes say a form was refused or has no register read, this list is the later record and rules on whether it was searched.";

/** The forms block as the writer is handed it: the decision's own block, with how to read it directly under its header. "" without forms. PURE. */
export function writerFormsBlock(record) {
  const block = formsBlock(record);
  if (!block) return "";
  const [header, ...rows] = block.split("\n");
  return [header, FORMS_READING, ...rows].join("\n");
}

// ── THE WRITER'S DECISIONS, BOUNDED ─────────────────────────────────────────────────────────────────────────────────
//
// The writer is handed every decided concern, findings first. On a product that takes no groups, each owner is its own
// concern, so a crowded register can give the record more than a thousand concerns, nearly all set aside, and their blocks
// together outgrow what one session can hold. So the block the writer is sent is bounded by `WRITER_DECISIONS_BUDGET_TOKENS`,
// counted by `estimateTokens`: whole while it fits, byte for byte as before, and past it shortened in a fixed order until it
// does. A set-aside the review checks, one that changes the advice, one that carries a monitor and one that leaves a point
// open stay whole; the others are listed one line each with their records and their answer on the advice. Findings stay
// whole unless the findings alone exceed the budget. The whole record is written beside the run's artifacts
// (`WRITER_DECISIONS_FILE`), one concern per line led by its key in brackets, with an index of every finding's key, and the
// run-artifact search hands each line back whole. What was shortened is logged, never silent.
/** The decisions block the writer is sent, in estimated tokens: whole up to it, and shortened to fit past it. A quarter of
 *  a million leaves the smaller engine's window room for the rest of the message and the session's later turns. */
export const WRITER_DECISIONS_BUDGET_TOKENS = 250_000;
/** The whole decisions, beside the run's artifacts, whenever the writer is sent a shortened block. */
export const WRITER_DECISIONS_FILE = "concern-decisions.md";
// A file the run-artifact search reads whole (skeptic-search.mjs `maxFileBytes`, 5 MiB), with room to spare; and a line it
// hands back whole in one answer on either engine: the search cuts a line at three quarters of the engine's answer size
// (27,000 characters at Codex's 36,000 bytes), so a line is held to 20,000 bytes, whatever its script.
const SEARCHABLE_FILE_BYTES = 4 * 1024 * 1024;
const SEARCHABLE_LINE_BYTES = 20_000;
const INDEX_KEYS_PER_LINE = 40;

// A run of one kind of character, as the o200k tokenizer splits text: a word mixing letters and digits, a lower-case or
// capitalised word, a run of capitals, a run of digits, whitespace, one ASCII punctuation mark, or one character outside ASCII.
const TOKEN_RUN = /(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]+|[a-z]+|[A-Z][a-z]+|[A-Z]+(?![a-z])|[0-9]+|\s+|[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]|[^\x00-\x7f]/gu;
/**
 * An upper estimate of the tokens a text costs an engine, counted run by run, because one rate per character cannot be both
 * safe and useful: on the o200k tokenizer plain prose runs at about five characters a token, a word in capitals at about
 * 2.3, record ids and addresses at about two, and a word mixing letters and digits at about 1.6. So a word of up to three
 * letters counts one token and a longer one a token per 2.5 letters after its first; a run of capitals a token per two; a
 * run of digits a token per 2.6; a word mixing the two a token per 1.5; a punctuation mark one; a line break one, and other
 * whitespace none; a character outside ASCII what its script measured, rounded up (1 for two-byte characters, 2.5 for
 * three-byte ones such as Han and Hangul, 4 for four-byte ones). Measured in testing, 2027-01-02, on invented prose, marks,
 * keys, record addresses, hexadecimal ids, addresses of pages, record lines in Latin and in Han, and the product's manuals:
 * never below the count, at most 1.8 times it. PURE.
 */
export function estimateTokens(text) {
  let n = 0;
  for (const [s] of String(text ?? "").matchAll(TOKEN_RUN)) {
    const c = s.codePointAt(0);
    if (s.length > 1 && /[0-9]/.test(s) && /[A-Za-z]/.test(s)) n += Math.ceil(s.length / 1.5);
    else if (/^\s/.test(s)) n += (s.match(/\n/g) ?? []).length;
    else if (/^[a-z]/.test(s) || /^[A-Z][a-z]/.test(s)) n += s.length <= 3 ? 1 : Math.ceil((s.length - 1) / 2.5);
    else if (/^[A-Z]/.test(s)) n += Math.ceil(s.length / 2);
    else if (/^[0-9]/.test(s)) n += Math.ceil(s.length / 2.6);
    else if (c < 0x80) n += 1;
    else n += c < 0x800 ? 1 : c < 0x10000 ? 2.5 : 4;
  }
  return Math.ceil(n);
}

function writerHead(record) {
  const forms = writerFormsBlock(record);
  const run = record.run ?? {};
  const pos = Object.entries(run.overallPosition ?? {}).map(([k, a]) => `  ${k}: ${a?.token ?? "—"} — ${String(a?.read ?? "").trim()}`);
  return [
    `Assessment of the proposed name, as decided: ${String(run.nameAssessment ?? "").trim() || "—"}`,
    `Coverage judgement, as decided: ${run.coverageJudgement?.sufficient === false ? "not sufficient" : run.coverageJudgement?.sufficient === true ? "sufficient" : "—"}` +
      `${String(run.coverageJudgement?.reason ?? "").trim() ? `; reason: ${String(run.coverageJudgement.reason).trim()}` : ""}` +
      `${(run.coverageJudgement?.gaps ?? []).length ? ` — ${run.coverageJudgement.gaps.map((g) => `${g.gap} (${g.slice})`).join("; ")}` : ""}`,
    // The forms that judgement was decided on, as the decision read them: what was searched, by which route, and what not.
    ...(forms ? [forms] : []),
    `Overall position, as decided:`, ...pos,
  ];
}

/** The decisions as the writer reads them, whole: every decided concern, findings first, and the run's own decisions. PURE. */
export function decisionsForWriter(record) {
  return wholeBlock(record);
}
function wholeBlock(record) {
  if (!record) return "";
  const findings = record.concerns.filter((c) => c.decision?.outcome === "finding");
  const setAside = record.concerns.filter((c) => c.decision?.outcome === "set-aside");
  return [
    ...writerHead(record),
    "",
    `FINDINGS (${findings.length}), each with its decision:`,
    ...findings.map(renderConcern),
    "",
    `SET ASIDE (${setAside.length}), each with its reason:`,
    ...setAside.map(renderConcern),
  ].join("\n");
}

const flatLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const idsOf = (c) => [...(c.evidence?.records ?? []).map((r) => `${r.id} ${r.uri}`), ...(c.evidence?.pages ?? []).map((p) => `${p.id} ${p.url}`),
  ...(c.evidence?.groups ?? []).map((g) => `${g.id} ${g.groupId}`)].join(", ");
const ownerOf = (c) => flatLine(c.owner?.name) || "(no name)";
const openOf = (c) => [].concat(c.decision?.open ?? []).filter(Boolean);
/** A set-aside on one line: its key, owner and records, its answer on the advice, and what it asks to watch or leaves open. PURE. */
function setAsideLine(c, detail, ref) {
  const d = c.decision ?? {};
  const ids = idsOf(c);
  if (!detail) return `[${c.concernKey}] ${ownerOf(c)}${ids ? ` — ${ids}` : ""} — ${ref}`;
  const L = [`[${c.concernKey}] ${ownerOf(c)}${ids ? ` — ${ids}` : ""} — set aside; changes the advice: ${d.changesAdvice?.value ? "yes" : "no"} — ${flatLine(d.changesAdvice?.why)} — ${ref}`];
  if (flatLine(d.monitor)) L.push(`    monitor: ${flatLine(d.monitor)}`);
  for (const o of openOf(c)) L.push(`    open: ${flatLine(typeof o === "string" ? o : JSON.stringify(o))}`);
  return L.join("\n");
}
/** A finding on one line, when even the findings exceed the budget: its key, owner, records, band and answer on the advice. PURE. */
const findingLine = (c, ref) => `[${c.concernKey}] ${ownerOf(c)}${idsOf(c) ? ` — ${idsOf(c)}` : ""} — finding${c.decision?.band ? `, ${c.decision.band}` : ""}; changes the advice: ${c.decision?.changesAdvice?.value ? "yes" : "no"} — ${ref}`;

// What a shortened block tells the writer: it is this message that is short, not the work or the evidence, and the report
// does not say so. It speaks of the concerns listed, which are the decided ones; a concern with no decision is in no tier.
const SHORTENED_LEAD = "Each decision listed below is recorded whole in the file, as it was made; this list is shortened only to fit this message. A short line points to that decision and is not a lesser one; where a decision left something open, its record says so. The report says nothing about this list, its shortening or the file.";
const WHOLE_IN = (files) => `Every decision is in ${files.join(", ")} whole, with its reasons, grounds and coverage, on a line that begins with the reference shown with it here, such as [d12]. A long one says "part 1 of n" on that line and continues on lines that begin [d12 part 2 of n], [d12 part 3 of n] and so on: search for each of those too, exactly as written. Before you rely on or contest a decision shown here in short, search for its reference exactly as written, brackets included, with \`search_run_artifacts\`.`;
/** Each decided concern's reference in the whole record: its place in the record's list of concerns, which a later pass does
 *  not reorder, so a reference an earlier message printed names the same concern on every pass. PURE. */
const referencesOf = (record) => new Map((record?.concerns ?? []).map((c, i) => [c, i]).filter(([c]) => c.decision?.outcome === "finding" || c.decision?.outcome === "set-aside").map(([c, i]) => [c.concernKey, `[d${i + 1}]`]));
const indexLineCount = (n) => Math.ceil(n / INDEX_KEYS_PER_LINE);
/** Where the run keeps each decided concern's reference, once a pass was shortened: beside the run's own bookkeeping. */
export const WRITER_REFERENCES_FILE = "writer-decision-references.json";
/**
 * EACH KEY KEEPS ITS REFERENCE FOR THE RUN. A reference an earlier message printed must name the same decision on every
 * later pass, and a rebuild sorts the record again, moves a split-out concern beside its parent and adds or drops concerns.
 * So `held` (key → number, as the run kept it) is authoritative: a key it holds keeps its number; a decided key it lacks
 * takes the next number never given, in the record's order; a number is never given to another key, so a reference names
 * the same decision or, once that concern is gone, none. With nothing held, the numbers are the places in the record's
 * list, as the first shortened pass prints them. PURE.
 */
export function assignReferences(record, held = null) {
  const table = held && typeof held === "object" && Object.keys(held).length
    ? Object.fromEntries(Object.entries(held).filter(([, n]) => Number.isInteger(n) && n > 0))
    : Object.fromEntries([...referencesOf(record)].map(([k, ref]) => [k, Number(ref.slice(2, -1))]));
  let next = Math.max(0, ...Object.values(table)) + 1;
  for (const c of record?.concerns ?? []) {
    if (c.decision?.outcome !== "finding" && c.decision?.outcome !== "set-aside") continue;
    if (!Number.isInteger(table[c.concernKey])) table[c.concernKey] = next++;
  }
  return { table, refs: new Map(Object.entries(table).map(([k, n]) => [k, `[d${n}]`])) };
}

/** The largest k in [0, n] for which fitsAt(k) holds, where fitsAt holds for every k below one that holds; 0 when none. PURE. */
const mostThatFit = (n, fitsAt) => { let lo = 0, hi = n; while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fitsAt(mid)) lo = mid; else hi = mid - 1; } return lo; };

/**
 * THE BLOCK THE WRITER IS SENT, within `budget` estimated tokens, and the whole record it stands for. Tier 0 is the whole
 * block; tier 1 lists the plainly set-aside concerns one line each; tier 2 lists every set-aside by key, owner and records;
 * tier 3 keeps as many findings whole as fit, those that change the advice and the highest bands first, and lists the rest
 * one line each; tier 4, the floor, lists keys only, findings first, and points to the index of every finding's key. Each
 * tier is taken only when the one before it does not fit. `maxChars`, where given, is a second bound beside the budget: the
 * characters the block may take in a message the engine caps by length. Not given, the block is what the budget alone makes.
 * PURE.
 */
export function writerDecisionsPlan(record, { budget = WRITER_DECISIONS_BUDGET_TOKENS, files = [WRITER_DECISIONS_FILE], refs = null, maxChars = null } = {}) {
  if (!record) return { text: "", whole: "", tier: 0, counts: null };
  const whole = wholeBlock(record);
  const fits = (t) => estimateTokens(t) <= budget && (maxChars == null || t.length <= maxChars);
  const findings = record.concerns.filter((c) => c.decision?.outcome === "finding");
  const setAside = record.concerns.filter((c) => c.decision?.outcome === "set-aside");
  const counts = { findings: findings.length, setAside: setAside.length, findingsListed: 0, setAsideWhole: setAside.length, setAsideListed: 0, leftOut: 0 };
  if (fits(whole)) return { text: whole, whole, tier: 0, counts };
  const reviewed = new Set(reviewQueue(record).map((x) => x.concernKey));
  const keep = (c) => reviewed.has(c.concernKey) || c.decision?.changesAdvice?.value === true || Boolean(flatLine(c.decision?.monitor)) || openOf(c).length > 0;
  const kept = setAside.filter(keep), listed = setAside.filter((c) => !keep(c));
  const refMap = refs ?? referencesOf(record), ref = (c) => refMap.get(c.concernKey);
  const head = writerHead(record);
  const findingsWhole = [`FINDINGS (${findings.length}), each with its decision:`, ...findings.map(renderConcern)];
  const t1 = [...head, "", ...findingsWhole, "", SHORTENED_LEAD,
    `SET ASIDE (${setAside.length}). ${kept.length} are shown whole with their reasons: each one the review checks, that changes the advice, that carries a monitor or that leaves a point open. The other ${listed.length} are listed one line each, with their records and whether each changes the advice. ${WHOLE_IN(files)}`,
    ...kept.map(renderConcern), ...listed.map((c) => setAsideLine(c, true, ref(c)))].join("\n");
  if (fits(t1)) return { text: t1, whole, tier: 1, counts: { ...counts, setAsideWhole: kept.length, setAsideListed: listed.length } };
  const t2 = [...head, "", ...findingsWhole, "", SHORTENED_LEAD,
    `SET ASIDE (${setAside.length}), each listed by key, owner and records. The first ${kept.length} are those the review checks, that change the advice, carry a monitor or leave a point open; each of those also gives its answer on the advice, its monitor and its open points. ${WHOLE_IN(files)}`,
    ...kept.map((c) => setAsideLine(c, true, ref(c))), ...listed.map((c) => setAsideLine(c, false, ref(c)))].join("\n");
  if (fits(t2)) return { text: t2, whole, tier: 2, counts: { ...counts, setAsideWhole: 0, setAsideListed: setAside.length } };
  // TIER 3: the findings alone do not fit. Those that change the advice, then the highest bands, stay whole first.
  const rank = (c) => { const i = (record.scale ?? []).indexOf(c.decision?.band); return i < 0 ? -1 : i; };
  const ordered = findings.map((c, i) => ({ c, i })).sort((x, y) => (Number(y.c.decision?.changesAdvice?.value === true) - Number(x.c.decision?.changesAdvice?.value === true))
    || (rank(y.c) - rank(x.c)) || (x.i - y.i)).map((x) => x.c);
  const setAsideKeys = [`SET ASIDE (${setAside.length}), listed by key only. ${WHOLE_IN(files)}`, setAside.map((c) => `[${c.concernKey}] ${ref(c)}`).join(", ")];
  const compose3 = (k) => [...head, "", SHORTENED_LEAD,
    `FINDINGS (${findings.length}). ${k} are shown whole with their decision; the other ${findings.length - k} are listed one line each, with their band and whether each changes the advice. Write every finding, listed or not, and read each listed one whole before you write it. ${WHOLE_IN(files)}`,
    ...ordered.slice(0, k).map(renderConcern), ...ordered.slice(k).map((c) => findingLine(c, ref(c))), "", ...setAsideKeys].join("\n");
  const n = mostThatFit(ordered.length, (k) => fits(compose3(k)));
  const t3 = compose3(n);
  if (fits(t3)) return { text: t3, whole, tier: 3, counts: { ...counts, findingsListed: findings.length - n, setAsideWhole: 0, setAsideListed: setAside.length } };
  // TIER 4, THE FLOOR: keys only, findings first, and where every finding's key is. Should even the run's own decisions
  // exceed the budget, the block is those decisions and the pointers, and the log says it is over.
  const keys = [...ordered, ...setAside].map((c) => `[${c.concernKey}] ${ref(c)}`);
  const idx = indexLineCount(findings.length);
  const compose4 = (k) => [...head, "", SHORTENED_LEAD,
    `DECISIONS (${findings.length} findings, ${setAside.length} set aside). The keys of the first ${k} are listed below, findings first; the other ${keys.length - k} are left out of this message only. Write every finding, listed or not. The keys of all findings are on the file's index lines ${idx ? `[findings 1] to [findings ${idx}]` : "(none)"}: search for each index line exactly as written here, then for each finding by its reference. ${WHOLE_IN(files)}`,
    keys.slice(0, k).join(", ")].join("\n");
  const k = mostThatFit(keys.length, (x) => fits(compose4(x)));
  const t4 = compose4(k);
  return { text: t4, whole, tier: 4, counts: { ...counts, findingsListed: findings.length, setAsideWhole: 0, setAsideListed: setAside.length, leftOut: keys.length - k, overBudget: !fits(t4) } };
}

/** A decided concern's whole entry as the file holds it: its first line, then its decision, then what it was decided on. PURE. */
export function decisionFirst(c) {
  const L = renderConcern(c).split("\n");
  const at = L.findIndex((l) => l.startsWith("  decision: "));
  return (at > 0 ? [L[0], ...L.slice(at), ...L.slice(1, at)] : L).join(" || ");
}
/** Text cut into pieces of at most `bytes` UTF-8 bytes, never inside a character. PURE. */
function byBytes(text, bytes) {
  const out = [];
  let cur = "", n = 0;
  for (const ch of text) {
    const b = Buffer.byteLength(ch);
    if (n + b > bytes && cur) { out.push(cur); cur = ""; n = 0; }
    cur += ch; n += b;
  }
  if (cur || !out.length) out.push(cur);
  return out;
}

/**
 * THE WHOLE RECORD AS THE WRITER SEARCHES IT: the run's own decisions on the line led by `[run]`, then each decided concern
 * on a line led by its reference (`[d12]`) and its key in brackets, its decision before the evidence it was decided on, then
 * the reference and key of every finding on the index lines `[findings 1]`, `[findings 2]` …. An entry longer than a line
 * holds continues on lines led by `[d12 part 2 of n]` and so on. A reference is short, and no reference is the start of
 * another, so a search for one exactly as written returns its line alone, whatever its key. The run-artifact search hands
 * each line back whole (skeptic-search.mjs). Split across files of at most `partBytes`. PURE.
 */
export function searchableDecisions(record, { partBytes = SEARCHABLE_FILE_BYTES, lineBytes = SEARCHABLE_LINE_BYTES, atLeast = 1, refs: held = null } = {}) {
  const lines = [`[run] || ${writerHead(record).join(" || ")}`];
  const refs = held ?? referencesOf(record);
  const decided = (record?.concerns ?? []).filter((c) => (c.decision?.outcome === "finding" || c.decision?.outcome === "set-aside") && refs.has(c.concernKey));
  for (const c of decided) {
    const ref = refs.get(c.concernKey), text = decisionFirst(c);
    if (Buffer.byteLength(text) + ref.length + 4 <= lineBytes) { lines.push(`${ref} ${text}`); continue; }
    const pieces = byBytes(text, lineBytes - 40), n = pieces.length, num = ref.slice(1, -1);
    pieces.forEach((p, k) => lines.push(k === 0 ? `${ref} part 1 of ${n} || ${p}` : `[${num} part ${k + 1} of ${n}] || ${p}`));
  }
  const findingRefs = decided.filter((c) => c.decision.outcome === "finding").map((c) => `${refs.get(c.concernKey)} [${c.concernKey}]`);
  for (let i = 0; i < indexLineCount(findingRefs.length); i++) lines.push(`[findings ${i + 1}] ${findingRefs.slice(i * INDEX_KEYS_PER_LINE, (i + 1) * INDEX_KEYS_PER_LINE).join(", ")}`);
  // As many files as the size needs, and never fewer than an earlier pass named, so no file a session was told of is gone
  // and a repeated pass names the same files: each line goes to the file its place in the whole falls in.
  const total = lines.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0);
  const count = Math.max(1, atLeast, Math.ceil(total / partBytes));
  const files = Array.from({ length: count }, () => []);
  let at = 0;
  for (const l of lines) { files[Math.min(count - 1, Math.floor((at * count) / total))].push(l); at += Buffer.byteLength(l) + 1; }
  return files.map((f) => (f.length ? f.join("\n") + "\n" : "[run] || the decisions are in the other files named with this one.\n"));
}
/** The files the last shortened pass of this run wrote, as its log line names them: what the stray-file sweep expects. IMPURE. */
export function writerDecisionsFiles(runDir) {
  let rows = [];
  try { rows = readFileSync(paths(runDir).run, "utf8").split("\n"); } catch { return []; }
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!rows[i].includes('"writer-decisions-shortened"')) continue;
    try { const e = JSON.parse(rows[i]); if (e.event === "writer-decisions-shortened" && Array.isArray(e.files)) return e.files.filter((f) => DECISIONS_FILE_RE.test(f)); } catch { /* not a row */ }
  }
  return [];
}
const decisionsFileName = (i) => (i === 0 ? WRITER_DECISIONS_FILE : WRITER_DECISIONS_FILE.replace(/\.md$/, `-${i + 1}.md`));
const DECISIONS_FILE_RE = /^concern-decisions(-\d+)?\.md$/;

/**
 * THE DECISIONS BLOCK FOR A WRITER SESSION, AND THE WHOLE RECORD BESIDE IT. Whole, and no file, while the block fits the
 * budget and no earlier pass was shortened; past it, the shortened block, with the whole record written where the writer
 * searches it, from the record as it is now, and the shortening logged. Once a pass was shortened, every later pass
 * rewrites the record from the record as it is now, into at least as many files, so a session told of them earlier never
 * reads a decision that has since changed or finds a file gone. Every writer message is built here: the first pass, a pass
 * after a return, and a resumed run. A file that cannot be written throws, so a block never points at a record that is not
 * there. IMPURE.
 */
export function writerDecisions(P, record, { budget = WRITER_DECISIONS_BUDGET_TOKENS, partBytes = SEARCHABLE_FILE_BYTES, maxChars = null } = {}) {
  const runDir = P.runDir;
  const earlier = writerDecisionsFiles(runDir);
  const first = writerDecisionsPlan(record, { budget, maxChars });
  if (first.tier === 0 && !earlier.length) return first.text;
  // The references the run keeps, read, extended with any new decided concern, and kept again before any file names them.
  const refsFile = driverDir(runDir, WRITER_REFERENCES_FILE);
  let kept = null;
  try { kept = JSON.parse(readFileSync(refsFile, "utf8")); } catch { kept = null; }
  const { table, refs } = assignReferences(record, kept);
  mkdirSync(dirname(refsFile), { recursive: true });
  writeAtomic(refsFile, JSON.stringify(table) + "\n");
  const parts = searchableDecisions(record, { partBytes, atLeast: earlier.length, refs });
  const files = parts.map((_, i) => decisionsFileName(i));
  const plan = first.tier === 0 ? first : writerDecisionsPlan(record, { budget, files, refs, maxChars });
  parts.forEach((t, i) => writeAtomic(join(runDir, files[i]), t));
  runLog(runDir, { event: "writer-decisions-shortened", tier: plan.tier, budgetTokens: budget, ...(maxChars == null ? {} : { maxChars, sentChars: plan.text.length }),
    wholeTokens: estimateTokens(plan.whole), sentTokens: estimateTokens(plan.text),
    wholeBytes: Buffer.byteLength(plan.whole), sentBytes: Buffer.byteLength(plan.text), files, ...plan.counts });
  return plan.text;
}

/** What the review must see, rendered: each surfaced concern with both sides, and every contradiction found. PURE. */
export function reviewBlock(record, contradictions = []) {
  if (!record) return "";
  const q = reviewQueue(record);
  const lines = [`SURFACED CONCERNS (${q.length}): every set-aside of a concern the web reader filed under findings, every band below one stated earlier, and every contest.`];
  for (const x of q) lines.push(...renderReviewEntry(x));
  lines.push("", runDecisionsLine(record));
  // The forms the coverage judgement rests on ride with it, so the review reads the writer's coverage rows against them.
  const forms = formsBlock(record);
  if (forms) lines.push(forms);
  lines.push("", `WRITER AGAINST DECISIONS (${contradictions.length}):`, ...contradictions.map(renderContradiction));
  return lines.join("\n");
}

/** One concern as the review's list shows it (`reviewEntry`): its decision with both sides, the contest and coverage. PURE. */
export function renderReviewEntry(x) {
  const lines = [`- [${x.concernKey}] ${x.owner?.name ?? ""}${x.why?.length ? `: ${x.why.join("; ")}` : ""}. Decision: ${x.decision.outcome}${x.decision.band ? `, ${x.decision.band}` : ""} — ${x.decision.changesAdvice?.why ?? ""}`];
  lines.push(...groundsLines(x.decision));   // the grounds before the reasons: the review reads them first
  if (String(x.decision.reasons ?? "").trim()) lines.push(`    reasons: ${String(x.decision.reasons).replace(/\s+/g, " ").trim()}`);
  for (const f of x.for) lines.push(`    for ${f.id}: ${f.url ?? f.uri ?? f.text ?? f.groupId ?? ""}${f.labels?.length ? ` (${f.labels.map((l) => l.label).join("; ")})` : ""}${f.use ? ` — ${f.use}` : ""}`);
  for (const a of x.against) lines.push(`    against ${a.id}: ${a.url ?? a.uri ?? a.text ?? a.groupId ?? ""}${a.use ? ` — ${a.use}` : ""}`);
  if (x.contest) lines.push(`    contest by the writer: ${x.contest.reason}`);
  for (const k of x.coverage) lines.push(`    coverage ${k.id} ${k.kind}: ${k.status}`);
  return lines;
}
/** The run's own decisions, which the review may return by the key `run` (concern-record.mjs RUN_KEY). PURE. */
export function runDecisionsLine(record) {
  const pos = Object.entries(record?.run?.overallPosition ?? {}).map(([k, a]) => `${k} ${a?.token ?? "—"}`);
  const cov = record?.run?.coverageJudgement?.sufficient;
  const why = String(record?.run?.coverageJudgement?.reason ?? "").trim();
  return `THE RUN'S OWN DECISIONS [${RUN_KEY}]: coverage ${cov === false ? "not sufficient" : cov === true ? "sufficient" : "—"}${why ? ` (${why})` : ""}; ${pos.length ? pos.join("; ") : "no overall position"}.`;
}
export const renderContradiction = (c) => `- ${c.concernKey ?? "(run)"}: ${c.kind} — ${c.detail}`;
/** The writer-against-decisions contradictions the last check after the writer kept, [] when none or unreadable. IMPURE. */
export const readConcernContradictions = (P) => readJsonOr(driverDir(P.runDir, CONCERN_CONTRADICTIONS_FILE), {})?.contradictions ?? [];
