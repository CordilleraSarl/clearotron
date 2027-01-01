// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// search-coverage.mjs — what the register search covered, as the deciding step receives it: for each form of the mark the
// variants step wrote, and for an owner, whether a search asked it and whether that answer was read. Read from the run's
// own records only (the plan, its execution receipt, the supplemental plans and the variant list); nothing is asked.
//
// AN UNREAD ANSWER IS NEVER AN EXAMINED ONE. A form reaches judgement in one of four states, and only the first two say
// a search was read:
//   searched-found     a completed search asked the form and its answer held records
//   searched-negative  every completed search that asked the form answered none; this alone can support an absence
//   counted-not-read   a search asked the form and the register counted the answer, but its records were not read: a
//                      combined script question too large to read, whose other forms are named in `also_not_read`
//   not-searched       no search asked it: set aside, refused before sending, waiting for a release that never came,
//                      refused at the mint for want of a verified Latin spelling, or never planned. `why` says which.
// A form carried by a script question is asked only where the receipt names it (`also_asked`); the question's first
// form is asked by any completed answer. On a register that indexes non-Latin filings by their transliteration
// (`nativeScriptIndex === false`), a completed question that sends the form's verified Latin spelling asks it too.
//
// THE LATIN KEY IS THE VARIANT LIST'S OWN, never derived: the romanisation the variants step wrote beside the form and
// the shared vocabulary accepts (romanizationRefusal). A form without one carries `latinKey: null`.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { formKey, isNonLatinTerm, romanizationRefusal, romanizationSpellings } from "../providers/_shared/script-form.mjs";
import { nonLatinScriptsOf } from "./registration-scripts.mjs";
import { ownerNames } from "./placement-owner.mjs";
import { paths } from "./run-record.mjs";

export const COVERAGE_STATES = Object.freeze(["searched-found", "searched-negative", "counted-not-read", "not-searched"]);

