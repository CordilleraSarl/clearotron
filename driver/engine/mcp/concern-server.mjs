// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// concern-server.mjs — the record tools of the one judgement per concern: the deciding step's, the writer's and the
// review's. One script, three keys in gather-config.mjs, each granted to exactly one stage, so no step holds another's
// writer. It dials nothing: it reads and writes this run's concern-record.json, and the run is the driver's to name.
import { serve } from "./stdio-server.mjs";
import { paths } from "../../run-record.mjs";
import { recordConcernDecisionsCall, recordWriteUpsCall, recordConcernReviewCall } from "../../concern-record-run.mjs";
import { OUTCOMES, JOIN_GROUNDS } from "../../concern-record.mjs";

/** What the joining decision weighs of what it takes in (design's text). */
export const JOIN_WEIGHS_DESCRIPTION = "Every page and record of each concern this join takes in, by that concern's own id, each answered once: for, the risk rests on it; against, it is on the other side; both; or neither, with the reason it bears on neither side. Items with the same reason may share one entry. A floor, a live identical or near-identical record in an ordered or added class, is never answered neither. A for, against or both item is cited as the copy this concern then holds; a neither item is not cited. An item that would change the advice on its own, or a floor you do not weigh, is not joined: leave its concern unjoined and decide it apart, with its reason.";
/** What a finding's grounds give, for each input the framework rates (design's text). */
export const GROUNDS_DESCRIPTION = "For a finding: one entry per input the framework rates (for a matrix framework, its level and its type). Each gives `input`, as the framework names it; `value`, one of its values; `items`, the ids of this concern's pages, records, groups, flags or held checks, the pages and records its join takes in (named as in `join.weighs`, under `joined`), or the order's statements about an owner (`order`), that the value rests on; and `shows`, one line on what they show. A held check that gave no answer may be listed, and counts as no item. A level that rests on a live registration, or on a group through the live registration that sets its band, also gives `position`, that registration's position in the title that sets the band, and `sameGoods`. It also gives `terms`: for each live registration it rests on (for a group, the one that sets its band), `record`, that registration's id as the level cites it, and `term`, the term of its goods nearest the client's offer, quoted as the record holds it, with any limitation the term carries; an ellipsis may join the term to a limitation later in the same statement, or to one the record holds beside its goods. A registration whose goods in the ordered classes this run does not hold (none listed there, or named under `open` as goods not read) takes no `term`. At `whole` or `begins` with `sameGoods: true` it gives `ruled`, the value of the framework's read that the owner is likely to win, and a level below that gives `specific`: the fact specific to that right that explains the result. A page, an application or a record that is not live gives none of these: it is weighed under the ordinary rules.";
/** The filing a part of a group names, nearest the offer, that stays in the group (design's text). */
export const NEAREST_DESCRIPTION = "nearest: for a part of a group that is not its last, the filing of this part that stays in the group and whose goods sit nearest the client's offer: `record`, its id, and `term`, its term nearest the offer, quoted as the record holds it, with any limitation the term carries. Name more than one only where their goods come near the offer in different ways.";
/** What a join shows for each concern it takes in, for the decision that joins (design's text). */
export const JOIN_SHOWS_DESCRIPTION = "For each concern the join takes in: its key, the id of one of that concern's own items, and what the item shows: same-owner-on-register (a register record of the same owner), same-business (a page or record that credits this owner with the product, carries its name or domain on the product, or gives a shared address) or same-listing (a page of the same listing or page). A concern with no such item is not joined: it is decided on its own.";

const runPaths = () => {
  const runDir = String(process.env.CLEAROTRON_BAND_RUN_DIR ?? "");
  return runDir ? paths(runDir) : null;
};
const noRun = { error: "this server was started without a run — the driver wires it per run; there is no parameter for it and this tool never guesses one" };
const ids = { type: "array", items: { type: "string" } };

// Each key mounts this script with the one tool it grants as its argument (gather-config.mjs), and only that tool is
// served; with no argument, all three are.
const ONLY = process.argv.slice(2);
const granted = (tools) => (ONLY.length ? tools.filter((t) => ONLY.includes(t.name)) : tools);

