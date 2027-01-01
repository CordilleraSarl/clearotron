// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// returned-decisions.mjs — whether the decisions a review's returns were given reached the findings a reader gets.
//
// A review that returns a concern sends its decision back to the deciding step, and the writer's one correction after it
// is handed the new decision. Nothing reviews that correction again (the one-correction rule): the reviewer's stamp takes
// it as accounted for, so the delivery check does not run the review a further time over the review's own answer. That
// is sound only where the correction did carry the decisions. A correction that wrote nothing, or wrote and left a
// decided band, a decided finding or a set-aside as the writing had it, is not a correction of those concerns, and its
// stamp is not settled.
//
// So the check reads the findings as a reader gets them: a withdrawn finding is not delivered, and a concern joined into
// another is delivered by the finding of the concern it joined. Only the writing contradicting a decision counts: a band
// other than the decided one, a decided finding no finding delivers, and a finding delivered for a concern set aside or
// joined. A finding the writer left without its concern's key is read by its evidence, as the writer's check reads it, and
// its band is read too. A source the finding does not cite is a missing citation, not a contradiction, and does not count
// here; the review after the writer reads those.
//
// THE SAME BAND IS NOT ALWAYS THE SAME DECISION. What moved in a decision is read from the structured fields the writer is
// shown of it (concern-record.mjs renderConcern and groundsLines): its outcome, band and changes-the-advice answer; each
// input's value, cited items, position, same-goods and ruling; the evidence for, against and neither, and what it relies
// on the absence in. Its free text (the reasons, the why, what a ground shows, a specific note, a monitor, an open point)
// is not its basis: a decision that only reworded is the same decision, and its finding may stand as it was written. A
// decision whose structured fields moved beyond its band is not carried by its band alone: a finding sent back with
// nothing changed but its band does not carry it. What is mechanical is which fields moved and whether the finding was
// touched; whether a touched finding now states the new basis is judgement, and a changed finding is not proof that it is
// right.
//
// A correction is also held to its scope: the findings of the concerns it was handed, the four answers, an action whose
// finding numbers include one of those findings, a coverage line a flag names, and a finding outside those that the
// correction's own note names as "finding N", with its reason: the consequence its message allows. A finding withdrawn
// from the reader's page is outside what the scope reads. Anything else is an unrelated change.
import { RUN_KEY, concernOfFinding, writerContradictions, positionContradictions } from "./concern-record.mjs";
import { LABEL, changedContent } from "./repair-scope.mjs";

/** The writer contradictions that mean a decision is not in the writing. */
export const DECISION_CONTRADICTIONS = Object.freeze(["band-changed", "finding-missing", "set-aside-delivered"]);

/** The concerns a set of keys is delivered through: each key, and the concern each one joined. PURE. */
export function deliveredThrough(record, keys = []) {
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  const out = new Set();
  for (const k of keys ?? []) {
    if (!k) continue;
    out.add(k);
    const c = byKey.get(k);
    if (c?.decision?.outcome === "joined" && c.decision.into) out.add(c.decision.into);
  }
  return out;
}

/**
 * The places the reader's findings contradict the decisions of `keys`, [] when every one is carried. `findingsDoc` is the
 * findings record as the report is built from it; its withdrawn findings are left out. `run` adds the run's own decided
 * positions against the four answers, for a correction handed the run's own decisions. PURE.
 * @returns {{ concernKey: string|null, kind: string, detail: string }[]}
 */
export function decisionsNotWritten(record, findingsDoc, keys = [], { run = false } = {}) {
  if (!record || !Array.isArray(record.concerns)) return [{ concernKey: null, kind: "record-unreadable", detail: "no concern record to read the decisions from" }];
  if (!findingsDoc || !Array.isArray(findingsDoc.findings)) return [{ concernKey: null, kind: "findings-unreadable", detail: "no findings record to read the writing from" }];
  const live = findingsDoc.findings.filter((f) => f && f.disposition !== "withdrawn");
  const through = deliveredThrough(record, keys);
  const out = writerContradictions(record, live).filter((c) => through.has(c.concernKey) && DECISION_CONTRADICTIONS.includes(c.kind));
  // The writer's check does not read the band of a finding it matched by its evidence; this does.
  for (const f of live) {
    if (f.concern_key) continue;
    const c = concernOfFinding(record, f);
    if (!c || !through.has(c.concernKey)) continue;
    const band = f?.risk?.band ?? f?.band ?? null;
    if (c.decision?.outcome !== "finding") out.push({ concernKey: c.concernKey, kind: "set-aside-delivered", detail: `the decision was ${c.decision?.outcome ?? "none"}` });
    else if (band !== c.decision.band) out.push({ concernKey: c.concernKey, kind: "band-changed", detail: `decided ${c.decision.band}, written ${band ?? "no band"}` });
  }
  if (run) out.push(...positionContradictions(record, findingsDoc.four_answers ?? null));
  return out;
}