const upper = (s) => String(s ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toUpperCase();
const ownerFold = (s) => String(s ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const clip = (s, n = 240) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** A refusal as one line, said once however the record already worded it. PURE. */
const refusedBeforeSending = (reason) => { const r = clip(reason); return /^refused before sending\b/i.test(r) ? r : `refused before sending: ${r}`; };

/** The verified Latin spelling the variant list holds for a non-Latin form, or null. PURE. */
const latinKeyOf = (v) => (isNonLatinTerm(v?.value) && !romanizationRefusal(v?.romanization)
  ? String(v.romanization).normalize("NFC").trim().replace(/\s+/g, " ") : null);

/**
 * The state of one set of searches that asked something: read ones decide; else a counted one; else why none was sent.
 * PURE.
 */
function settle(read, counted, unsent, fallback) {
  if (read.length) {
    const found = read.filter((r) => Number(r.hits) > 0);
    // A form asked only by its Latin spelling was not searched in its own script: the reason says so, so nothing downstream
    // reads it as a search in the script.
    if (read.every((r) => r.bySpelling)) {
      return found.length
        ? { state: "searched-found", why: `${found.length} completed search(es) of its Latin spelling returned records; this register indexes marks in other scripts by their Latin spelling` }
        : { state: "searched-negative", why: `${read.length} completed search(es) of its Latin spelling returned none; this register indexes marks in other scripts by their Latin spelling` };
    }
    return found.length
      ? { state: "searched-found", why: `${found.length} completed search(es) asking it returned records${read.some((r) => r.shared) ? ", together with the other forms its question carried" : ""}` }
      : { state: "searched-negative", why: `${read.length} completed search(es) asking it returned none` };
  }
  if (counted.length) return { state: "counted-not-read", why: `the register counted ${counted.map((c) => (Number.isFinite(c.hits) ? c.hits : "an unknown number of")).join(" and ")} record(s) for the search that asked it, and they were not read` };
  return { state: "not-searched", why: unsent[0] ?? fallback };
}

/** What happened to one question, as read from the execution receipt. PURE. */
function outcomeOf(e, { executed, deferred, awaiting }, carriedTerm = null) {
  const x = executed.get(e?.qid);
  if (x?.state === "enumerated") {
    if (carriedTerm && !(x.also_asked ?? []).includes(carriedTerm)) {
      const left = x.also_not_read;
      return left && (left.forms ?? []).includes(carriedTerm)
        ? { kind: "counted", hits: Number.isFinite(left.total_hits) ? left.total_hits : null }
        : { kind: "unsent", why: "carried by a script question whose completed answer did not ask it" };
    }
    return { kind: "read", hits: Number(x.total_hits) || 0, shared: Boolean(carriedTerm || (x.also_asked ?? []).length) };
  }
  if (x) {
    const left = x.also_not_read;
    if (carriedTerm && left && (left.forms ?? []).includes(carriedTerm)) return { kind: "counted", hits: Number.isFinite(left.total_hits) ? left.total_hits : null };
    return Number.isFinite(x.total_hits) && !x.error
      ? { kind: "counted", hits: x.total_hits }
      : { kind: "unsent", why: `its search ended ${x.state ?? "without an answer"}${x.error ? " with an error" : ""}` };
  }
  if (deferred.has(e?.qid)) return { kind: "unsent", why: refusedBeforeSending(deferred.get(e.qid)) };
  if (awaiting.has(e?.qid)) return { kind: "unsent", why: "its search waits for the reading turn and was not released" };
  return { kind: "unsent", why: "its search was planned but not run" };
}

const receiptOf = (execution) => ({
  executed: new Map((execution?.executed ?? []).filter((x) => x?.qid).map((x) => [x.qid, x])),
  deferred: new Map((execution?.deferred ?? []).filter((x) => x?.qid).map((x) => [x.qid, x.reason])),
  awaiting: new Set((execution?.awaiting ?? []).map((x) => x?.qid).filter(Boolean)),
});

/**
 * One row per form the variants step wrote (first occurrence of each `formKey`): `{ form, category, scripts, latinKey,
 * state, why, questions }`. `questions` are the ids of the searches that asked it, sent or not. PURE.
 */
export function formCoverage({ manifest = null, plan = null, execution = null, supplemental = [], nativeScriptIndex = null } = {}) {
  const entries = [...(plan?.entries ?? []), ...supplemental.flatMap((s) => s?.entries ?? [])];
  const receipt = receiptOf(execution);
  const setAside = new Map((plan?.scripts_set_aside ?? []).filter((s) => typeof s?.term === "string").map((s) => [formKey(s.term), s.reason]));
  const refusedAtMint = new Map();
  for (const r of supplemental.flatMap((s) => s?.rejected ?? [])) {
    const p = r?.proposal ?? {};
    if (typeof p.term === "string" && !refusedAtMint.has(formKey(p.term))) refusedAtMint.set(formKey(p.term), r.issue);
  }
  const rows = [], seen = new Set();
  for (const v of manifest?.variants ?? []) {
    const value = String(v?.value ?? "").trim();
    const key = formKey(value);
    if (!value || !key || seen.has(key)) continue;
    seen.add(key);
    const latinKey = latinKeyOf(v);
    const spellings = new Set(nativeScriptIndex === false && latinKey ? romanizationSpellings(latinKey).map(upper) : []);
    const read = [], counted = [], unsent = [], unsentBySpelling = [], questions = [];
    for (const e of entries) {
      const lead = formKey(String(e?.term ?? "")) === key || (Array.isArray(e?.terms) && e.terms.some((t) => formKey(t) === key));
      const carried = (Array.isArray(e?.also) ? e.also : []).find((f) => formKey(String(f?.term ?? "")) === key)?.term ?? null;
      const bySpelling = !lead && !carried && spellings.size > 0 && String(e?.predicate ?? "") !== "owner"
        && [e?.term, ...(e?.terms ?? []), ...(e?.romanizedTerms ?? [])].some((t) => spellings.has(upper(t)));
      if (!lead && !carried && !bySpelling) continue;
      questions.push(e.qid);
      const o = outcomeOf(e, receipt, lead ? null : carried);
      if (o.kind === "read") read.push({ ...o, bySpelling }); else if (o.kind === "counted") counted.push(o); else (bySpelling ? unsentBySpelling : unsent).push(o.why);
    }
    unsent.push(...unsentBySpelling);   // the form's own questions say why first; a Latin question sharing its spelling after
    const fallback = setAside.has(key) ? `set aside: ${setAside.get(key)}`
      : refusedAtMint.has(key) ? refusedBeforeSending(refusedAtMint.get(key))
        : isNonLatinTerm(value) && !latinKey ? "no verified Latin spelling, and no search asked it" : "no search asked it";
    rows.push({ form: value, category: v?.category ?? null, scripts: nonLatinScriptsOf(value), latinKey, ...settle(read, counted, unsent, fallback), questions });
  }
  return rows;
}

/**
 * Whether an owner-name search ran for an owner, matched by any name the owner goes by (placement's note included) and
 * never by likeness: `{ state, why, questions }`. A mark search narrowed to the owner (`owner` on a mark-text entry) is
 * not an owner-name search and does not count. PURE.
 */
export function ownerCoverage({ plan = null, execution = null, supplemental = [] } = {}, owner) {
  const names = new Set(ownerNames(owner).map(ownerFold).filter(Boolean));
  const entries = [...(plan?.entries ?? []), ...supplemental.flatMap((s) => s?.entries ?? [])]
    .filter((e) => String(e?.predicate ?? "") === "owner" && names.has(ownerFold(e?.term)));
  const receipt = receiptOf(execution);
  const read = [], counted = [], unsent = [];
  for (const e of entries) {
    const o = outcomeOf(e, receipt);
    if (o.kind === "read") read.push(o); else if (o.kind === "counted") counted.push(o); else unsent.push(o.why);
  }
  const hits = read.length ? read.reduce((n, r) => n + (Number(r.hits) || 0), 0) : null;
  return { ...settle(read, counted, unsent, "no owner-name search was planned for this owner"), hits, questions: entries.map((e) => e.qid) };
}

/**
 * The per-owner rows the concern record takes (`ownerSearches`): `{ owner, ran, hits, ref, state, why }`, one per owner
 * named. `ran` is true only where an owner-name search's answer was read, and `hits` is what those answers held; a counted
 * or unsent search has `ran: false` and `hits: null`, so it can never stand for a negative. PURE.
 */
export function ownerSearches(records, owners = []) {
  return [...new Set((owners ?? []).map((o) => String(o ?? "").trim()).filter(Boolean))].map((owner) => {
    const c = ownerCoverage(records, owner);
    const ran = c.state === "searched-found" || c.state === "searched-negative";
    return { owner, ran, hits: ran ? c.hits : null, ref: c.questions, state: c.state, why: c.why };
  });
}

/**
 * The run's own records, read once, with the readers bound to them: `{ forms, owner(name), ownerSearches(owners) }`. A record that cannot be
 * read is treated as absent, so every form it would have shown as searched reads as not searched. IMPURE (reads files).
 */
export function readSearchCoverage(runDir, { nativeScriptIndex = null } = {}) {
  const P = paths(runDir);
  const read = (f) => { try { return f && existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { return null; } };
  const units = join(runDir, "register-units");
  const supplemental = existsSync(units)
    ? readdirSync(units).filter((f) => f.endsWith("-supplemental-plan.json")).sort().map((f) => read(join(units, f))).filter(Boolean)
    : [];
  const records = { manifest: read(P.variantManifestModel), plan: read(P.registerPlan), execution: read(P.planExecution), supplemental, nativeScriptIndex };
  return { forms: formCoverage(records), owner: (name) => ownerCoverage(records, name), ownerSearches: (owners) => ownerSearches(records, owners) };
}
