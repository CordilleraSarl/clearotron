// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// decision-owner-checks.mjs — THE OWNER CHECKS THE ONE DECISION ASKS, and the answers the run holds, printed on each
// concern before it is decided.
//
// The decision names the owners whose trade could change the advice, as placement once did, and asks each one through
// its own tool (engine/mcp/owner-check-server.mjs). Code never chooses who is asked. The question is the owner check's
// own (owner-use-check.mjs composeOwnerQuery): the owner, its filings' marks and classes, so the same owner is asked
// the same words at every stage, in every attempt and in every run, and an identical question is asked once. Each
// answer is recorded where the writer's and the reviewer's owner blocks read it: a row in `_driver/owner-checks.json`,
// a line in `_driver/owner-check.jsonl`, the answer under `research/`.
//
// EVERY ANSWER THE RUN HOLDS IS PRINTED ON ITS CONCERN, in every decision dispatch, a re-decision's included. The
// answers the decision asks for are its own output, not its input: `owner-checks.json` is not among the decision's
// stage inputs (stages.mjs stageInputs), so an answer it asked never marks it stale.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { composeOwnerQuery, heldOwnerChecks, ownerPayloadFile, withCheckIds } from "./owner-use-check.mjs";
export { withCheckIds };
import { isResearchAnswer } from "./research-answers.mjs";
import { normalizeRecordUri } from "./registry-fidelity.mjs";
import { ownerKey as concernOwnerKey } from "./concern-record.mjs";

const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const ownerKey = (s) => one(s).toLowerCase();
const idKey = (x) => (normalizeRecordUri(x) || one(x)).toLowerCase();
const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** The longest part of a held answer printed on a concern; the whole answer is in its file. */
export const HELD_ANSWER_CHARS = 1_200;

/**
 * The row an owner check is asked for, from the owner the decision named and the register records it named with it,
 * in the shape the placement step's rows made (clearance-owner-checks.mjs ownersNamedForACheck): { mark, owner,
 * recordIds, classes, filingMarks }. An owner spelled as a named record spells it is written as the register writes it,
 * so the same owner is asked the same question. A record id not in the band is refused by name. PURE.
 * @param {{owner: string, recordIds?: string[]}} ask
 * @param {{enumerated?: object[]}|null} bandDoc  register-named-band.json
 * @returns {{row: object}|{refused: string}}
 */
export function ownerCheckRow({ owner, recordIds = [] } = {}, bandDoc = null) {
  const named = one(owner);
  if (!named) return { refused: "name the owner to ask about" };
  const band = new Map((bandDoc?.enumerated ?? []).map((e) => [idKey(e?.record_id), e]));
  const ids = [...new Set((Array.isArray(recordIds) ? recordIds : []).map(one).filter(Boolean))];
  const unknown = ids.filter((id) => !band.has(idKey(id)));
  if (unknown.length) return { refused: `not records of this run's register band: ${unknown.join(", ")}` };
  const records = ids.map((id) => band.get(idKey(id)));
  const spelled = records.map((r) => one(r?.owner_name)).find((o) => o && ownerKey(o) === ownerKey(named));
  const classesOf = (r) => (Array.isArray(r?.classes) ? r.classes : []).map(Number).filter(Number.isFinite);
  const filingMarks = new Map();
  for (const r of records) {
    const m = one(r?.mark_text);
    if (!m) continue;
    const f = filingMarks.get(m.toUpperCase()) ?? { mark: m, classes: new Set() };
    for (const c of classesOf(r)) f.classes.add(c);
    filingMarks.set(m.toUpperCase(), f);
  }
  const classes = [...new Set(records.flatMap(classesOf))].sort((a, b) => a - b);
  return { row: {
    mark: one(records.find((r) => one(r?.mark_text))?.mark_text), owner: spelled ?? named,
    recordIds: records.map((r) => one(r.record_id)), classes,
    filingMarks: [...filingMarks.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, f]) => ({ mark: f.mark, classes: [...f.classes].sort((a, b) => a - b) })),
  } };
}

