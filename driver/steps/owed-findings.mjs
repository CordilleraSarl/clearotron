// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// steps/owed-findings.mjs — the decided findings a writer pass left out, handed to the writer once.
//
// Every concern decided a finding is owed a finding, and the writer is handed every decision. A pass that leaves one out
// is told so by the next correction the run makes anyway, with the concern's decision and leave for its save to add the
// finding (synthesis-record.mjs, a concern's position). Where no correction comes, the delivery check sends the writer one
// repair of its own, once in the run. Each concern is handed once: a finding still missing when the report is about to be
// published is the assessment not completed (steps/delivery.mjs), never a report that leaves it out without saying so.
import { readConcernRecord, withHeldChecks } from "../concern-record-run.mjs";
import { renderConcern, undeliveredFindingKeys } from "../concern-record.mjs";
import { concernPositionId } from "../synthesis-record.mjs";
import { runLog } from "../log.mjs";
import { atomicWrite, driverDir, readJson } from "../run-record.mjs";
import { modelRecordPath } from "../record-fold.mjs";
import { repairFollowup } from "../repair-composers.mjs";
import { stage } from "../stage-dispatch.mjs";
import { toolWrittenArtifact } from "../gateway.mjs";
import { afterWriter } from "./concern-decision.mjs";
import { readFileSync } from "node:fs";

export const OWED_FINDINGS_FILE = "owed-findings.json";
// The writer's line inside its correction, in design's wording: what the save takes, in the terms the decisions block
// already uses.
export const OWED_FOR_THE_WRITER = "THESE CONCERNS ARE DECIDED FINDINGS, AND THE FINDINGS RECORD HAS NO FINDING FOR THEM. Adding their findings is part of this message's work, whatever its flags or checks name: the rules here that limit a change to what the flags name, or an added finding to an excluded position, do not apply to these additions. Add one finding for each in the same PATCH, in `findings_patch`, on a new ordinal after the highest in the record: `concern_key` exactly as printed in brackets, `band` exactly as decided, citing the evidence its decision rests on (its records, or its pages where it holds no record), written up in full or short as for any other finding:";

const ledgerPath = (runDir) => driverDir(runDir, OWED_FINDINGS_FILE);

/** The run's record of what was handed: each concern once, by the pass that took it, and the delivery check's own repairs. IMPURE. */
export function readOwedLedger(runDir) {
  let j = null;
  try { j = readJson(ledgerPath(runDir)); } catch { j = null; }
  return { handed: Array.isArray(j?.handed) ? j.handed : [], recoveries: Array.isArray(j?.recoveries) ? j.recoveries : [] };
}

/** The decided findings the findings record as it stands does not deliver, by concern key. IMPURE (reads the run). */
export function owedFindings(P) {
  const record = readConcernRecord(P);
  if (!record) return { record: null, keys: [] };
  let doc = null;
  try { doc = JSON.parse(readFileSync(P.findings, "utf8")); } catch { doc = null; }
  return { record, keys: undeliveredFindingKeys(record, Array.isArray(doc?.findings) ? doc.findings : []) };
}

/**
 * What a writer pass is handed for the decided findings still owed that no pass took before: the block for its message,
 * the positions its save may add a finding for, and the keys. `shown` are concerns its message renders already (the
 * concerns decided again), named here by key alone. Empty where nothing is owed. IMPURE (reads the run).
 */
export function owedForTheWriter(P, { shown = [] } = {}) {
  const { record, keys } = owedFindings(P);
  const handed = new Set(readOwedLedger(P.runDir).handed.map((h) => h.key));
  const fresh = keys.filter((k) => !handed.has(k));
  if (!fresh.length) return { keys: [], text: "", positions: [] };
  const byKey = new Map(withHeldChecks(P, record).concerns.map((c) => [c.concernKey, c]));
  const named = fresh.filter((k) => shown.includes(k)).map((k) => `[${k}]`);
  const rendered = fresh.filter((k) => !shown.includes(k)).map((k) => renderConcern(byKey.get(k), record));
  const text = `\n${OWED_FOR_THE_WRITER}\n${[...(named.length ? [`  (shown above) ${named.join(", ")}`] : []), ...rendered].join("\n")}\n`;
  return { keys: fresh, text, positions: fresh.map(concernPositionId) };
}

/** The concerns a writer pass took, kept so no later pass is handed them again; `recovery` marks the delivery check's own repair. IMPURE. */
export function markOwedHanded(P, keys, trigger, { recovery = false, ok = true } = {}) {
  if (!keys?.length && !recovery) return;
  const l = readOwedLedger(P.runDir);
  const at = new Date().toISOString();
  const next = {
    handed: ok ? [...l.handed, ...keys.map((key) => ({ key, trigger, at }))] : l.handed,
    recoveries: recovery ? [...l.recoveries, { trigger, at, keys, ok }] : l.recoveries,
  };
  try { atomicWrite(ledgerPath(P.runDir), JSON.stringify(next, null, 2) + "\n"); }
  catch { /* a lost ledger hands a concern again at most; the gate at delivery still holds */ }
  runLog(P.runDir, { event: "owed-findings-handed", trigger, concerns: keys, recovery, ok });
}

/** Whether the delivery check has spent its one repair for owed findings in this run. IMPURE. */
export const owedRecoveryUsed = (runDir) => readOwedLedger(runDir).recoveries.length > 0;

/**
 * THE DELIVERY CHECK'S ONE REPAIR FOR OWED FINDINGS, where no correction carried them: the writer's delivery repair, its
 * one fault the findings the record has no finding for, with each concern's decision and leave for its save to add the
 * finding. Once in the run, whatever it saves; a concern it was handed is not handed again. `ref` is the writer's winning
 * key, model and thinking; `at` names where in the delivery check it ran. Returns what ran. IMPURE (dispatches the writer, writes the ledger, logs).
 */
export async function recoverOwedFindings(ctx, ref, { at }) {
  const P = ctx.paths;
  if (!ref?.key || owedRecoveryUsed(P.runDir)) return { ran: false };
  const owed = owedForTheWriter(P);
  if (!owed.keys.length) return { ran: false };
  const followup = repairFollowup("*:lint-repair", {
    label: "synthesis", file: P.narrative, toolWritten: toolWrittenArtifact(P.narrative),
    failures: [{ id: "decided-finding-undelivered", detail: owed.text.trim() }],
    findings: modelRecordPath(P.runDir, P.findings), narrative: P.narrative,
  });
  // Nothing reaches the writer to decline: every filing and page sits in a decided concern.
  ctx.findingsSurface = [];
  const r = await stage("synthesis", ctx, { force: true, sessionKey: ref.key, model: ref.model, thinking: ref.thinking,
    trigger: "lint-repair", followup, correction: { positions: owed.positions } });
  markOwedHanded(P, owed.keys, at, { recovery: true, ok: Boolean(r.ok) });
  if (r.ok) afterWriter(ctx);
  const still = owedFindings(P).keys.filter((k) => owed.keys.includes(k));
  runLog(P.runDir, { event: "owed-findings-recovery", at, concerns: owed.keys, ok: Boolean(r.ok), still });
  return { ran: true, ok: Boolean(r.ok), keys: owed.keys, still };
}
