// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A LINE THAT CALLS SEARCHED FORMS UNSEARCHED GOES TO THE REPAIR OF THE PART THAT WROTE IT.
//
// A register that indexes marks in other scripts by their Latin spelling refuses the question put in the script and answers
// the form through its spelling. A report turned that refusal into "those forms could not be searched", in its writer's
// narrative, coverage row and coverage judgement's reason and in its overview, while the record held the forms as searched by
// their Latin spelling. The delivery check now finds such a line, in the texts a repair can correct, and hands it to the
// writer's repair or the overview's, in the one repair the delivery pass already makes, with the record's rows for those
// forms. A line still there afterwards stays in the run's record and reaches no reader's surface. Accurate accounts of a
// refusal, a real gap, a count, an unanswered question or a mixed group are left alone. Invented forms and text only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formScript, runLint, searchedFormsChecks, searchedFormsLineStop, SEARCHED_FORMS_CHECK, SEARCHED_FORMS_REPAIR, deliveryFlagLines } from "../predelivery-lint.mjs";
import { locateReportFaults, writersCitationFaults } from "../repair-targets.mjs";
import { readFileSync } from "node:fs";
import { evaluateClientGate } from "../publish/index.mjs";

const BY_LATIN_FOUND = "1 completed search(es) of its Latin spelling returned records; this register indexes marks in other scripts by their Latin spelling";
const BY_LATIN_NONE = "1 completed search(es) of its Latin spelling returned none; this register indexes marks in other scripts by their Latin spelling";
// One invented mark, QUORVANE, with its forms as the searches left them.
const FORMS = [
  { form: "QUORVANE", state: "searched-found", why: "2 completed search(es) asking it returned records" },
  { form: "КВОРВЕЙН", latinKey: "KVORVEJN", state: "searched-found", why: BY_LATIN_FOUND },            // Cyrillic, searched
  { form: "КВОРВЭЙН", state: "not-searched", why: "this market already has its script question" },  // Cyrillic, set aside
  { form: "КОРВЕЙН", state: "not-searched", why: "this market already has its script question" },   // Cyrillic, set aside
  { form: "ΚΒΟΡΒΕΙΝ", latinKey: "KVORVEIN", state: "searched-found", why: BY_LATIN_FOUND },            // Greek, searched
  { form: "ΚΟΡΒΕΙΝ", latinKey: "KORVEIN", state: "searched-negative", why: BY_LATIN_NONE },            // Greek, searched, none
  { form: "ΚΒΟΡΒΑΙΝ", state: "not-searched", why: "this market already has its script question" },  // Greek, set aside
  { form: "쿼베인", state: "not-searched", why: "no search asked it" },                                // Korean: a real gap
  { form: "كورفين", state: "no-answer", why: "asked; the register did not answer" },                  // Arabic: unanswered
  { form: "קוורבין", state: "counted-not-read", why: "the register counted 40 record(s) for the form" }, // Hebrew: count only
  { form: "QUORVANE ΠΡΟ", state: "searched-found", why: "1 completed search(es) asking it returned records" }, // mixed letters
];
const fails = (text, opts = {}) => searchedFormsChecks({ text, forms: FORMS, ...opts }).filter((c) => !c.pass);

test("a form's script is read from its own letters: one script and no Latin letter, or none", () => {
  assert.equal(formScript("КВОРВЕЙН"), "Cyrillic");
  assert.equal(formScript("ΚΒΟΡΒΕΙΝ"), "Greek");
  assert.equal(formScript("쿼베인"), "Korean");
  assert.equal(formScript("QUORVANE"), null);
  assert.equal(formScript("QUORVANE ΠΡΟ"), null, "a form mixing Latin letters with another script belongs to no script here");
  assert.equal(formScript("夸沃恩"), null, "Han is not read: the list does not say whether a Han form is Chinese or Japanese");
});

test("the two saved failures' shapes fire: searched forms said not to have been searched, or to have been refused", () => {
  for (const line of [
    "The Cyrillic and Greek forms could not be run.",                        // the draft's sentence, in kind
    "Cyrillic and Greek renderings — Not searched: the register refused them.", // a coverage row, in kind
    "Those Cyrillic and Greek forms could not be searched, so coverage is incomplete.", // a coverage judgement's reason
    "The Greek renderings were not reached on the register.",                 // an overview's passage
    "The Cyrillic forms in classes 5 and 32 were refused by the register.",   // a class number is not a part of the forms
    "Phonetic transliterations, Cyrillic and Greek forms — not searched: the register refused them.", // a row under its area
  ]) {
    const f = fails(line);
    assert.equal(f.length, 1, line);
    assert.equal(f[0].id, SEARCHED_FORMS_CHECK);
    assert.equal(f[0].family, "content-model");
    assert.ok(!f[0].structural, "not structural: it goes to a repair and never stops the run");
  }
  const one = fails("The Cyrillic and Greek forms could not be run.")[0];
  assert.deepEqual(one.scripts, ["Cyrillic", "Greek"]);
  assert.ok(one.detail.includes("By the record: Cyrillic: 1 of 3 form(s) searched, 1 of them only by their Latin spelling; Greek: 2 of 3 form(s) searched, 2 of them only by their Latin spelling."), one.detail);
});