/**
 * The run's held answer to this row's question, or null. The same question is held whichever filings it was first asked
 * with: an identical question is asked once (owner-use-check.mjs runOwnerChecks), and its answer does not change within
 * the run. IMPURE (reads the answers' files).
 */
export function heldOwnerCheck(priorRows, row, { runDir, preset }) {
  const exact = heldOwnerChecks(priorRows, [row], { runDir, preset }).held.get(0);
  if (exact) return exact;
  const query = composeOwnerQuery(row);
  for (const r of Array.isArray(priorRows) ? priorRows : []) {
    if (r?.ok !== true || r.query !== query || r.preset !== preset || !r.payloadFile) continue;
    let text = null;
    try { text = readFileSync(join(runDir, "research", r.payloadFile), "utf8"); } catch { text = null; }
    if (isResearchAnswer(text)) return r;
  }
  return null;
}

/** The record with this row in it: replaced where the same owner was asked the same question, keeping its id, else added with the next. PURE. */
export function withOwnerCheck(record, row) {
  const base = record && typeof record === "object" ? record : { schema: 1, level: "clearance", asked_to_name: true, checks: [] };
  const prior = withCheckIds(base.checks);
  const same = (c) => ownerKey(c?.owner) === ownerKey(row.owner) && c?.query === row.query;
  const again = prior.find(same);
  // Asked again, it keeps its id; asked for the first time, it takes the next after every id the record has given.
  const n = Math.max(0, ...prior.map((c) => Number(/^h(\d+)$/.exec(c.checkId)?.[1] ?? 0)));
  const { checkId: _sent, ...asked } = row;
  const checks = [...prior.filter((c) => !same(c)), { ...asked, checkId: again ? again.checkId : `h${n + 1}` }];
  return { ...base, asked_to_name: true, by: "concern-decision", named: checks.length, checks };
}

/**
 * The owner checks the run holds that bear on one concern: a check about an owner the concern names, or about one of its
 * records or groups' records. PURE.
 */
export function checksForConcern(concern, checks = []) {
  // A concern's owner and its aliases, a group's owners among them (concern-record.mjs), as the record keys an owner.
  const owners = new Set([concern?.owner?.name, ...(concern?.owner?.aliases ?? [])].map(concernOwnerKey).filter(Boolean));
  const ids = new Set([...(concern?.evidence?.records ?? []).map((r) => r?.uri), ...(concern?.evidence?.groups ?? []).flatMap((g) => g?.recordIds ?? [])]
    .filter(Boolean).map(idKey));
  return (Array.isArray(checks) ? checks : []).filter((c) => c && (owners.has(concernOwnerKey(c.owner)) || (c.recordIds ?? []).some((id) => ids.has(idKey(id)))));
}

/** One held check as a concern prints it: what was asked, and the answer or why there is none. PURE. */
export function renderHeldCheck(c, answerText = null) {
  const head = `  owner check on ${one(c.owner)}${c.service ? ` (${c.service})` : ""}`;
  if (!c.ok) return `${head}: no answer — ${one(c.cause ?? (c.notRun ? "not sent" : "no result"))}`;
  const text = one(answerText);
  const shown = text.length > HELD_ANSWER_CHARS ? `${text.slice(0, HELD_ANSWER_CHARS)}… (whole answer: research/${c.payloadFile})` : text;
  return `${head}: ${shown}${c.source ? ` [source: ${c.source}]` : ""}`;
}

/** The run's owner checks and a reader of each answer's text. IMPURE (reads the run). */
export function heldOwnerCheckRows(P) {
  const checks = P?.ownerChecks ? readJsonOr(P.ownerChecks)?.checks ?? [] : [];
  const answerOf = (file) => { try { return file ? readFileSync(join(P.runDir, "research", file), "utf8") : null; } catch { return null; } };
  return { checks: withCheckIds(Array.isArray(checks) ? checks : []), answerOf };
}

export { composeOwnerQuery, ownerPayloadFile };