// Byte for byte, whatever the order of an object's keys. PURE.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
const same = (a, b) => canon(a) === canon(b);
const list = (x) => (Array.isArray(x) ? x : []);
const yesNo = (v) => (v === true ? "yes" : v === false ? "no" : "none");
const shown = (v) => (v == null || v === "" ? "none" : String(v));

/** The concern a finding delivers: its key, or the one concern its evidence matches, never a guess between two. PURE. */
export const findingConcernKey = (record, f) => f?.concern_key ?? concernOfFinding(record, f)?.concernKey ?? null;

/** The decision a concern held before it was last returned, from the record's history, or null. PURE. */
export function previousDecision(record, key) {
  const h = list(record?.history).filter((e) => e?.concernKey === key && (key === RUN_KEY ? e.run : e.decision));
  const last = h[h.length - 1];
  return last ? (key === RUN_KEY ? last.run : last.decision) : null;
}

/** A decision's basis: the structured fields the writer is shown of it, without its free text. PURE. */
export function decisionBasis(d) {
  if (!d || typeof d !== "object") return null;
  return {
    outcome: d.outcome ?? null, band: d.band ?? null, changesAdvice: d.changesAdvice?.value ?? null, into: d.into ?? null,
    grounds: list(d.grounds).filter((g) => g && typeof g === "object").map((g) => ({ input: g.input ?? null, value: g.value ?? null,
      items: list(g.items), position: g.position ?? null, sameGoods: g.sameGoods ?? null, ruled: g.ruled ?? null })),
    for: list(d.for), against: list(d.against), neither: list(d.neither).map((n) => list(n?.ids)), reliesOnAbsence: list(d.reliesOnAbsence),
  };
}

const idsMoved = (label, a, b) => {
  const added = list(b).filter((x) => !list(a).includes(x)), removed = list(a).filter((x) => !list(b).includes(x));
  return added.length || removed.length ? [`${label}: ${[added.length ? `added ${added.join(", ")}` : "", removed.length ? `removed ${removed.join(", ")}` : ""].filter(Boolean).join("; ")}`] : [];
};

/**
 * What moved in a decision's basis from `prev` to `now`, one entry per field, as the writer is told it:
 * `{ field, text }`, with `field` "band" for the band. [] when no structured field moved. PURE.
 */
export function basisMoves(prev, now) {
  const a = decisionBasis(prev), b = decisionBasis(now);
  if (!a || !b) return [];
  const out = [];
  const one = (field, text) => out.push({ field, text });
  if (a.outcome !== b.outcome) one("outcome", `outcome ${shown(a.outcome)} → ${shown(b.outcome)}`);
  if (a.into !== b.into) one("into", `joined into ${shown(a.into)} → ${shown(b.into)}`);
  if (a.band !== b.band) one("band", `band ${shown(a.band)} → ${shown(b.band)}`);
  const inputs = [...new Set([...a.grounds, ...b.grounds].map((g) => g.input))];
  for (const input of inputs) {
    const x = a.grounds.find((g) => g.input === input), y = b.grounds.find((g) => g.input === input);
    if (!x || !y) { one("grounds", `${shown(input)}: ${x ? "removed" : "added"}`); continue; }
    if (x.value !== y.value) one("grounds", `${shown(input)} value: ${shown(x.value)} → ${shown(y.value)}`);
    for (const t of idsMoved(`${shown(input)} cited items`, x.items, y.items)) one("grounds", t);
    if (x.position !== y.position) one("grounds", `${shown(input)} position: ${shown(x.position)} → ${shown(y.position)}`);
    if (x.sameGoods !== y.sameGoods) one("grounds", `${shown(input)} same goods: ${yesNo(x.sameGoods)} → ${yesNo(y.sameGoods)}`);
    if (x.ruled !== y.ruled) one("grounds", `${shown(input)} ruling: ${shown(x.ruled)} → ${shown(y.ruled)}`);
  }
  if (a.changesAdvice !== b.changesAdvice) one("changesAdvice", `changes the advice: ${yesNo(a.changesAdvice)} → ${yesNo(b.changesAdvice)}`);
  for (const t of idsMoved("for", a.for, b.for)) one("evidence", t);
  for (const t of idsMoved("against", a.against, b.against)) one("evidence", t);
  for (const t of idsMoved("neither", a.neither.flat(), b.neither.flat())) one("evidence", t);
  for (const t of idsMoved("relies on the absence in", a.reliesOnAbsence, b.reliesOnAbsence)) one("evidence", t);
  return out;
}

