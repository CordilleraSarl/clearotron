// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// Every model stage's opening message, composed from invented contexts, and every label the driver
// dispatches a stage under. Shared by the two tests that check what each stage is handed:
// every-model-stage-is-handed-the-instruction-files-it-declares.test.mjs and
// every-model-stage-is-handed-its-tools-on-both-engines.test.mjs. Not a test file itself.
//
// The contexts carry no customer, mark or owner of any real matter. The knockout lane is composed the way
// `koStage` composes it (driver/pipeline-knockout.mjs): the assess stage is also handed the framework deck
// the lane resolves, which its static `skillReads` does not list.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { STAGES, paths, resolveSkillReads } from "../stages.mjs";
import { KO_STAGES, koPaths, disputeTypeExcerptOf, BASE_REASONING_MANUAL } from "../stages-knockout.mjs";
import { TRIAGE_FRAMEWORK } from "../pipeline-knockout.mjs";
import { loadFrameworkManifest } from "../framework.mjs";
import { PER_AXIS_STAGES, PER_CHUNK_STAGES } from "../engine/mcp/gather-config.mjs";

export const DRIVER = join(dirname(fileURLToPath(import.meta.url)), "..");
export const SKILLS = join(DRIVER, "skills");

// The house default, and a matter in the pharma class, which forces one more file onto the writer.
// Customer frameworks live in a customer store, not in this tree, so a store-only path is out of reach here.
export const CLEARANCE_CTXS = Object.freeze([
  Object.freeze({ label: "house default", ctx: Object.freeze({ profile: null, job: Object.freeze({}) }) }),
  Object.freeze({ label: "pharma matter", ctx: Object.freeze({ profile: null, job: Object.freeze({ classes: ["5"] }) }) }),
]);

// ANOTHER RUN OF THE SAME STAGES: another run's folder, name and finding, and a matter with its own classes and mark. What
// a stage's message says the same under both is text no run changes (instruction-read-map.mjs stableText).
export const ANOTHER_RUN = Object.freeze({ run: Object.freeze({ slug: "other-invented", codename: "other-invented" }), ordinal: 2,
  job: Object.freeze({ classes: ["25"], markName: "OTHER INVENTED" }), markName: "OTHER INVENTED NAME" });

/** One composed opening message per clearance stage and context: { name, label, message, declared }. */
export function clearanceDispatches(runDir, other = null) {
  const out = [];
  for (const [name, def] of Object.entries(STAGES)) {
    for (const { label, ctx } of CLEARANCE_CTXS) {
      // The message and the declared reads see one context: a seat's reads depend on its axis.
      const stageCtx = { ...ctx, ...(other ? { job: { ...ctx.job, ...other.job } } : {}), paths: paths(runDir), axis: "primary-sweep", half: "a",
        finding: { ordinal: other?.ordinal ?? 1 }, run: other?.run ?? { slug: "invented", codename: "invented" } };
      out.push({ name, label, message: def.message(stageCtx), declared: resolveSkillReads(name, stageCtx) });
    }
  }
  return out;
}

/** The knockout lane's stages, composed from the lane's own context shape. */
export function knockoutDispatches(runDir, other = null) {
  const K = koPaths(runDir);
  const framework = loadFrameworkManifest((rel) => join(DRIVER, rel), TRIAGE_FRAMEWORK);
  const ctxs = {
    "knockout-frame": { K, job: {}, profile: {} },
    "knockout-assess": { K, job: {}, chunkNo: 0, chunkMarks: [{ name: other?.markName ?? "INVENTED NAME" }], chunkTotal: 1,
      framework, frameworkPath: TRIAGE_FRAMEWORK, frameworkMethod: null },
    "knockout-register-read": { K, job: {}, readingLines: [] },
    // The correction is handed the base manual's section on the dispute type, cut as the pipeline cuts it once per run.
    "knockout-correct": { K, job: {}, chunkNo: 0, chunkMarks: [{ name: other?.markName ?? "INVENTED NAME" }], framework, frameworkPath: TRIAGE_FRAMEWORK, frameworkMethod: null,
      disputeTypeExcerpt: disputeTypeExcerptOf(readFileSync(join(DRIVER, BASE_REASONING_MANUAL), "utf8")),
      work: { defects: [{ n: 1, kind: "band", mark: other?.markName ?? "INVENTED NAME", chunk: 0, problem: "The band is not supported.", rests_on: [] }] } },
    "knockout-review": { K, frameworkPath: TRIAGE_FRAMEWORK, evidenceLines: [], firstReadLines: [], exclusionNote: "" },
  };
  const missing = Object.keys(KO_STAGES).filter((n) => !ctxs[n]);
  if (missing.length) throw new Error(`no knockout context for ${missing.join(", ")}: add one so its instructions are checked`);
  return Object.entries(ctxs).map(([name, ctx]) => {
    const declared = [...(KO_STAGES[name].skillReads ?? [])];
    if (["knockout-assess", "knockout-correct", "knockout-review"].includes(name)) declared.push(TRIAGE_FRAMEWORK);
    return { name, label: "knockout", message: KO_STAGES[name].message(ctx), declared };
  });
}

export const everyModelStageDispatch = (runDir, other = null) => [...clearanceDispatches(runDir, other), ...knockoutDispatches(runDir, other)];

/**
 * Every label a model stage is dispatched under: the bare stage names of both lanes, and the suffixed forms
 * the driver uses, from the populations that DECLARE them (a per-axis or per-chunk recording row), plus the
 * register search unit's axis and the common-law half, which are named by their own lanes.
 */
export function everyDispatchedLabel() {
  return [...new Set([
    ...Object.keys(STAGES), ...Object.keys(KO_STAGES),
    // The register search unit is fanned out by axis, a card by its finding's ordinal.
    ...PER_AXIS_STAGES.map((s) => `${s}:${s === "register-unit" ? "primary-sweep" : "1"}`),
    ...PER_CHUNK_STAGES.map((s) => `${s}#1`),
    "common-law-half:b",
  ])];
}

/** The base stage a label dispatches. */
export const baseOf = (label) => String(label).split(/[:#]/)[0];
