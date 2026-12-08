// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE SENTENCES OF skills/narrative-refutation/SKILL.md THAT TESTS HOLD, IN ONE PLACE. Most are ruled wording a test guards on
// purpose, and a test that guards one names it from here rather than writing it out, so a ruled wording change is one edit.
// the-ruled-sentences-tests-hold-are-in-their-manuals.test.mjs checks each one is still in the manual, word for word.
export const REFUTATION_SENTENCES = Object.freeze({
  listEveryCorrectableDefect: "List every correctable defect. Choose the verdict by the severity grounds below.",
  reportEveryDefect: "Report every defect and apply the verdict grounds above, even when correcting it requires another pass.",
  theDriverChecksTheStructured: "The driver checks the structured finding record. A required use-check source belongs in that record. An "
    + "unknown use status does not require an invented source. The reviewer checks whether the available "
    + "evidence supports the claim.",
  useNegativeWithoutSearch: "**Use-negative without a search.**",
  checkUseCheckSourceAnd: "check `use_check.source` and the held answer supporting that claim",
  forEveryMaterialJurisdictionNamed: "- For every material jurisdiction named in `matter-context`: is it accounted for — by a ledger row, by "
    + "a complete worldwide answer, or inside the count of a crowd the identical mark's narrowing left? If no "
    + "question reached it at all, **FLAG (missing-coverage-row)** — the run cannot account for a jurisdiction "
    + "it called material.",
  missingCoverageRowMatterContext: "`missing-coverage-row` — a `matter-context` material jurisdiction no question reached at all",
  useMatterFrameMaterialJurisdiction: "**Use `matter-frame`'s material-jurisdiction list as your coverage checklist.** Confirm that the run "
    + "searched every jurisdiction it called material — by its own question, by a complete worldwide answer, "
    + "or inside the count of a crowd the identical mark's narrowing left — or honestly deferred it. Check the "
    + "grounds of validated placement decisions against the evidence; flag an unsupported decision.",
  confirmedCleanRowForJurisdiction: "a `confirmed-clean` row for a jurisdiction no search covered — neither its own question nor a complete "
    + "answer over a wider scope that contains it — is itself suspect",
  confirmThatTheRunSearched: "Confirm that the run searched every jurisdiction it called material — by its own question, by a "
    + "complete worldwide answer, or inside the count of a crowd the identical mark's narrowing left — or "
    + "honestly deferred it.",
  andOptionallyPositionsTheRecord: "and optionally `positions` (the record ids of the writer's excluded positions it is about, as their "
    + "list names them, or of records placement set aside, or the ids of web-only positions as their list gives them), and optionally `lines` (the addresses of the parts of the report it is about that are "
    + "not findings, copied from the dispatch's address list).",
  identifyWhatEachFlagAbout: "**Identify what each flag is about** — the `on` field",
  meansExistingFindingNamedFor: "`[on: -]` means no existing finding is named. For an excluded position, or a record placement set "
    + "aside, supply its record id in "
    + "`positions`; for a web-only position, supply the id its list gives it. For a coverage line, an action, a mark assessment read or a narrative section with a "
    + "listed address, supply that address in `lines`. Name any passage without a listed address in `text`. "
    + "Omit all three fields only when none applies to the flag. A flag may carry `on`, `positions` and "
    + "`lines` together.",
  theWriterCorrectsTheNamed: "The writer corrects the named findings, excluded positions, and document passages, together with "
    + "conclusions that depend on them. Unaffected findings stay unchanged. The recheck reviews that same "
    + "scope and any additional changes the writer had to make, using its recorded reasons. A missing finding "
    + "number does not make the whole report open for revision.",
  insuranceAgainstDiffThatMissed: "insurance against a diff that missed something",
  doesTheReportAnswerThe: "Does the report answer the client's question: who could object, how strong they are, what the client "
    + "should do? Are the marks a lawyer would list present, and is each position written from the record that "
    + "matters? Answer that before any check on wording.",
  // A partner's open authority is a condition, never coexistence (design, 2026-12-04).
  flagPartnerCondition: "Flag instead a partner conflict placed among the marks that can coexist while that authority\n  is open → "
    + "**FLAG (partner-condition)**.",
  // A registration of the title or its leading word is rated on what the record indicates (design, 2026-12-07).
  rateEachInputOnTheRecord: "Rate each input on what the record indicates. Where the record gives a reason to connect a business trading under the mark with the registered owner — a source that credits the owner with the product, the owner’s name or domain on the product, a shared address — treat that trade as the owner’s for the rating. Use of the same mark by a business with nothing else to connect it to the owner is not a reason. Missing proof alone does not lower an input.",
  belowTheOwnersLikelyWinNamesTheFact: "If a registration that reproduces the title or its leading word for the same goods or services is assessed below the framework’s read that the owner is likely to win (Level D where the framework letters its levels), name the fact specific to that right that explains the result.",
  ownersDescriptiveUseOfTheTitle: "When the registration reproduces the title or its leading word for the same goods or services, explain what the owner’s descriptive use establishes. Distinguish how the owner uses the word, the field in which it trades and whether the registration is vulnerable for non-use. If the likelihood is reduced, identify the evidence specific to the right and explain how it bears on the claim. Use of the word as a description of the owner’s own product in the client’s field shows that the owner trades in that field; it does not by itself reduce the likelihood.",
  // The dispute type and the worked examples, read for every framework (design, 2026-12-07).
  disputeTypeOnTheRecordForEveryFramework: "Where the framework in force rates a dispute type, or any input that turns on whether the owner’s trade meets the client’s, record the likelihood and that input separately, then apply the framework’s method. Choose the type the framework defines for market overlap where the record indicates that the registered owner, or a business the record connects with it, is active in the client’s field. Choose the type it defines for a conflict on the register alone where the record shows the owner outside the client’s field, or connects no trade with it. An unconfirmed connection is enough for the type. Trade in the client’s field is the ground for the market-overlap type; the framework’s most serious type needs the further facts its own definition names. A word’s ordinary meaning alone does not establish a type the framework defines by descriptiveness. Where the framework has no such input, the same facts bear on its own words for commercial overlap.",
  // Where a registered mark sits in the title, what the rules for a registration of the title or its leading word take from it,
  // and the goods test for a registration of the whole title (design, 2026-12-08).
  titlePositionDefined: "The position of a registered mark in a form of the title is one of these. `whole`: the mark is the whole form. `begins`: the mark is the form's opening word or words. `part`: the mark is a whole later part that the form sets apart. `later`: the mark is a word or words inside the form that do not open it. `none`: anything else, a near spelling or a mark with any further word included. The message lists the computed positions and says which registrations it covers; one it covers and does not list is `none`. For a registration it does not cover, or one marked `unknown`, work the position out from the mark and the title by these definitions; a mark that gives the word in another script, as a translation or a rendering of its sound, counts as the word. A position is not a rating: every registration is still compared with the title as a whole.",
  titleOrLeadingWordIsWholeOrBegins: "In these rules a registration reproduces the title or its leading word only where its position is `whole`, or where its position is `begins` and the record shows a registered owner of that word, or a business the record connects with one, using the word for the kind of product the order states. A `begins` registration without that gets the ordinary comparison of the whole title. A registration at `later` never reproduces it, whichever word is the more distinctive and whatever the earlier words mean.",
  everyRegistrationsGoodsAgainstTheStatedOffer: "Judge every registration's goods and services against what the order states the client will offer, never against the classes it lists. A name used to market or promote a product is used for that product. Quote the term of the registration that comes closest to that offer and say whether the offer falls within it. They are the same goods or services only where it does: goods that sit near the offer or share its class are not the same, and that the registration lacks some other term does not answer the question. Where the order states no product, say so and use the matter frame's.",
  // For a registration at `later`, the more distinctive word is not by itself a better-than-even claim (design, 2026-12-08).
  laterWordMoreDistinctiveIsNotBetterThanEven: "For a registration at `later`, that its word is the more distinctive word of the title does not by itself make a claim better than even.",
  // The facts the order states govern the product the rights are assessed for (design, 2026-12-08).
  statedFactsGovernTheProduct: "The facts extracted from the order are in `_driver/stated-facts.json`, each with its source. If that file is absent or does not identify the product, use the product stated in the original order, including in an ordinary sentence. If the order gives no product, say so and use the matter frame. If the original request is unavailable and the product is still unclear, say that the request was unavailable and use the matter frame. Where the matter frame disagrees with the product the client stated, assess every right for the product the client stated.",
});
