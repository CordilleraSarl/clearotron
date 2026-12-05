// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A LOCAL NAME THE REQUEST GIVES FOR A MARKET IS EVIDENCE THE VARIANTS STAGE HOLDS WHEN THE PLAN IS FORMED.
//
// The plan's script question for a market goes to a form the variants stage names in `established_in`, and only where it
// cites evidence for it (an-established-local-name-takes-the-script-slot.test.mjs). At that point a run holds the order and
// its matter frame, and the stage was handed only the frame: a local name the order gave reached it only if the frame
// repeated it. So where the order archived its verbatim request, the variants message names it, in design's words
// (2026-12-05), and asks the stage to cite it for the market it names. Where no request was archived, nothing is said. A form
// the model merely recognises is still not established: no code reads a rationale as evidence. Every mark here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { STAGES, paths, REQUEST_GIVES_A_LOCAL_NAME } from "../stages.mjs";
import { sandboxManifest } from "../stage-context.mjs";
import { compileRegisterPlan } from "../register-plan.mjs";
import { PROVIDER_CAPABILITIES } from "../register-capabilities.mjs";

const P = paths("/runs/veltris-run");
const JOB = { marks: ["VELTRIS"], jurisdictions: ["US", "CN"] };
const messageFor = (job) => String(STAGES["clearance-variants"].message({ paths: P, job, profile: null }));
const timesIn = (s, part) => s.split(part).length - 1;

test("the ruled words, word for word", () => {
  assert.equal(REQUEST_GIVES_A_LOCAL_NAME("<path>"), "Read the verbatim request at `<path>`. If it identifies the name buyers use for "
    + "this mark in a specific market, cite the request and record that market in `established_in`.");
});

test("an order that archived its request: the variants message names it once, after the matter frame", () => {
  const msg = messageFor({ ...JOB, rawRequest: "Please clear VELTRIS for software in the US and China." });
  const line = REQUEST_GIVES_A_LOCAL_NAME(P.inboundRequest);
  assert.equal(timesIn(msg, line), 1, "the request's sentence is not stated exactly once");
  assert.ok(msg.indexOf(`Read the matter frame: ${P.matterContext}.`) < msg.indexOf(line), "the request is named before the matter frame");
});

test("an order with no archived request: nothing is said of one", () => {
  const msg = messageFor(JOB);
  assert.equal(msg.includes(P.inboundRequest), false, "the message names a request that was never archived");
  assert.equal(msg.includes("verbatim request"), false);
  assert.equal(msg.includes(`Read the matter frame: ${P.matterContext}.`), true, "the matter frame is no longer named");
});

test("an experiment's variants arm carries the request, so it is handed what a run's own stage reads", () => {
  const entry = sandboxManifest("clearance-variants", P).find((e) => e.path === P.inboundRequest);
  assert.ok(entry, "an arm of the variants stage would be told to read a request its copy does not hold");
  assert.equal(entry.kind, "conditional");
});

test("a form whose rationale calls it the local name, with no market cited, does not take the script question", () => {
  // The model may recognise a name; recognising it is not evidence. Only `established_in` moves the question.
  const PHONETIC = "维尔特里斯", LOCAL = "星轨";
  const manifest = (est) => ({ schema_version: 1, mark: "VELTRIS", dominant_element: "VELTRIS",
    elements: [{ value: "VELTRIS", kind: "distinctive" }], incumbent_classes: [], goods_words: ["software"],
    variants: [
      { value: "VELTRIS", category: "core" },
      { value: PHONETIC, category: "transliteration", romanization: "WEI ER TE LI SI" },
      { value: LOCAL, category: "transliteration", romanization: "XING GUI",
        rationale: "The product's local name in China, as the request gives it.", ...(est ? { established_in: est } : {}) },
    ] });
  const asked = (est) => compileRegisterPlan({ manifest: manifest(est), job: { jobKey: "t", classes: ["9"], jurisdictions: ["CN"] },
    capabilities: PROVIDER_CAPABILITIES.corsearch, frameMarkets: ["CN"] })
    .entries.filter((e) => e.axis === "transliteration-numeric").map((e) => e.term);
  assert.equal(asked(null).includes(LOCAL), false, "a rationale alone took the script question");
  assert.equal(asked(["CN"]).includes(LOCAL), true, "a form cited for its market did not take the script question");
  assert.equal(asked(["CN"]).length, asked(null).length, "citing the request changed the number of script questions");
});