serve({
  name: "concern",
  tools: granted([
    {
      name: "record_concern_decisions",
      description: "Record one decision per concern of this run's concern record, in batches, and the run's own decisions once. "
        + "The answer lists what was refused and why, and every concern still undecided. A refusal is about completeness and "
        + "citation, never about your judgement.",
      inputSchema: { type: "object", properties: {
        decisions: { type: "array", items: { type: "object", required: ["concernKey"], properties: {
          concernKey: { type: "string", description: "The concern's key, as the record prints it in brackets." },
          outcome: { type: "string", enum: [...OUTCOMES] },
          band: { type: "string", description: "For a finding: the framework's band word, verbatim." },
          changesAdvice: { type: "object", required: ["value", "why"], properties: { value: { type: "boolean" }, why: { type: "string" } } },
          grounds: { type: "array", description: GROUNDS_DESCRIPTION,
            // No field is required and no value is enumerated here: the tool names what is missing or wrong in its own answer.
            items: { type: "object", properties: { input: { type: "string" }, value: { type: "string" },
              items: { type: "array", items: { type: "string" } },
              // An item the join takes in, named as join.weighs names one; kept as the concern's copy once the join stands.
              joined: { type: "array", items: { type: "object", properties: { key: { type: "string" }, item: { type: "string" }, items: { type: "array", items: { type: "string" } } } } },
              shows: { type: "string" },
              position: { type: "string" }, sameGoods: { type: "boolean" },
              terms: { type: "array", items: { type: "object", properties: { record: { type: "string" }, term: { type: "string" } } } },
              ruled: { type: "string" }, specific: { type: "string" } } } },
          nearest: { type: "array", description: NEAREST_DESCRIPTION,
            items: { type: "object", required: ["record", "term"], properties: { record: { type: "string" }, term: { type: "string" } } } },
          reasons: { type: "string", description: "The decision in words, with the reasons on both sides. The writer explains it from these, and the review checks them." },
          for: { ...ids, description: "Ids of this concern's pages (p), records (r), groups (g) or flags (f)." },
          against: { ...ids, description: "Ids of this concern's own evidence or its other-side items (c)." },
          reliesOnAbsence: { ...ids, description: "Ids of this concern's coverage items (k) the decision leans on." },
          monitor: { type: "string" },
          join: { type: "object", properties: { keys: ids, reason: { type: "string" },
            shows: { type: "array", description: JOIN_SHOWS_DESCRIPTION,
              items: { type: "object", required: ["key", "item", "ground"], properties: { key: { type: "string" }, item: { type: "string" },
                ground: { type: "string", enum: Object.keys(JOIN_GROUNDS) } } } },
            weighs: { type: "array", description: JOIN_WEIGHS_DESCRIPTION,
              items: { type: "object", required: ["key", "side"], properties: { key: { type: "string" }, item: { type: "string" },
                items: { type: "array", items: { type: "string" } }, side: { type: "string", enum: ["for", "against", "both", "neither"] },
                reason: { type: "string" } } } } } },
          split: { type: "array", description: "Take part of this concern out as a concern of its own, with a reason: `ids` of its pages, records or groups, or `records`, the record ids of filings taken out of one of its register groups (with `owner`, the filing's owner).",
            items: { type: "object", required: ["key", "reason"], properties: { key: { type: "string" }, ids, records: ids, owner: { type: "string" }, reason: { type: "string" } } } },
          open: { type: "array", items: { type: "object", properties: { what: { type: "string" }, items: ids } } },
        } } },
        run: { type: "object", description: "Once per run: nameAssessment, coverageJudgement {sufficient, reason, gaps [{gap, slice}]}, overallPosition (the four answers' keys, each {read, token}).",
          properties: { nameAssessment: { type: "string" }, coverageJudgement: { type: "object", required: ["sufficient", "reason", "gaps"], properties: { sufficient: { type: "boolean" }, reason: { type: "string" }, gaps: { type: "array", items: { type: "object", properties: { gap: { type: "string" }, slice: { type: "string" } } } } } },
            overallPosition: { type: "object" } } },
      } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      handler: async (params) => { const P = runPaths(); return P ? recordConcernDecisionsCall(P, params) : noRun; },
    },
    {
      name: "record_write_ups",
      description: "Record a contest of a decision you think wrong: you write it as decided, and the contest goes to the review with "
        + "your reason and the evidence. Each finding's own write-up choice travels on the finding (`write_up`). There is no field "
        + "for a band or an outcome.",
      inputSchema: { type: "object", required: ["contests"], properties: {
        contests: { type: "array", items: { type: "object", required: ["concernKey", "reason"], properties: {
          concernKey: { type: "string" }, reason: { type: "string" }, evidence: ids,
        } } },
      } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      handler: async (params) => { const P = runPaths(); return P ? recordWriteUpsCall(P, params) : noRun; },
    },
    {
      name: "record_concern_review",
      description: "Record, per surfaced concern, the review's verdict: upheld; returned to the deciding step with its question "
        + "and evidence; or rewrite, a writing defect for the writer. The run's own decisions (the four answers' tokens, the coverage "
        + "judgement, the assessment of the name) are returned by the key `run`. There is no field for a band or an outcome.",
      inputSchema: { type: "object", required: ["verdicts"], properties: {
        verdicts: { type: "array", items: { type: "object", required: ["concernKey", "verdict"], properties: {
          concernKey: { type: "string" }, verdict: { type: "string", enum: ["upheld", "returned", "rewrite"] },
          question: { type: "string" }, evidence: ids,
        } } },
      } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      handler: async (params) => { const P = runPaths(); return P ? recordConcernReviewCall(P, params) : noRun; },
    },
  ]),
});