/** Whether a decision moved beyond its band: a structured field other than the band changed. PURE. */
export const movedBeyondBand = (prev, now) => basisMoves(prev, now).some((m) => m.field !== "band");

/**
 * The line under a concern decided again that says what moved since the decision its finding was written from, or ""
 * where there is no earlier decision or nothing at all moved (design's wording, 2026-12-29). PURE.
 */
export function movedLine(record, c) {
  const prev = previousDecision(record, c?.concernKey), now = c?.decision;
  if (!prev || !now || same(prev, now)) return "";
  const moves = basisMoves(prev, now);
  return `  moved since the decision your finding was written from: ${moves.length ? moves.map((m) => m.text).join("; ") : "its wording only"}`;
}

/** Whether a decision taken again is the decision before it, restated: no structured field moved. PURE. */
export function restated(record, key) {
  const prev = previousDecision(record, key), now = (record?.concerns ?? []).find((c) => c.concernKey === key)?.decision;
  return Boolean(prev && now) && basisMoves(prev, now).length === 0;
}

/** Whether the run's own decisions sent again are the ones before them on every token: what the writer is shown of them. PURE. */
export function runRestated(record) {
  const prev = previousDecision(record, RUN_KEY), now = record?.run;
  if (!prev || !now) return false;
  const tokens = (r) => Object.fromEntries(Object.entries(r?.overallPosition ?? {}).map(([k, v]) => [k, v?.token ?? null]));
  return same(tokens(prev), tokens(now)) && (prev.coverageJudgement?.sufficient ?? null) === (now.coverageJudgement?.sufficient ?? null);
}

// A finding as compared for a touch: everything the writer wrote but its number and its band. PURE.
const touchPrint = (f) => {
  if (!f || typeof f !== "object") return null;
  const { ordinal: _o, band: _b, ...rest } = f;
  if (rest.risk && typeof rest.risk === "object") { const { band: _rb, ...risk } = rest.risk; rest.risk = risk; }
  return canon(rest);
};

/**
 * What the findings of the decisions of `keys` that moved beyond their band looked like before a correction, by concern:
 * `{ [key]: [print, …] }`, to read later whether the correction touched them. Only a concern with a finding to compare
 * is listed. PURE.
 */
export function printsBefore(record, call, keys = []) {
  const out = {};
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  for (const k of new Set(keys ?? [])) {
    const now = byKey.get(k)?.decision, prev = previousDecision(record, k);
    if (!now || now.outcome !== "finding" || !prev || !movedBeyondBand(prev, now)) continue;
    const its = list(call?.findings?.findings).filter((f) => f && f.disposition !== "withdrawn" && findingConcernKey(record, f) === k);
    if (its.length) out[k] = its.map(touchPrint);
  }
  return out;
}

/**
 * The decisions that moved beyond their band whose findings the writing still holds as they were before the correction
 * (`prints`, from `printsBefore`): a decision not written, as a wrong band is. `findings` are the writer's findings now.
 * [] when every such finding was touched. PURE.
 */
export function untouchedAgainst(record, prints, findings) {
  const out = [];
  for (const [k, before] of Object.entries(prints ?? {})) {
    const its = list(findings).filter((f) => f && f.disposition !== "withdrawn" && findingConcernKey(record, f) === k);
    if (its.length && its.every((f) => list(before).includes(touchPrint(f))))
      out.push({ concernKey: k, kind: "basis-moved-finding-untouched", detail: `its decision moved beyond its band; finding ${its.map((f) => f.ordinal).join(", ")} came back with nothing changed but its band` });
  }
  return out;
}

