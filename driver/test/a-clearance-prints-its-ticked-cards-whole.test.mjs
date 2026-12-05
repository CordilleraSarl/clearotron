// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A CLEARANCE PRINTS ITS TICKED CARDS WHOLE, AND EVERY OTHER FOLD AS IT READS ON SCREEN (owner, 2026-11-19, option 2).
//
// The export opened every fold on the page, which ran a median clearance to about 26 pages. Now the folds of each card
// the export prints (a ticked card, or a ruled-out card, which has no tick box) print open, record and reasoning
// included, with any fold such a card sits in; a fold the reader left closed prints its summary line and stays shut.
// Measured with a browser on the three clearance demos: 14 pages to 10, 12 to 10, 10 to 7, the pages the owner chose
// from. The verdict caption is not such a fold: it prints whole, its label off the paper, as before. The Knockout has no
// tick boxes and still prints every fold.
//
// A GOODS LIST IS THE EXCEPTION, ON BOTH (owner, 2026-12-01): "only expand the cards, not … Show all 260 terms because that
// just dumps 100s of things on to the page." In a card that prints whole, each goods list prints as the screen shows it:
// folded, its short preview and "… Show all N terms"; opened by the reader, the whole list. A Knockout is a level of
// clearance, so its goods lists behave the same. A browser measures the pages (scripts/report-print-layout-check.mjs);
// this holds the rules, the script and which page carries them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";
import { renderKnockoutHtml } from "../publish/render-knockout.mjs";
import { parseFindingsJson } from "../findings-model.mjs";
import { parseFrameworkManifest } from "../framework.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUN = join(HERE, "..", "..", "demo", "multi-country-focus-search", "run");
const clearance = () => {
  const v = parseFindingsJson(readFileSync(join(RUN, "findings.json"), "utf8"));
  return renderHtml(parseReport(join(RUN, "report.md")), v.findings, v.coverage, { runId: "demo" });
};
const PRINTING_CARD = ".card:not(:has(input.pickbox:not(:checked)))";

test("the clearance's print sheet keeps closed folds shut and opens every card the export prints", () => {
  const html = clearance();
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  for (const rule of [
    "details:not([open])>*:not(summary){display:none!important}",
    `${PRINTING_CARD} details:not(.rr-all)>*:not(summary),details:has(${PRINTING_CARD})>*:not(summary){display:block!important}`,
    "details:not([open])>summary{display:block!important}",
    'details:not([open])>summary::before{content:""!important}',
  ]) assert.ok(css.replace(/\s+/g, "").includes(rule.replace(/\s+/g, "")), `the print rule is missing: ${rule}`);
  assert.ok(css.lastIndexOf("details:not([open])>*:not(summary)") > css.lastIndexOf("details>*:not(summary){display:block!important}"),
    "the clearance's rules must come after the base sheet's open-every-fold rule");
});

test("the verdict caption prints whole and unlabelled, closed on screen or not", () => {
  const html = clearance();
  assert.match(html, /<details class="sub-more"><summary>/, "the demo's verdict caption no longer folds, so this measures nothing");
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n").replace(/\s+/g, "");
  const hidden = css.lastIndexOf("details.sub-more>summary{display:none!important}");
  const whole = css.lastIndexOf("details.sub-more>*:not(summary){display:block!important}");
  assert.ok(hidden >= 0 && whole >= 0, "the caption's print rules are missing");
  // As specific as the closed-fold rules, so the later rule wins: both must come after them.
  for (const closed of ["details:not([open])>summary{display:block!important}", "details:not([open])>*:not(summary){display:none!important}"]) {
    assert.ok(Math.min(hidden, whole) > css.lastIndexOf(closed), `a closed-fold rule comes after the caption's: ${closed}`);
  }
  // A browser hides a closed fold's body whatever its children's display, so the page opens the caption before printing;
  // afterprint puts every fold back as the screen had it.
  const js = html.match(/window\.addEventListener\('beforeprint',function\(\)\{[^\n]*\}\);/)?.[0] ?? "";
  assert.match(js, /d\.dataset\.o=d\.open\?'1':'';\}\);document\.querySelectorAll\('details\.sub-more'\)\.forEach\(function\(d\)\{d\.open=true;\}\);/,
    "the page does not open the verdict caption before printing, after keeping the screen's fold state");
});

