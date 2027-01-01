// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// steps/placement-and-digest.mjs — the register write-up, the assessment's first step (placement is no longer dispatched).
//
// One phase of a run, moved out of pipelineInner unchanged. It must not import pipeline.mjs back, so what it shares with
// that module lives in the modules beside it, which it imports.
import { runLog } from "../log.mjs";
import { runDigest } from "../register-digest-run.mjs";
import { asPartNotCompleted, must } from "../stage-dispatch.mjs";

export async function runPlacementAndDigest({ checkLateBind, ctx }) {
  // Placement is not dispatched: the register prepares its groups, or every record line by line, in code
  // (register-groups.mjs), and the one decision answers them. The register write-up is the assessment's first step; its
  // failure, a band too large to dispatch over included, is named as the assessment's.
  // THE RETIREMENT IS STILL LOGGED where placement ran, under the event a run on the one decision has always written
  // (stage-dispatch.mjs `stage`): a reader of a run's log tells a retired placement from one that never ran by it alone.
  runLog(ctx.paths.runDir, { event: "stage-retired-on-route", stage: "placement-inquiry", via: "first-pass" });
  await checkLateBind("pre-digest");   // B5b checkpoint 2: a bind here rides the digest message as a re-classification block
  const digestKey = (await asPartNotCompleted("assessment", async () => must(await runDigest(ctx), "register-digest"))).sessionKey;
  ctx.digestKey = digestKey;           // B5b: the late-bind re-digest follow-up is sent under this key, as a fresh session
}