/** The items a review's flags name, as their points resolve them: findings by ordinal, any other item by its label. PURE. */
export function flaggedItems(points = []) {
  const ts = (points ?? []).map((x) => x?.target).filter((t) => t && t.kind !== "none");
  return { ordinals: ts.filter((t) => t.kind === "finding").flatMap((t) => t.ordinals ?? []), labels: ts.filter((t) => t.kind !== "finding" && t.label).map((t) => t.label) };
}

/** The note the correction itself wrote in this pass, "" when it left the one before. PURE. */
export function noteWritten(before, after) {
  const note = String(after?.findings?.corrections?.note ?? "");
  return note && note !== String(before?.findings?.corrections?.note ?? "") ? note : "";
}

/** Whether a corrections note names a finding as "finding N", by its number in the writer's record. PURE. */
export function noteNamesFinding(note, f) {
  const n = Number(f?.ordinal);
  return Boolean(note) && Number.isInteger(n) && new RegExp(`\\bfinding\\s+${n}(?![0-9])`, "i").test(note);
}

/**
 * What a correction changed outside its scope, as labels, [] when it stayed in it. `before` and `after` are the writer's
 * accepted calls either side of the correction; `record` is the concern record, for the concern each changed finding
 * delivers. In scope: a finding of one of the concerns the correction was handed (or one each was joined into), the four
 * answers, with `run` the coverage judgement, an action whose finding numbers include an in-scope finding, the findings
 * and other items its flags name (`flagged`), and a finding the note it wrote (`note`) names as "finding N". A finding
 * withdrawn from the reader's page is not read. PURE.
 */
export function changedOutsideScope(before, after, record, keys = [], { run = false, flagged = null, note = "" } = {}) {
  const changed = changedContent(before, after);
  if (changed.whole) return [`the whole record (${changed.why})`];
  const through = deliveredThrough(record, keys);
  const ordinals = new Set((flagged?.ordinals ?? []).map(Number)), labels = new Set(flagged?.labels ?? []);
  // The findings in scope, by number on either side: the handed concerns', the flagged ones and the ones the note names.
  const inScope = new Set([...ordinals]);
  for (const call of [before, after]) for (const f of list(call?.findings?.findings)) {
    if (through.has(findingConcernKey(record, f)) || noteNamesFinding(note, f)) inScope.add(Number(f.ordinal));
  }
  const out = [];
  for (const f of changed.findings) {
    if (f.after?.disposition === "withdrawn") continue;
    if (inScope.has(Number(f.ordinal))) continue;
    out.push(`finding ${f.ordinal}`);
  }
  for (const l of changed.lines) {
    if (labels.has(LABEL.coverage(l.after ?? l.before))) continue;
    out.push(`the coverage line "${l.area}"`);
  }
  for (const r of changed.registers) {
    if (r.kind === "four-answers") continue;
    if (run && r.kind === "coverage-judgment") continue;
    if (labels.has(r.label)) continue;
    // An action whose finding numbers, as it now stands (or as it stood, where it was removed), include an in-scope finding.
    if (r.kind === "action" && list((r.after ?? r.before)?.ordinals).some((o) => inScope.has(Number(o)))) continue;
    out.push(r.label);
  }
  return out;
}

/** What a correction changed, for the run's record: the findings and fields, the registers and the sections. PURE. */
export function whatTheCorrectionChanged(before, after) {
  const changed = changedContent(before, after);
  if (changed.whole) return { whole: changed.why };
  return {
    findings: changed.findings.map((f) => ({ ordinal: f.ordinal, change: f.change, concern: f.after?.concern_key ?? f.before?.concern_key ?? null, fields: f.fields })),
    registers: changed.registers.map((r) => r.label),
    lines: changed.lines.map((l) => l.area),
    sections: (changed.sections ?? []).map((s) => s.title ?? s.key ?? s),
  };
}

/**
 * The findings a set of decisions covers, as a correction's items name them: "finding N" in the numbering of the writer's
 * record (`findingsDoc`), for each finding whose concern, by its key or by the one concern its evidence matches, is one of
 * `keys` or one each was joined into. A decided finding the record does not hold yet is named by the owed findings' block,
 * not here. PURE.
 */
export function coveredFindingLabels(record, findingsDoc, keys = []) {
  const through = deliveredThrough(record, keys);
  return list(findingsDoc?.findings)
    .filter((f) => f && f.disposition !== "withdrawn" && through.has(findingConcernKey(record, f)))
    .map((f) => `finding ${f.ordinal}`);
}