test("a row under an area named for the transliterations fires, and a next row about transliteration does not excuse it", () => {
  const rows = "Phonetic transliterations, Cyrillic and Greek forms — not searched: the register refused them.\n"
    + "Register method — the register indexes filings in other scripts by transliteration.";
  const f = fails(rows, { register: "coverage" });
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].scripts, ["Cyrillic", "Greek"]);
  assert.equal(f[0].register, "coverage");
  // The word alone is not a statement that the forms were searched by it.
  assert.equal(fails("The Cyrillic forms were refused by the register, which indexes them by their Latin spelling.").length, 1);
});

test("the forms described as in a script, and a count that is the whole, are the claim and fire", () => {
  // "in … script" after a form noun describes the forms, not a search in the script.
  assert.deepEqual(fails("The forms in Cyrillic script were not searched.").map((f) => f.scripts), [["Cyrillic"]]);
  assert.deepEqual(fails("The renderings in Cyrillic and Greek script could not be searched.").map((f) => f.scripts), [["Cyrillic", "Greek"]]);
  // "all N", or N equal to the forms the record holds in that script (3 Cyrillic here), is every form, not a part.
  assert.deepEqual(fails("All 2 Cyrillic forms were not searched.").map((f) => f.scripts), [["Cyrillic"]]);
  assert.deepEqual(fails("The 3 Cyrillic forms were not searched.").map((f) => f.scripts), [["Cyrillic"]]);
  assert.deepEqual(fails("The three Greek renderings were refused by the register.").map((f) => f.scripts), [["Greek"]]);
  // A count short of the script's own is a part, and a search in a script stays a search.
  assert.deepEqual(fails("The 2 Cyrillic forms were not searched."), []);
  assert.deepEqual(fails("The question in Cyrillic script was refused."), []);
});

test("each line left alone is left alone by a named stop", () => {
  const totals = new Map([["Cyrillic", 3], ["Greek", 3]]);
  const stop = (s, w = s) => searchedFormsLineStop(s, w, totals);
  assert.equal(stop("Every form was searched."), "no-unsearched-claim");
  assert.equal(stop("The register refused the Cyrillic forms.", "The register refused the Cyrillic forms. Their Latin spellings were searched."), "latin-search-stated");
  assert.equal(stop("The Cyrillic form was not searched in its own script."), "a-search-in-a-script");
  assert.equal(stop("The Greek meaning forms were not searched."), "a-kind-of-form");
  assert.equal(stop("Two Cyrillic forms were set aside and not searched."), "a-part-of-the-forms");
  assert.equal(stop("The 2 Cyrillic forms were not searched."), "a-part-of-the-forms");
  assert.equal(stop("The searches in Cyrillic and Greek could not be run."), "no-form-noun");
  assert.equal(stop("The Cyrillic and Greek forms could not be run."), null);
  assert.equal(stop("All 2 Cyrillic forms were not searched."), null);
});

test("where a real gap and a false claim share a line, only the false part fires", () => {
  const f = fails("The Korean and Cyrillic forms could not be searched.");
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].scripts, ["Cyrillic"], "Korean is a real gap and is not named");
  assert.ok(!f[0].detail.includes("Korean:"));
});

test("a kind of form excuses only the script it describes: named beside a false claim, the claim still fires", () => {
  const scriptsOf = (t) => fails(t).flatMap((c) => c.scripts);
  // A kind named in another part of the line, as the saved reason did, leaves the scripts' claim standing.
  assert.deepEqual(scriptsOf("The Cyrillic and Greek forms could not be searched, and the Korean, Arabic, colour and translation forms were not searched."), ["Cyrillic", "Greek"]);
  assert.deepEqual(scriptsOf("The Cyrillic, Greek and meaning forms were not searched."), ["Cyrillic", "Greek"]);
  // A kind that describes the script's own forms is about that kind, and is left alone.
  for (const line of ["The Cyrillic meaning forms were not searched.", "The translations of the Greek forms were not searched.",
    "Greek-script translations were not searched."]) assert.deepEqual(scriptsOf(line), [], line);
  // A part stays a part once the kind beside it is set aside.
  assert.deepEqual(scriptsOf("Two of the Cyrillic forms were not searched, and the translation forms were not searched."), []);
  // The fixed phrasings of the narrowing still hold beside it.
  assert.deepEqual(scriptsOf("Both Greek forms were not searched."), ["Greek"]);
  assert.deepEqual(scriptsOf("Two of the three Cyrillic forms were not searched."), []);
  assert.deepEqual(scriptsOf("The question in Cyrillic script was refused."), []);
});

