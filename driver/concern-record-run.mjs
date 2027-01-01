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
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

/** The decisions as the writer reads them: every decided concern, findings first, and the run's own decisions. PURE. */
export function decisionsForWriter(record) {
  if (!record) return "";
  const forms = writerFormsBlock(record);
  const findings = record.concerns.filter((c) => c.decision?.outcome === "finding");
  const setAside = record.concerns.filter((c) => c.decision?.outcome === "set-aside");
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
    "",
    `FINDINGS (${findings.length}), each with its decision:`,
    ...findings.map(renderConcern),
    "",
    `SET ASIDE (${setAside.length}), each with its reason:`,
    ...setAside.map(renderConcern),
  ].join("\n");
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
