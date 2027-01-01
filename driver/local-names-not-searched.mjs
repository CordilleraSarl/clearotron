// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// local-names-not-searched.mjs — a script form the plan set aside, which the run's research later quoted, recorded as not
// searched in the markets whose script question went to another form.
//
// The plan asks one script question per market, and it is fixed before any research runs. An established local name takes
// that question only where the variants stage cites evidence for it at that point (registration-scripts.mjs); a form the
// model merely recognises stays unverified, and is set aside as "this market already has its script question". Measured
// on a saved clearance (2026-12-05): research later in the run found such a name in use in its market, after the plan was
// frozen, and nothing in the run said the name had never been put to that market's register.
//
// NOTHING IS ASKED AFTER THE PLAN. One more question for a market is paid coverage, which is decided apart from this. The
// run records the form, the markets it was not searched in and how many research answers quote it, and the script's
// coverage row (coverage-rows-run.mjs) says the script was only partly searched, under Left open, so it stays open for
// review. A quote is not proof that the form is established there; a false hit only adds a disclosure that is already true.
import { existsSync, readFileSync } from "node:fs";
import { romanizationSpellings } from "../providers/_shared/script-form.mjs";
import { nonLatinScriptsOf, SCRIPT_ALREADY_ASKED_REASON, SCRIPT_TOO_LONG_REASON } from "./registration-scripts.mjs";
import { runResearchAnswers } from "./research-answers.mjs";
import { atomicWrite, driverDir, paths } from "./run-record.mjs";

export const LOCAL_NAMES_NOT_SEARCHED_FILE = "local-names-not-searched.json";

const upper = (s) => String(s ?? "").trim().toUpperCase();

/**
 * The forms set aside because their market already had its script question or the register takes none so long, or carried by
 * that question (`also` on its plan entry), which an answer the run's research returned quotes and no completed search asked, each with the markets
 * whose script question went to another form. A completed search is one the execution receipt calls `enumerated`, and it
 * asked the forms it carried only where the receipt names them (`also_asked`): a question too large to read with them is
 * asked in its first form alone. On a register that searches these filings by romanisation alone
 * (`nativeScriptIndex === false`), a completed question carrying the form's romanisation asked it too. PURE.
 * @returns {{ term: string, scripts: string[], markets: string[], answers: number }[]}
 */
export function localNamesNotSearched({ plan = null, execution = null, manifest = null, answers = [], nativeScriptIndex = null } = {}) {
  const carried = (plan?.entries ?? []).flatMap((e) => (Array.isArray(e?.also) ? e.also.map((f) => ({ term: f?.term, reason: SCRIPT_ALREADY_ASKED_REASON })) : []));
  const setAside = [...new Map([...(plan?.scripts_set_aside ?? []), ...carried]
    .filter((s) => [SCRIPT_ALREADY_ASKED_REASON, SCRIPT_TOO_LONG_REASON].includes(s?.reason) && typeof s?.term === "string" && s.term.trim()).map((s) => [s.term, s])).values()];
  if (!setAside.length) return [];
  const done = new Map((execution?.executed ?? []).filter((x) => x?.state === "enumerated" && x?.qid).map((x) => [x.qid, new Set(x.also_asked ?? [])]));
  // Each completed question with the carried forms it asked, as entries of their own.
  const completed = (plan?.entries ?? []).filter((e) => done.has(e?.qid))
    .flatMap((e) => [e, ...(Array.isArray(e.also) ? e.also.filter((f) => done.get(e.qid).has(f?.term)) : [])]);
  const readingsOf = new Map((manifest?.variants ?? []).filter((v) => typeof v?.value === "string" && v.romanization)
    .map((v) => [v.value, new Set(romanizationSpellings(v.romanization).map(upper))]));
  const asked = (form) => completed.some((e) => e?.term === form || (Array.isArray(e?.terms) && e.terms.includes(form))
    || (nativeScriptIndex === false && (e?.romanizedTerms ?? []).some((r) => readingsOf.get(form)?.has(upper(r)))));
  const keys = (plan?.script_questions_asked ?? []).map((k) => String(k ?? "").split(":")).filter(([m, s]) => m && s);
  const texts = (answers ?? []).map((a) => String(a?.text ?? "")).filter(Boolean);
  const out = [];
  for (const { term } of setAside) {
    if (asked(term)) continue;
    const quoted = texts.filter((t) => t.includes(term)).length;
    if (!quoted) continue;
    const scripts = nonLatinScriptsOf(term);
    const markets = [...new Set(keys.filter(([, s]) => scripts.includes(s)).map(([m]) => m))];
    if (markets.length) out.push({ term, scripts, markets, answers: quoted });
  }
  return out;
}

/**
 * Reads the run's plan, its execution receipt, the variants and the research answers it holds, and records the forms
 * `localNamesNotSearched` returns in `_driver/local-names-not-searched.json`, one run-log row each. Rewritten on every
 * pass, so a pass after a later search asked a form drops it; a run with none, and no earlier record, writes nothing.
 * Never throws: a failure is noted and records nothing. IMPURE.
 */
export function recordLocalNamesNotSearched(runDir, { nativeScriptIndex = null, note = () => {}, runLog = () => {} } = {}) {
  try {
    const P = paths(runDir);
    const read = (f) => { try { return f && existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { return null; } };
    const names = localNamesNotSearched({ plan: read(P.registerPlan), execution: read(P.planExecution),
      manifest: read(P.variantManifestModel), answers: runResearchAnswers(runDir), nativeScriptIndex });
    const file = driverDir(runDir, LOCAL_NAMES_NOT_SEARCHED_FILE);
    const before = read(file);
    if (!names.length && !before) return [];
    const body = { schema_version: 1, names };
    if (JSON.stringify(before) === JSON.stringify(body)) return names;
    atomicWrite(file, JSON.stringify(body, null, 2) + "\n");
    for (const n of names) runLog(runDir, { event: "local-name-not-searched", term: n.term, markets: n.markets, answers: n.answers });
    if (names.length) note(`[local-names] ${names.length} set-aside script form(s) quoted by the run's research and never searched: recorded, not asked`);
    return names;
  } catch (e) {
    note(`[local-names] record skipped: ${String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 100)}`);
    return [];
  }
}
