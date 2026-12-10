// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// owner-use-block.mjs — WHAT EACH OWNER DOES WITH ITS MARK, as a block in a clearance's writer's and reviewer's messages,
// and the run's record of it (owner-use.mjs holds the shape and says what each status means).
//
// The writer's block lists the owner of every placement row. An owner the placement step named was asked one question
// before the writer runs (clearance-owner-checks.mjs), and its line carries that answer; every other owner reads `not
// looked for`. The reviewer's adds the writer's own use checks, read from the findings the writer wrote, so the reviewer
// reads one shape.
//
// NEITHER READS THE RUN'S LATER RESEARCH ANSWERS. A first attempt of a stage, and a full review, carry none of the run's
// research (research-answers.mjs): an answer the run got later must not reach a stage that ran before it. The owner
// checks are the exception, and only because they are asked before the writer: their answers exist before the first
// stage that reads them. The offline command (scripts/owner-use-from-run.mjs) reads the rest, for a saved run. Each
// dispatch writes the run's record, _driver/owner-use.json, which the next one replaces: the last is what the reviewer
// was handed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clearanceOwnerUse, ownerUseBlock, ownerUseDocument } from "./owner-use.mjs";

const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const rows = (p) => { try { return readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };

/** The research calls the run recorded that did not answer, with their questions. */
export function failedResearchCalls(readingLogPath) {
  return rows(readingLogPath).filter((r) => r?.tool === "perplexity_research" && r?.ok === false && typeof r?.args?.task === "string")
    .map((r) => ({ task: r.args.task, ts: r.ts ?? null, preset: r.args.preset ?? null }));
}

/** The writer's own use checks, one per finding that carries one. */
export function writersUseChecks(findingsPath) {
  return (readJsonOr(findingsPath)?.findings ?? []).filter((f) => f?.use_check?.source)
    .map((f) => ({ owner: f.owner?.name ?? f.owner?.nameRaw ?? null, source: f.use_check.source, question: f.use_check.question ?? null }));
}

/** The owner checks asked before the writer (owner-checks.json), and a reader of each one's answer. */
export function ownerChecksBeforeRating(P) {
  const checks = P.ownerChecks ? readJsonOr(P.ownerChecks)?.checks ?? [] : [];
  const answerOf = (file) => { try { return readFileSync(join(P.runDir, "research", file), "utf8"); } catch { return null; } };
  return { checks: Array.isArray(checks) ? checks.filter(Boolean) : [], answerOf };
}

/** The block for a clearance stage, written to the run's record as it is built. stage: "synthesis" | "refute". */
export function ownerUseExtra(ctx, { stage }) {
  const P = ctx.paths;
  const records = clearanceOwnerUse({
    rows: readJsonOr(P.placementModel)?.placements ?? [],
    useChecks: stage === "refute" && existsSync(P.findings) ? writersUseChecks(P.findings) : [],
    ...ownerChecksBeforeRating(P),
  });
  if (records.length && P.ownerUse) {
    try { writeFileSync(P.ownerUse, JSON.stringify({ ...ownerUseDocument(records, { level: "clearance" }), stage }, null, 1)); } catch { /* the block still rides; the record is best-effort */ }
  }
  return ownerUseBlock(records);
}
