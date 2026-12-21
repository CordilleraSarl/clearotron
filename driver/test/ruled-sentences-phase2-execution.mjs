// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE SENTENCES OF skills/clearance-search/phase2-execution.md THAT TESTS HOLD, IN ONE PLACE. Most are ruled wording a test guards on
// purpose, and a test that guards one names it from here rather than writing it out, so a ruled wording change is one edit.
// the-ruled-sentences-tests-hold-are-in-their-manuals.test.mjs checks each one is still in the manual, word for word.
export const PHASE2_SENTENCES = Object.freeze({
  searchThatFailedWasRefused: "A search that failed, was refused, was not asked, or has no available saved answer supplies no search "
    + "result. Use relevant evidence already held, and leave any remaining use or enforcement question "
    + "unknown. Never describe the unanswered question as a search that found no result, no use, or no "
    + "enforcement, and do not infer a low enforcement likelihood from that failure. Record no-result only "
    + "when a completed search actually returned no result. Preserve unaffected findings and complete the "
    + "report from the evidence available.",
  recordItsResultThatFinding: "record its result in that finding's `use_check.source`",
  namesNonUseRevocationCancellation: "names non-use revocation/cancellation as the mitigant),",
  theActiveRegisterProviderAnd: "the **active register provider** and its output path (`register-units/<axis>.md`).",
  variantExecutionStrategyRegisterLayer: "### Variant execution strategy (register layer) The register units follow clearance-register/SKILL.md: "
    + "the identical mark first, a crowd narrowed by its steps, and a wider question only where reading it "
    + "would change what you tell the client. A family the reading turn did not ask is recorded "
    + "withheld-by-judgment with its reason; that is a documented decision, not a shortcut. ## Step 2.6",
  applyTheExistingTriggersFor: "Apply the existing triggers for actual-use, enforcement, and owner checks after the relevant legal "
    + "assessment. First use a suitable answer already held by this run, including an earlier stage or "
    + "attempt, where it answers the same owner, mark, goods, territory, and material time question. A source "
    + "requirement is not a requirement for a new call. One answer may support several findings only where it "
    + "answers each finding's question. Ask only what remains unanswered and record the result against every "
    + "finding it supports.",
  mustActuallyRunTheScoped: "it must actually run the scoped query (owner + mark + goods/field), unless an answer this run already "
    + "holds answers that question, and cite the result",
  // Design's approved text 2 (2026-12-05): the owner's link to a same-name product, where it could change the advice. It ends
  // the paragraph above, in Step 3.5 and in the writer's message alike.
  ownerLinkWhereItCouldChangeTheAdvice: "Where the connection between a registered owner and a same-name product could change the advice, check who makes or operates the product, how the name is used and which market the evidence covers. Cite what connects the trader to the registered owner. If that connection remains unverified, say so, assess the live registration on the evidence available, and explain how confirmation would change the advice. An unanswered ownership question does not establish that the parties trade in different markets. Rate each input on what the record indicates. Where the record gives a reason to connect a business trading under the mark with the registered owner — a source that credits the owner with the product, the owner’s name or domain on the product, a shared address — treat that trade as the owner’s for the rating. Use of the same mark by a business with nothing else to connect it to the owner is not a reason. Missing proof alone does not lower an input.",
  // A registration of the title or its leading word is rated on what the record indicates (design, 2026-12-07).
  ownersDescriptiveUseOfTheTitle: "When the registration reproduces the title or its leading word for the same goods or services, explain what the owner’s descriptive use establishes. Distinguish how the owner uses the word, the field in which it trades and whether the registration is vulnerable for non-use. If the likelihood is reduced, identify the evidence specific to the right and explain how it bears on the claim. Use of the word as a description of the owner’s own product in the client’s field shows that the owner trades in that field; it does not by itself reduce the likelihood.",
});
