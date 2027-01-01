// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE SENTENCES OF skills/clearance-decision/record-rules.md THAT TESTS HOLD, IN ONE PLACE. The ruled text for the clearance's
// finding record, which the decision, the writer and the review carry word for word; a test that guards one names it from here
// rather than writing it out, so a ruled wording change is one edit. the-ruled-sentences-tests-hold-are-in-their-manuals.test.mjs
// checks each one is still in the manual, word for word.
export const RECORD_RULES_SENTENCES = Object.freeze({
  // Two rules of the language section the overview is handed whole, kept verbatim (design, 2026-12-18).
  mustRecordItsSourceThe: "MUST record its source in the finding's `own_rights.source`, which the driver checks in the structured "
    + "finding record. **Know what the negative means:**",
  nonUseRevocationCancellationNot: "(non-use revocation/cancellation, \"not in actual use\", \"no marketplace use found\") MUST record",
  // A partner's open authority is a condition, never coexistence (design, 2026-12-04).
  sharedClassMatchSearchedVariant: "A shared class, or a match to a searched variant, is not on its own a reason to place a floor.",
  judgeOwnerRecordsSetWrite: "Judge an owner's records as a set. Write the position from the record in the client's market and class, "
    + "quoting its goods. Carry forward only what a lawyer would raise with the client. Write down what you "
    + "set aside and why.",
  floorLiveIdenticalMechanicallyNear: "A floor is a live identical or mechanically near-identical mark in an ordered or added class. Compare "
    + "each floor's mark with the client's mark, and its registered goods with the client's particular goods. "
    + "Place the floor when a conflict is plausible or the evidence leaves the question open. Otherwise set it "
    + "aside, with the reason and the evidence. A shared class, or a match to a searched variant, is not on "
    + "its own a reason to place a floor. Missing or incomplete goods, thin use, a small owner and possible "
    + "revocation are never reasons to set a floor aside. A floor never takes out-of-scope-filtered.",
});
