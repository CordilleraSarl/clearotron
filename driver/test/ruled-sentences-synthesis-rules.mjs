// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE SENTENCES OF skills/clearance-search/synthesis-rules.md THAT TESTS HOLD, IN ONE PLACE. Most are ruled wording a test guards on
// purpose, and a test that guards one names it from here rather than writing it out, so a ruled wording change is one edit.
// the-ruled-sentences-tests-hold-are-in-their-manuals.test.mjs checks each one is still in the manual, word for word.
export const SYNTHESIS_SENTENCES = Object.freeze({
  mustRecordItsSourceThe: "MUST record its source in the finding's `own_rights.source`, which the driver checks in the structured "
    + "finding record. **Know what the negative means:**",
  nonUseRevocationCancellationNot: "(non-use revocation/cancellation, \"not in actual use\", \"no marketplace use found\") MUST record",
  carryTheSubstanceDropThe: "Carry the substance, drop the number",
  theSameRuleCoversThe: "The same rule covers the FACT",
  bothPositionsAreRequired: "Both positions are required on",
  requiredExactlyTheSameSet: "required on exactly the same set, with the same two exemptions",
  theFindingSentenceMostTwo: "**The finding sentence.** At most two sentences, each at most 25 words, in words a client reads without "
    + "a glossary. The first states the outcome as a likelihood: who would win against whom, for what goods, "
    + "where. *\"[Owner]'s earlier [mark] would probably win against [your mark] for [goods] in [territory].\"* "
    + "The second, only when the first cannot carry it, states what the earlier right covers: *\"Their "
    + "registration covers [goods].\"* No \"prevail\". No semicolon, no arrow, no advice, no band word. Every "
    + "fact that does not fit goes in the legal and practical positions below, never dropped.",
  theFindingSentenceMostTwo2: "**The finding sentence.** At most two sentences, each at most 25 words, in words a client reads\nwithout "
    + "a glossary. The first states the outcome as a likelihood: who would win against whom, for\nwhat goods, "
    + "where. *\"[Owner]'s earlier [mark] would probably win against [your mark] for [goods] in\n[territory].\"* "
    + "The second, only when the first cannot carry it, states what the earlier right covers:\n*\"Their "
    + "registration covers [goods].\"* No \"prevail\". No semicolon, no arrow, no advice, no band word.\nEvery "
    + "fact that does not fit goes in the legal and practical positions below, never dropped.",
  theFindingSentenceTheShape: "### The finding sentence — the shape of the typed `net`",
  theGroupedReasonedNegative: "### The grouped reasoned negative",
  conclusionNotChainAnswersThe: "**A conclusion, not a chain.** It answers the single question a lawyer asks of this\n",
  findingsNetChainedAndDoes: "(`findings_net_chained`), and so does the pre-delivery lint (`net-conclusion-form`).\n\n",
  sayWhatTrueTheWorld: "Say what is true of the world instead.\n",
  whatConclusionLooksLikeName: "**WHAT A CONCLUSION LOOKS LIKE.** Name the parties and the territory, and state the outcome as "
    + "a\nlikelihood. *\"Nothing on the German register reaches the applicant's class-9 goods.\"*\n",
  // A partner's open authority is a condition, never coexistence (design, 2026-12-04).
  relationshipIsNotEvidenceAbout: "**A relationship is not evidence about the market.** Whether the two offerings meet is read from "
    + "the evidence: the use found, the goods, whether it is the same offering. The client's authority to use the ordered "
    + "title, and what the agreement covers, is a separate condition, stated as a condition action naming the finding, open "
    + "until the agreement is on the record. A partner's own permission to use the name is a different question.",
  // A registration of the title or its leading word is rated on what the record indicates (design, 2026-12-07).
  titleRegistrationMeaningOnce: "Where the registration reproduces the title or its leading word for the same goods or services, explain the ordinary meaning of the word and widespread unregistered use once, in the assessment of the proposed name, and weigh the client’s descriptive or in-product manner of use there too, not against that registration.",
  nonUseAfterThePeriodOnTheRecord: "Where the period has ended and the record indicates no use for those goods by the owner or a business connected with it, say that the right may be vulnerable; that can lower the likelihood.",
  belowTheOwnersLikelyWinNamesTheFact: "If a registration that reproduces the title or its leading word for the same goods or services is assessed below the framework’s read that the owner is likely to win (Level D where the framework letters its levels), name the fact specific to that right that explains the result.",
  // Where a registered mark sits in the title, what the rules for a registration of the title or its leading word take from it,
  // and the goods test for a registration of the whole title (design, 2026-12-08).
  titlePositionDefined: "The position of a registered mark in a form of the title is one of these. `whole`: the mark is the whole form. `begins`: the mark is the form's opening word or words. `part`: the mark is a whole later part that the form sets apart. `later`: the mark is a word or words inside the form that do not open it. `none`: anything else, a near spelling or a mark with any further word included. The message lists the computed positions and says which registrations it covers; one it covers and does not list is `none`. For a registration it does not cover, or one marked `unknown`, work the position out from the mark and the title by these definitions; a mark that gives the word in another script, as a translation or a rendering of its sound, counts as the word. A position is not a rating: every registration is still compared with the title as a whole.",
  titleOrLeadingWordIsWholeOrBegins: "In these rules a registration reproduces the title or its leading word only where its position is `whole`, or where its position is `begins` and the record shows a registered owner of that word, or a business the record connects with one, using the word for the kind of product the order states. A `begins` registration without that gets the ordinary comparison of the whole title. A registration at `later` never reproduces it, whichever word is the more distinctive and whatever the earlier words mean.",
  everyRegistrationsGoodsAgainstTheStatedOffer: "Judge every registration's goods and services against what the order states the client will offer, never against the classes it lists. A name used to market or promote a product is used for that product. Quote the term of the registration that comes closest to that offer and say whether the offer falls within it. They are the same goods or services only where it does: goods that sit near the offer or share its class are not the same, and that the registration lacks some other term does not answer the question. Where the order states no product, say so and use the matter frame's.",
  // For a registration at `later`, the more distinctive word is not by itself a better-than-even claim (design, 2026-12-08).
  laterWordMoreDistinctiveIsNotBetterThanEven: "For a registration at `later`, that its word is the more distinctive word of the title does not by itself make a claim better than even.",
  // The ordinary defences, restored, apply only outside the rules for a registration of the title or its leading word
  // (design, 2026-12-08).
  defencesApplyOnlyOutsideTheTitleRules: "The defences, mitigants and top-band conditions this manual names elsewhere apply only to a registration that does not reproduce the title or its leading word for the same goods or services. For one that does, the rules stated for such a registration govern, and none of those lowers it.",
  // The facts the order states govern the product the rights are assessed for (design, 2026-12-08).
  statedFactsGovernTheProduct: "The facts extracted from the order are in `_driver/stated-facts.json`, each with its source. If that file is absent or does not identify the product, use the product stated in the original order, including in an ordinary sentence. If the order gives no product, say so and use the matter frame. If the original request is unavailable and the product is still unclear, say that the request was unavailable and use the matter frame. Where the matter frame disagrees with the product the client stated, assess every right for the product the client stated.",
});
