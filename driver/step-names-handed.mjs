// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// step-names-handed.mjs — the parties the writer's repair was told no finding identifies, and what the repair did with
// the steps that named them.
//
// The delivery check's reference check names, in a step, a party no finding in the report identifies. The step goes to
// the writer's repair of its steps with one line (predelivery-lint.mjs STEP_NAMES_UNCARDED_REPAIR), and the names it
// was handed are kept beside the run. The check after the repair reads them, so a repair that introduces the party
// anywhere fails again, and a resume knows them too. The writer's save reads them (synthesis-record.mjs), and so
// keeps a step whose removal would leave no condition, and records what happened to each step that named one.
import { readFileSync } from "node:fs";
import { driverDir, ensureDriverDir } from "../shared/driver-dir.mjs";
import { deriveActionConditions, CONDITION_KINDS } from "./findings-model.mjs";
import { textNamesParty } from "./predelivery-lint.mjs";
import { atomicWrite } from "./run-record.mjs";

const HANDED_FILE = "step-names-handed.json";

/** The names handed to this run's repair, or [] where none were or the file cannot be read. Never throws. */
export function readStepNamesHanded(runDir) {
  try {
    const names = JSON.parse(readFileSync(driverDir(runDir, HANDED_FILE), "utf8"))?.names;
    return Array.isArray(names) ? names.filter((n) => typeof n === "string" && n.trim()) : [];
  } catch { return []; }
}

/** Keep `names` beside the run, with any handed before. */
export function recordStepNamesHanded(runDir, names) {
  const all = [...new Set([...readStepNamesHanded(runDir), ...names.filter((n) => typeof n === "string" && n.trim())])];
  ensureDriverDir(runDir);
  atomicWrite(driverDir(runDir, HANDED_FILE), JSON.stringify({ names: all }, null, 2) + "\n");
}

const namesIn = (step, names) => names.filter((n) => textNamesParty(`${step?.text ?? ""} ${step?.condition ?? ""}`, n));

/**
 * A STEP WHOSE REMOVAL WOULD END THE CONDITIONS STAYS. Removing a step that names a handed party is one of the repair's
 * moves, but where it was the last condition the verdict would no longer be conditional because the writer cited
 * something it could not support. So a save that removes such a step, and leaves no condition where the stored record
 * had one, keeps the condition steps it removed, at their places, and the step ships flagged as before.
 *
 * `stored` and `saved` are the findings documents before and after the save. Returns `{actions, kept}`: `kept` holds
 * the ids of the steps put back. PURE.
 */
export function stepsKeptForVerdict(stored, saved, names) {
  const actions = saved?.actions;
  if (!Array.isArray(actions) || !Array.isArray(stored?.actions) || !names?.length) return { actions, kept: [] };
  const savedIds = new Set(actions.map((a) => a?.id));
  const removed = stored.actions.filter((a) => !savedIds.has(a?.id) && namesIn(a, names).length);
  if (!removed.length) return { actions, kept: [] };
  const before = deriveActionConditions(stored.actions, stored.findings).conditionActions.length;
  const after = deriveActionConditions(actions, saved.findings).conditionActions.length;
  if (!(before > 0 && after === 0)) return { actions, kept: [] };
  const back = new Set(removed.filter((a) => CONDITION_KINDS.includes(a?.kind)).map((a) => a.id));
  if (!back.size) return { actions, kept: [] };
  const out = [];
  for (const a of stored.actions) {
    if (back.has(a?.id)) out.push(a);
    else if (savedIds.has(a?.id)) out.push(actions.find((x) => x?.id === a.id));
  }
  for (const a of actions) if (!out.includes(a)) out.push(a);
  return { actions: out, kept: [...back] };
}

/**
 * What the save did with each stored step that named a handed party, for the run's record: the name taken out of the
 * step, the step removed, or the step left naming it. Each entry carries the step's id, the names, and the reason. PURE.
 */
export function stepNamesTrace(stored, saved, names) {
  if (!Array.isArray(stored?.actions) || !names?.length) return [];
  const after = new Map((Array.isArray(saved?.actions) ? saved.actions : []).map((a) => [a?.id, a]));
  const out = [];
  for (const a of stored.actions) {
    const had = namesIn(a, names);
    if (!had.length) continue;
    const now = after.get(a?.id);
    const change = !now ? "step-removed" : namesIn(now, had).length ? "still-named" : "name-removed";
    out.push({ id: a?.id ?? null, change, names: had, reason: "no finding in this report identifies it" });
  }
  return out;
}