test("before printing, the page opens only the folds of the cards the export prints, and their containers", () => {
  const js = clearance().match(/window\.addEventListener\('beforeprint',function\(\)\{[^\n]*\}\);/)?.[0] ?? "";
  assert.match(js, /d\.dataset\.o=d\.open\?'1':'';\}\);/, "the screen's fold state is not kept for after the print");
  assert.match(js, /var b=c\.querySelector\('input\.pickbox'\);if\(b&&!b\.checked\)return;c\.querySelectorAll\('details:not\(\.rr-all\)'\)\.forEach\(function\(d\)\{d\.open=true;\}\);for\(var p=c\.parentElement;p;p=p\.parentElement\)if\(p\.tagName==='DETAILS'\)p\.open=true;/,
    "an unticked card is opened, or a printing card's folds or containers are not");
  assert.doesNotMatch(js, /forEach\(function\(d\)\{d\.dataset\.o=d\.open\?'1':'';d\.open=true;\}\)/, "the page still opens every fold");
});

test("a row set apart prints its register record open, and the rest of it as it reads on screen", () => {
  // A conflict set apart is a row, not a card: its register record sat behind the row's own fold, which no export
  // opened, so its record printed closed while every printing card's record printed open (measured on a delivered
  // page, 2026-11-30). The row and its record now open for the print; its "Full detail" prints as it reads on screen.
  const js = clearance().match(/window\.addEventListener\('beforeprint',function\(\)\{[^\n]*\}\);/)?.[0] ?? "";
  assert.match(js, /document\.querySelectorAll\('details\.rn details\.rr-drill'\)\.forEach\(function\(d\)\{d\.open=true;for\(var p=d\.parentElement;p;p=p\.parentElement\)if\(p\.tagName==='DETAILS'\)p\.open=true;\}\);/,
    "a row's register record, or the row and the folds it sits in, is not opened for the print");
  assert.doesNotMatch(js, /details\.rn details\.drill'|details\.rn details'\)/, "a row's other folds are opened for the print too");
});

test("the Knockout carries none of it, and still prints every fold but a goods list", () => {
  const manifest = parseFrameworkManifest({ schema_version: 1, framework_key: "print-test", title: "Invented test framework", source_deck: "none",
    entity_label: "the company", bands: [{ label: "Serious", tone: "high" }, { label: "Slight", tone: "low" }],
    structure: { kind: "matrix", axes: ["Claim Grade", "Conflict Kind"] } });
  const html = renderKnockoutHtml({ batch: { overall: "Slight", executiveSummary: "summary" }, marks: [{ name: "SKARVELLE", rating: "Slight",
    classesSearched: [9], classesDriving: [9], basis: "A basis.", factors: [], counterFactors: [], mitigation: "", bullets: [], purpleNotes: [], findings: [] }] },
  manifest, { runId: "r1", overall: "Slight" });
  assert.ok(!html.includes(PRINTING_CARD) && !html.includes("details:not([open])>*:not(summary)"), "the Knockout loads the clearance's print sheet");
  assert.match(html, /details>\*:not\(summary\)\{display:block!important\}/, "the Knockout no longer prints every fold");
});

test("a goods list prints as the screen shows it, in a card that prints whole, on a clearance and on a Knockout", () => {
  // The owner, 2026-12-01, on a fully opened card: "only expand the cards, not … Show all 260 terms because that just
  // dumps 100s of things on to the page." Folded, a list prints its preview and its "… Show all N terms" line inline, as
  // on screen; the page's print preparation leaves it as the reader left it.
  const knockoutCss = readFileSync(join(HERE, "..", "publish", "templates", "knockout.css"), "utf8").replace(/\s+/g, "");
  const clearanceCss = [...clearance().matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n").replace(/\s+/g, "");
  for (const [which, css] of [["clearance", clearanceCss], ["Knockout", knockoutCss]]) {
    for (const rule of [
      "span.rr-txt:has(+.rr-all:not([open])){display:inline}",
      "details.rr-all:not([open])>summary{display:inline!important}",
    ]) assert.ok(css.includes(rule), `the ${which}'s print sheet lacks: ${rule}`);
  }
  assert.doesNotMatch(clearanceCss, /\.card:not\(:has\(input\.pickbox:not\(:checked\)\)\)span\.rr-txt:has\(\+\.rr-all\)\{display:none\}/,
    "a printed card still hides its goods lists' previews, which prints every list whole");
  const ko = readFileSync(join(HERE, "..", "publish", "render-knockout.mjs"), "utf8");
  assert.match(ko, /window\.addEventListener\('beforeprint',o\)/, "the Knockout no longer prepares its print");
  assert.match(ko, /var o=function\(\)\{document\.querySelectorAll\('details:not\(\.rr-all\)'\)\.forEach\(function\(d\)\{d\.open=true;\}\);\};/,
    "the Knockout opens its goods lists before printing");
});
