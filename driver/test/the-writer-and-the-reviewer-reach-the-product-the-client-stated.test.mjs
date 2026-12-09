// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WRITER AND THE REVIEWER REACH THE PRODUCT THE CLIENT STATED, WHETHER THE ORDER LABELS IT OR SAYS IT IN A SENTENCE.
//
// Every right is assessed for the product the client stated. The facts read from the order (stated-facts.mjs) carry a product
// only where the order labels it; a request that says it in an ordinary sentence leaves no such fact. So both stages are
// handed the order as sent where the order archived one, and both declare the two files, so an amended order reaches them
// while an older stamp, which records neither, is not made stale. The product here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CLIENT_REQUEST_AVAILABLE, REGISTER_AXES, STAGES, paths, stageInputs } from "../stages.mjs";
import { statedFactsOf, writeStatedFacts } from "../stated-facts.mjs";
import { diffFingerprint } from "../stage-freshness.mjs";
import { sandboxManifest } from "../stage-context.mjs";

const PRODUCT = "refillable glass flasks for herbal tonics";
const LABELLED = { marks: [{ name: "VELKORAN", classes: [21] }], markName: "VELKORAN", classes: [21], rawRequest: `Goods: ${PRODUCT}` };
const SENTENCE = { ...LABELLED, rawRequest: `We will sell ${PRODUCT} under this name.` };
const NONE = { marks: [{ name: "VELKORAN", classes: [21] }], markName: "VELKORAN", classes: [21] };

const writer = (P, job) => STAGES.synthesis.message({ paths: P, job, axes: REGISTER_AXES, registerOnly: false, agent: "mailagent", run: { slug: "s", codename: "c" } });
const reviewer = (P, job) => STAGES["narrative-refutation"].message({ paths: P, job, axes: [], intakeAsks: [], openDoubts: [], openAsks: [],
  registerOnly: false, framework: null, profile: { key: "demo" } });

test("both stages are told where the order as sent is, and only where the order archived one", () => {
  const P = paths("/RUN");
  const line = CLIENT_REQUEST_AVAILABLE(P.inboundRequest);
  assert.equal(line, `The client’s original request is available at \`${P.inboundRequest}\`.`, "ruled wording, character for character");
  for (const [name, msg] of [["writer", writer], ["reviewer", reviewer]]) {
    assert.ok(msg(P, SENTENCE).includes(line), `the ${name} is told where the request is`);
    assert.ok(!msg(P, NONE).includes(P.inboundRequest), `the ${name} is not sent to a request the order never had`);
  }
});

test("the same product labelled and in an ordinary sentence reaches both stages", (t) => {
  const reach = (job) => {
    const runDir = mkdtempSync(join(tmpdir(), "stated-product-"));
    t.after(() => rmSync(runDir, { recursive: true, force: true }));
    const P = paths(runDir);
    mkdirSync(dirname(P.statedFacts), { recursive: true });
    // As the pipeline does at intake and on a resume: the request archived, the facts read from the order.
    writeFileSync(P.inboundRequest, job.rawRequest);
    writeStatedFacts(P, job);
    const facts = existsSync(P.statedFacts) ? readFileSync(P.statedFacts, "utf8") : "";
    const named = writer(P, job).includes(P.inboundRequest) && reviewer(P, job).includes(P.inboundRequest);
    return { inFacts: facts.includes(PRODUCT), inRequest: named && readFileSync(P.inboundRequest, "utf8").includes(PRODUCT) };
  };
  assert.ok(statedFactsOf(LABELLED), "guard: a labelled product is read as a stated fact");
  assert.equal(statedFactsOf(SENTENCE), null, "guard: a product said in a sentence is not, which is the gap this closes");
  const labelled = reach(LABELLED), sentence = reach(SENTENCE);
  assert.ok(labelled.inFacts && labelled.inRequest, "labelled: in the facts read from the order, and in the request both stages are sent to");
  assert.ok(!sentence.inFacts && sentence.inRequest, "in a sentence: no stated fact, and the request both stages are sent to holds it");
});

test("both stages declare the two files: an amended order stales them, an older stamp is not made stale by the declaration", () => {
  const P = paths("/RUN");
  for (const stage of ["synthesis", "narrative-refutation"]) {
    const inputs = stageInputs(stage, P);
    assert.ok(inputs.includes(P.statedFacts) && inputs.includes(P.inboundRequest), `${stage} declares both`);
  }
  const synth = new Set(stageInputs("synthesis", P));
  assert.ok(stageInputs("narrative-refutation", P).every((p) => p === P.narrative || synth.has(p)),
    "the review's inputs stay within synthesis's, plus the narrative, so its staleness stays transitive through synthesis");
  const entry = (path, sha) => ({ path, name: path.split("/").pop(), sha });
  const older = [entry(P.matterContext, "m1")];
  assert.equal(diffFingerprint(older, [entry(P.matterContext, "m1"), entry(P.inboundRequest, "r1"), entry(P.statedFacts, "f1")]).stale, false,
    "a stamp from before the declaration records neither file, so declaring them restarts nothing");
  const stamped = [entry(P.matterContext, "m1"), entry(P.inboundRequest, "r1"), entry(P.statedFacts, "f1")];
  assert.equal(diffFingerprint(stamped, stamped).stale, false, "the same order on a resume: still fresh");
  assert.equal(diffFingerprint(stamped, [entry(P.matterContext, "m1"), entry(P.inboundRequest, "r2"), entry(P.statedFacts, "f1")]).stale, true,
    "an amended request reaches the writer and the reviewer");
});

test("an Evalomatic sandbox of either stage carries both files", () => {
  const P = paths("/RUN");
  for (const stage of ["synthesis", "narrative-refutation"]) {
    const held = new Set(sandboxManifest(stage, P, { axes: REGISTER_AXES }).map((e) => e.path));
    assert.ok(held.has(P.inboundRequest) && held.has(P.statedFacts), `${stage}'s sandbox holds the request and the stated facts`);
  }
});