test("a part excuses only the script in its own clause, and a script word that names no forms is no claim", () => {
  const scriptsOf = (t) => fails(t).flatMap((c) => c.scripts);
  // A part of one script's forms beside a claim about another's: the claim stands.
  assert.deepEqual(scriptsOf("Two of the Cyrillic forms were set aside, and the Greek forms could not be searched."), ["Greek"]);
  assert.deepEqual(scriptsOf("The other Cyrillic forms were not searched, and the Greek forms were refused by the register."), ["Greek"]);
  // A part in the script's own clause still excuses it.
  assert.deepEqual(scriptsOf("Two Cyrillic forms were set aside and not searched."), []);
  // A script word that names a register, not forms, beside a true gap: the line is true, and left alone.
  assert.deepEqual(scriptsOf("The Korean forms were not searched, as the Greek register was not reached."), []);
  // The claim about forms named in a list, or as in a script, is still read.
  assert.deepEqual(scriptsOf("The Cyrillic, Greek and meaning forms were not searched."), ["Cyrillic", "Greek"]);
  assert.deepEqual(scriptsOf("The forms in Cyrillic script were not searched."), ["Cyrillic"]);
});

test("a line naming one searched form itself, and saying it was not searched, fires on that form's script", () => {
  const f = fails("КВОРВЕЙН was not searched.");
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].scripts, ["Cyrillic"]);
});

test("the repair is handed the line, the counts, the approved clause on Latin spellings and the record's own rows", () => {
  const d = fails("The Cyrillic and Greek forms could not be run.")[0].detail;
  assert.ok(d.includes('"The Cyrillic and Greek forms could not be run."'));
  assert.ok(d.includes(SEARCHED_FORMS_REPAIR));
  assert.ok(SEARCHED_FORMS_REPAIR.includes("A form whose state is searched-found or searched-negative was searched; where it was searched only by its Latin spelling, say that, and claim no search in its own script."),
    "the approved instruction's clause, word for word");
  assert.ok(SEARCHED_FORMS_REPAIR.includes("in the same place and at about the same length"));
  assert.ok(SEARCHED_FORMS_REPAIR.includes("the refusal itself may stay, as a refusal of that question"));
  assert.ok(SEARCHED_FORMS_REPAIR.includes("Call a form not searched only where its state is not-searched, asked but unanswered where it is no-answer, and counted but not read where it is counted-not-read."),
    "the approved instruction's sentence on each form's own state, word for word");
  assert.ok(d.startsWith('A line says the Cyrillic and Greek forms were not searched, or were refused, and does not say that any were searched: "'));
  assert.ok(d.includes("THE CLIENT'S FORMS AS THE REGISTER SEARCHES LEFT THEM (6):"), "the record's rows for the forms of those two scripts");
  assert.ok(d.includes("- КВОРВЕЙН (Latin spelling KVORVEJN): searched-found — " + BY_LATIN_FOUND));
  assert.ok(d.includes("- ΚΟΡΒΕΙΝ (Latin spelling KORVEIN): searched-negative — " + BY_LATIN_NONE));
  assert.ok(!d.includes("쿼베인") && !d.includes("QUORVANE ΠΡΟ"), "only the forms of the scripts the line names");
});

test("accurate accounts are left alone: refusals with their Latin result, gaps, counts, unanswered questions and mixed groups", () => {
  const controls = [
    // a native refusal, stated as refused, with the Latin-spelling result beside it: in the sentence, or the next
    "The register refused the Cyrillic and Greek forms in their own script, and their Latin spellings were searched and returned records.",
    "The register refused the Cyrillic and Greek forms. Their Latin spellings were searched and returned records.",
    "The register refused the questions in Cyrillic and Greek script.",
    "The Cyrillic form was not searched in its own script.",
    "The register refused the question in Cyrillic script. The Cyrillic form was searched by its Latin spelling and returned records.",
    // real gaps, a count and an unanswered question, each stated as what it is
    "The Korean forms were not searched.",
    "The Hebrew forms were not searched.",
    "The Arabic forms could not be searched.",
    "The Korean and Arabic renderings were not searched.",
    // mixed groups, stated part by part, and forms set aside stated as not searched
    "One Cyrillic form was searched by its Latin spelling; the other two were set aside and not searched.",
    "Two Cyrillic forms were set aside and not searched.",
    "The remaining Greek forms were not searched.",
    // different scripts in one sentence, each stated as it stands
    "The Korean and Arabic renderings were not searched, while the Cyrillic and Greek ones were searched by their Latin spelling.",
    // a kind of form, not the script's forms
    "The Greek meaning forms were not searched.",
    // a search, not a form; and a script this check does not read
    "The searches in Cyrillic and Greek could not be run.",
    "The Chinese forms were not searched.",
  ];
  for (const line of controls) assert.deepEqual(fails(line), [], line);
});

