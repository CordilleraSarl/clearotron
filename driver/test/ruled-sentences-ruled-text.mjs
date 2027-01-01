// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE SENTENCES OF skills/clearance-decision/ruled-text.md THAT TESTS HOLD, IN ONE PLACE. The ruled text the decision, the writer and the
// review carry word for word; a test that guards one names it from here rather than writing it out, so a ruled wording change is one
// edit. the-ruled-sentences-tests-hold-are-in-their-manuals.test.mjs checks each one is still in the manual, word for word.
export const RULED_TEXT_SENTENCES = Object.freeze({
  moreLikelyThanNotWin: "more likely than not to win",
  theClientHasTheBetter: "the client has the better of it",
  stillUsefulCommercialContextWhere: "It is still **useful commercial context** — where a lawyer would raise it, surface it in the Findings "
    + "sheet and the narrative as Low priority / Of Interest; otherwise set it aside with its ground.",
  // Design's approved replacements A and B for the rating of a registered owner of the title's leading word (2026-12-04).
  leadingWordRegistrationComparedWhole: "Where an earlier live registration consists of the leading word of the title as ordered and "
    + "covers the ordered goods, compare the whole marks for those goods in the relevant territory and apply the rating framework in force.",
  crowdedRegisterIsNotThirdPartyUse: "Distinguish a crowded register from evidence of third-party use. For register crowding, identify the relevant independent owners, territory and goods. For marketplace use, explain what the evidence establishes about the strength of this owner’s claim. Where the registration reproduces the title or its leading word for the same goods or services, marketplace use by others does not lower its likelihood; state it once, in the assessment of the proposed name. Support each rating input from the evidence under the applicable framework. A bare assertion that the word is widely used supplies no automatic ceiling. Assess each word order the client proposes on its own. Explain any supported defence or alternative in the advice.",
  // Design’s approved text 1 (2026-12-05): the word’s meaning against the client’s proposed use; the filing outcome stated apart from the dispute.
  wordMeaningIsNotTheClientsUse: "Distinguish a word’s descriptive meaning from how the client proposes to use it. When a live registration covers the relevant goods and territory, compare the whole marks and explain whether the disputed word identifies the client’s product or describes a feature of it. If a defence affects the assessment, identify the facts that support it for that use. For a registration that reproduces the title or its leading word for the same goods or services, state the word’s meaning once, in the assessment of the proposed name, and do not lower that registration for it. Explain the likely filing outcome separately from the owner’s prospects in a dispute.",
  // A registration of the title or its leading word is rated on what the record indicates (design, 2026-12-07).
  titleRegistrationMeaningOnce: "Where the registration reproduces the title or its leading word for the same goods or services, explain the ordinary meaning of the word and widespread unregistered use once, in the assessment of the proposed name, and weigh the client’s descriptive or in-product manner of use there too, not against that registration.",
  // A registration of the title or its leading word is rated on what the record indicates (design, 2026-12-07).
  nonUseAfterThePeriodOnTheRecord: "Where the period has ended and the record indicates no use for those goods by the owner or a business connected with it, say that the right may be vulnerable; that can lower the likelihood.",
  belowTheOwnersLikelyWinNamesTheFact: "If a registration that reproduces the title or its leading word for the same goods or services is assessed below the framework’s read that the owner is likely to win (Level D where the framework letters its levels), name the fact specific to that right that explains the result.",
  containedSeniorTitleOrLeadingWord: "The added-matter / affix reads apply where the shared element is weak, crowded or descriptive — not where the senior's **whole registered mark** is the title or its leading word for the same goods or services.",
  // The dispute type and the worked examples, read for every framework (design, 2026-12-07).
  theDisputeTypeWhereTheFrameworkRatesOne: "### The dispute type, where the framework rates one",
  // What counts as a connection between a trader and the registered owner, kept here once for every step that rates (design, 2026-12-15).
  rateEachInputOnTheRecord: "Rate each input on what the record indicates. Where the record gives a reason to connect a business trading under the mark with the registered owner — a source that credits the owner with the product, the owner’s name or domain on the product, a shared address — treat that trade as the owner’s for the rating. Use of the same mark by a business with nothing else to connect it to the owner is not a reason. Missing proof alone does not lower an input.",
  disputeTypeOnTheRecordForEveryFramework: "Where the framework in force rates a dispute type, or any input that turns on whether the owner’s trade meets the client’s, record the likelihood and that input separately, then apply the framework’s method. Choose the type the framework defines for market overlap where the record indicates that the registered owner, or a business the record connects with it, is active in the client’s field. Choose the type it defines for a conflict on the register alone where the record shows the owner outside the client’s field, or connects no trade with it. An unconfirmed connection is enough for the type. Trade in the client’s field is the ground for the market-overlap type; the framework’s most serious type needs the further facts its own definition names. A word’s ordinary meaning alone does not establish a type the framework defines by descriptiveness. Where the framework has no such input, the same facts bear on its own words for commercial overlap.",
  readAWorkedExampleByTheSameRule: "Read a worked example by the same rule. An example that rates a conflict lower for the client’s descriptive or in-product manner of use assumes there is no live registration of the title or its leading word for the same goods or services. An example that sets a middle band for an active competitor sets a floor for a similar mark, not a ceiling for such a registration.",
  // Where a registered mark sits in the title, what the rules for a registration of the title or its leading word take from it,
  // and the goods test for a registration of the whole title (design, 2026-12-08).
  titlePositionDefined: "The position of a registered mark in a form of the title is one of these. `whole`: the mark is the whole form. `begins`: the mark is the form's opening word or words. `part`: the mark is a whole later part that the form sets apart. `later`: the mark is a word or words inside the form that do not open it. `none`: anything else, a near spelling or a mark with any further word included. Work the position out from the mark and the title by these definitions; a mark that gives the word in another script, as a translation or a rendering of its sound, counts as the word. A position is not a rating: every registration is still compared with the title as a whole.",
  titleOrLeadingWordIsWholeOrBegins: "In these rules a registration reproduces the title or its leading word only where its position is `whole` or `begins`; a registration at `later` never does, whichever word is the more distinctive and whatever the earlier words mean.",
  everyRegistrationsGoodsAgainstTheStatedOffer: "Judge every registration's goods and services against what the order states the client will offer, never against the classes it lists. Quote the term of the registration that comes closest to that offer and say whether the offer falls within it. They are the same goods or services only where it does: goods that sit near the offer or share its class are not the same, and that the registration lacks some other term does not answer the question. Where the order states no product, say so and use the matter frame's.",
  // For a registration at `later`, the more distinctive word is not by itself a better-than-even claim (design, 2026-12-08).
  laterWordMoreDistinctiveIsNotBetterThanEven: "For a registration at `later`, that its word is the more distinctive word of the title does not by itself make a claim better than even.",
  // The ordinary defences, restored, apply only outside the rules for a registration of the title or its leading word
  // (design, 2026-12-08).
  defencesApplyOnlyOutsideTheTitleRules: "The defences, mitigants and top-band conditions this manual names elsewhere apply only to a registration that does not reproduce the title or its leading word for the same goods or services. For one that does, the rules stated for such a registration govern, and none of those lowers it.",
  // The ruled crowd line, kept here once for every step that rates.
  untilTheCrowdHasBeen: "until the crowd has been counted, narrowed by goods, and its survivors named.",
  // What makes a crowd count, kept when the place a competitor in one must land was removed (design, 2026-12-21).
  crowdNeverAutoDowngrades: "Never auto-downgrade on crowd volume alone; the crowd is dilution *evidence* for the judgment, never a machine rule.",
  crowdDoesNotDiluteAnActiveCompetitor: "a crowd does **not** dilute away an *active same-field brand operating in the applicant's core classes*",
  crowdIsCountedInTheConflictsLane: "counted **in that conflict's jurisdiction × goods lane**",
  crowdFrameNeedsAllThree: "**Absent any one of the three, the frame is unavailable",
  // Two rules of the language section the overview is handed whole, kept verbatim (design, 2026-12-18).
  noQuantitativeClaimsFromWebResearch: "No specific quantitative claims from web research.",
  staffLawyerFirmHistoryNote: "Staff lawyer — please check for firm-specific history on",
  // A partner's open authority is a condition, never coexistence (design, 2026-12-04).
  relationshipIsNotEvidenceAbout: "**A relationship is not evidence about the market.** Whether the two offerings meet is read from "
    + "the evidence: the use found, the goods, whether it is the same offering. The client's authority to use the ordered "
    + "title, and what the agreement covers, is a separate condition, stated as a condition action naming the finding, open "
    + "until the agreement is on the record. A partner's own permission to use the name is a different question.",
  // The facts the order states govern the product the rights are assessed for (design, 2026-12-08).
  statedFactsGovernTheProduct: "The facts extracted from the order are in `_driver/stated-facts.json`, each with its source. If that file is absent or does not identify the product, use the product stated in the original order, including in an ordinary sentence. If the order gives no product, say so and use the matter frame. If the original request is unavailable and the product is still unclear, say that the request was unavailable and use the matter frame. Where the matter frame disagrees with the product the client stated, assess every right for the product the client stated.",
  // A partner's open authority is a condition, never coexistence (design, 2026-12-04).
  flagPartnerCondition: "Flag instead a partner conflict placed among the marks that can coexist while that authority\n  is open → "
    + "**FLAG (partner-condition)**.",
  ownersDescriptiveUseOfTheTitle: "When the registration reproduces the title or its leading word for the same goods or services, explain what the owner’s descriptive use establishes. Distinguish how the owner uses the word, the field in which it trades and whether the registration is vulnerable for non-use. If the likelihood is reduced, identify the evidence specific to the right and explain how it bears on the claim. Use of the word as a description of the owner’s own product in the client’s field shows that the owner trades in that field; it does not by itself reduce the likelihood.",
  markWhoseMeaningTheClient: "A mark whose meaning is the client's mark or its dominant element, in any language, is weighed as a "
    + "same-family mark whatever its spelling.",
  donDumpLookAlikeShared: "- **Don't dump a look-alike or shared-meaning family when one member is in our field.**",
  butEnumeratedBlockForThe: "but *no* `enumerated` block for the exact-in-class-live name-list, and no narrowed list that was read "
    + "answers it, that exact slice is **unsearched, not clean**",
  saturatedDominantElementWithEnumerated: "A saturated dominant element with no enumerated exact slice, and no narrowed list that was read "
    + "answering it, is the canonical material gap.",
  saturatedDominantElementWithEnumerated2: "A saturated dominant element with no enumerated exact-in-class-live slice, and no narrowed list that "
    + "was read answering it, is an unsearched dangerous category, not a clearance.",
  // A partner's open authority is a condition, never coexistence (design, 2026-12-04).
  partnerAuthorityNotOnRecord: "Where the partner's authority over the ordered title is not on the record and the evidence shows "
    + "the same market, the risk is real: place it on that evidence and record the authority as the open question.",
  // Three rules that protect a close neighbour: what never counts against it, and what a drop needs. None names a tier.
  famousNeighboursCrossFields: "- **Famous-mark neighbours cross fields — don't off-field-filter them.**",
  carriedRegardlessFieldDivergence: "is carried *regardless of field-divergence*, and even if matter-context flags the owner's core business as "
    + "off-field.",
  mitigantNotReasonToDemote: "is a Stage-2 mitigant the digest/synthesis weighs, not a reason to demote it here.",
  activeSameFieldCoreClasses: "- **Active same-field brand in the core classes — don't down-place on mark-shape alone.**",
  carryFlagNeverDemoteOnShape: "carry an explicit `active same-field` flag, and never demote it on a mark-shape distinction",
  phoneticDistanceConfusionInput: "Onset / phonetic distance is a Stage-2 confusion-read input the digest/synthesis weighs",
  demotionNeedsSurfacedReason: "a demotion needs a real, surfaced reason, never a silent drop on shape.",
  carryMemberKeepFamily: "carry that member and keep the family as context.",
  familyDroppedMemberByMember: "a family is dropped member-by-member with a reason",
  sameFieldNotDownPlaced: "an *active same-field brand in the core classes* is not down-placed on phonetic distance alone",
});