test("absent means silent: no forms, or none in a script this check reads, and the check emits nothing", () => {
  assert.deepEqual(searchedFormsChecks({ text: "The Cyrillic forms could not be run.", forms: null }), []);
  assert.deepEqual(searchedFormsChecks({ text: "The Cyrillic forms could not be run.", forms: [FORMS[0], FORMS[10]] }), []);
  const ok = searchedFormsChecks({ text: "Every form was searched.", forms: FORMS });
  assert.equal(ok.length, 1);
  assert.equal(ok[0].pass, true);
});

test("the delivery check reads the writer's narrative, coverage rows and coverage judgement's reason, and the overview", () => {
  const { failures } = runLint({
    reportMd: "# Report\n\nNothing here about scripts.\n",
    narrativeMd: "## Coverage\n\nThe Cyrillic and Greek forms could not be run.\n",
    overviewMd: "## What we ran\n\nThe Greek renderings were not reached on the register.\n",
    coverageRegister: [{ area: "Cyrillic and Greek renderings", note: "Not searched: the register refused them." },
      { area: "Korean renderings", note: "Not searched." }],
    coverageJudgmentReason: "Those Cyrillic and Greek forms could not be searched, so coverage is incomplete.",
    forms: FORMS,
  });
  const mine = failures.filter((f) => f.id === SEARCHED_FORMS_CHECK);
  assert.deepEqual(mine.map((f) => [f.surface, f.register ?? null]).sort(),
    [["narrative", null], ["report", "coverage"], ["report", "coverage_judgment"], ["report", null]].sort());
  // With no forms handed, none of it is read, as on every archived run.
  const archived = runLint({ reportMd: "# Report\n", narrativeMd: "The Cyrillic and Greek forms could not be run.\n" });
  assert.equal(archived.checks.filter((c) => c.id === SEARCHED_FORMS_CHECK).length, 0);
});

test("each fault goes to the repair of the part that wrote it: the overview's to the overview, the record's to the writer", () => {
  const overview = "## What we ran\n\nThe Greek renderings were not reached on the register.\n";
  const { failures } = runLint({
    reportMd: "# Report\n", overviewMd: overview, forms: FORMS,
    coverageRegister: [{ area: "Cyrillic and Greek renderings", note: "Not searched: the register refused them." }],
    coverageJudgmentReason: "Those Cyrillic and Greek forms could not be searched.",
  });
  const report = failures.filter((f) => f.id === SEARCHED_FORMS_CHECK && f.surface === "report");
  const card = { ordinal: 4, text: "### 4. An invented card\n\nA filing in class 32.\n" };
  const t = locateReportFaults(report, { cards: [card], overview, stamped: [], findings: [], forms: FORMS });
  assert.equal(t.overview.length, 1, "the overview's passage goes to the overview's repair");
  assert.ok(t.overview[0].detail.includes("The Greek renderings were not reached on the register."));
  assert.deepEqual(t.record.map((f) => f.register).sort(), ["coverage", "coverage_judgment"], "the writer's record holds the row and the reason");
  assert.equal(t.cards.size, 0, "no card holds it");
  assert.deepEqual(t.unlocated, []);
  for (const f of t.record) assert.deepEqual(writersCitationFaults(f, (o) => o), [f], "passed to the writer's repair as it is");
});

test("a line still there after the repair stays in the run's record: no reader's surface projects it, and the gate is unchanged", () => {
  const still = { ...fails("The Cyrillic and Greek forms could not be run.")[0] };
  // The report, the email and the workbook read their failed checks through one filter in publishing, which names it.
  const src = readFileSync(new URL("../publish/index.mjs", import.meta.url), "utf8");
  assert.match(src, /lint: \(lintSink\?\.checks \?\? \[\]\)\.filter\(c => deliveredFailure\(c\) && c\.id !== 'client-condition-dropped' && c\.id !== SEARCHED_FORMS_CHECK\)/,
    "publish hands a reader's surface the failed checks without it");
  const projected = [still].filter((c) => c.id !== SEARCHED_FORMS_CHECK);
  assert.deepEqual(deliveryFlagLines(projected), [], "no reader line is added for it");
  const gate = evaluateClientGate({ lintFailingIds: [SEARCHED_FORMS_CHECK] });
  assert.deepEqual(gate.reasons ?? [], [], "it holds and closes nothing");
});
