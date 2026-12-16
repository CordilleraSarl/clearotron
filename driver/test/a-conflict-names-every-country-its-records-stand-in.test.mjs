// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A CONFLICT NAMES EVERY COUNTRY ITS REGISTER RECORDS STAND IN. A finding that cites registrations in two countries
// was headed with the first registration's country alone, on its card, on its chart dot and in the rights-holders
// list beside the chart, and the audit workbook's Findings row named one country too. The second country and its
// registration number were only inside the folded register details, so a reader looking under the second country
// could conclude that nothing had been found there. Now the card heading, the dot and the workbook name every country
// the finding's own records stand in, all in the rights-holders list's order of countries, and the list can find the
// finding from each of them, linking to the one card: its row once, under the first of its countries, naming them all,
// and its number under each of the others (owner, 2026-12-16). Only a cited register record puts a country there: an
// owner's address or a market where the name is used never does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";
import { buildAudit } from "../publish/xlsx.mjs";
import { regionName } from "../publish/regions.mjs";
import { parseFrameworkManifest } from "../framework.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUN = join(HERE, "..", "..", "demo", "global-preliminary-search", "run");
const FRAMEWORK = parseFrameworkManifest(JSON.parse(readFileSync(join(RUN, "_driver", "framework.json"), "utf8")));
const FM = { title: "TALLOWMERE", matter: "every-country", classes: "3, 5", overall_label: "Moderate" };
const REPORT = (() => {
  const dir = mkdtempSync(join(tmpdir(), "every-country-"));
  try {
    writeFileSync(join(dir, "r.report.md"), ["---", "type: clearance-clearance", "matter: every-country", `title: ${FM.title}`,
      "overall_label: MEDIUM", "overall_badge: l3", "classes: 3, 5", "jurisdiction: Worldwide", "run: 2026-12-07", "---", ""].join("\n"));
    return parseReport(join(dir, "r.report.md"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();

const JP = regionName("JP");
const BR = regionName("BR");
const CH = regionName("CH");
const NL = regionName("NL");
const IT = regionName("IT");

const meters = { mark_similarity: { token: "high", basis: "verified-from-record" }, goods_proximity: { token: "high", basis: "verified-from-record" },
  use: { token: "low", basis: "inferred-from-signal" }, enforcer: { token: "low", basis: "inferred-from-signal" } };
const finding = (ordinal, mark, owner, registrations, extra = {}) => ({
  ordinal, mark, band: "Moderate", disposition: "adversarial", net: "A sentence.", quadrant: { x: 0.8, y: 0.8 }, meters,
  owner: { name: owner, ...extra.owner, registrations }, source: { source_type: extra.source ?? "register-vendor", resolved_link: "https://example.invalid/record" },
  ...(extra.use_check ? { use_check: extra.use_check } : {}),
});

// Finding 1 cites two Japanese records and one Brazilian one. The order is the only difference between the two pages.
const TWO_COUNTRIES = [{ uri: "/mark/jp/7001", classes: ["3"] }, { uri: "/mark/br/7002", classes: ["3", "5"] }, { uri: "/mark/jp/7003", classes: ["5"] }];
const OTHERS = [
  // One country, named by the record's jurisdiction field.
  finding(2, "TALLOWMEAD", "Quillfen Apothecary SA", [{ uri: "/mark/ch/7004", jurisdiction: "CH", classes: ["5"] }]),
  // A marketplace finding: the owner's country is where the name is used, not a register.
  finding(3, "TALLOWMERE", "Brisket Lane Soapworks", [], { owner: { country: "IT" }, source: "common-law-marketplace",
    use_check: { source: "https://example.invalid/store/tallowmere" } }),
  // The first record carries no office; the owner's address is in the Netherlands. Only the Brazilian record is a register entry.
  finding(4, "TALLOW MERE", "Orrin Vale BV", [{ uri: "https://example.invalid/record/7005" }, { uri: "/mark/br/7006" }], { owner: { country: "NL" } }),
  // Cited Switzerland first, then Japan; the list puts Japan first (its first conflict is number 1), so every surface
  // names Japan first.
  finding(5, "TALLOWMARE", "Penhallow Skincare Ltda", [{ uri: "/mark/ch/7007", jurisdiction: "CH" }, { uri: "/mark/jp/7008" }]),
];
const ORDERS = { "cited Japan first": TWO_COUNTRIES, "cited Brazil first": [TWO_COUNTRIES[1], TWO_COUNTRIES[0], TWO_COUNTRIES[2]] };
const findingsFor = (regs) => [finding(1, "TALLOWMERE", "Hesketh Botanicals KK", regs), ...OTHERS];
const page = (regs) => renderHtml(REPORT, findingsFor(regs), [], { runId: "every-country", framework: FRAMEWORK });

const count = (html, re) => (html.match(re) ?? []).length;
const cardHeading = (html, n) => html.match(new RegExp(`id="c${n}"[\\s\\S]*?<h3 class="who mark-first">([\\s\\S]*?)</h3>`))?.[1] ?? "";
const dot = (html, n) => html.match(new RegExp(`<a href="#c${n}" aria-label="([^"]*)"[^>]*data-tip-sub="([^"]*)"`));
// The rights-holders list: each country's group, its count, the conflicts drawn as rows in it and the conflicts it links
// by number, in the list's order.
const groups = (html) => {
  const at = html.indexOf('<div class="panel keypanel">');
  const panel = at < 0 ? "" : html.slice(at, html.indexOf('<div class="sec" id="conflicts">', at));
  return [...panel.matchAll(/<details class="rrow[^"]*"[^>]*><summary><span class="rcode">([^<]*)<\/span><span class="rname">([^<]*)<\/span>[\s\S]*?<span class="rcount">(\d+)<\/span><\/summary><div class="rbody">([\s\S]*?)<\/div><\/details>/g)]
    .map(([, code, name, n, body]) => ({ code, name, n: Number(n), body,
      rows: [...body.matchAll(/<a class="keyrow" href="#c(\d+)">/g)].map((m) => Number(m[1])),
      refs: [...body.matchAll(/<a class="kref" href="#c(\d+)"/g)].map((m) => Number(m[1])) }));
};
const groupNamed = (html, name) => groups(html).find((g) => g.name === name);
// The countries a text names, in the order it names them, out of those given.
const namedInOrder = (text, names) => names.filter((n) => text.includes(n)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
const listOrder = (html, names) => groups(html).map((g) => g.name).filter((n) => names.includes(n));

// The audit workbook for these findings: its Findings rows' Country cells by conflict number, and the checks it reports.
const workbookFor = async (findings, extra = {}) => {
  const out = join(tmpdir(), `every-country-${process.pid}-${Math.random().toString(36).slice(2)}.xlsx`);
  try {
    const res = await buildAudit({ findings, coverage: [], fetchState: {}, verdict: { tier: "Moderate" }, jurisdiction: "Worldwide", ...extra },
      { findings: [], audit: [], negatives: [] }, out, FM.title, FM);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(out);
    const ws = wb.getWorksheet("Findings");
    const col = (name) => { let i = 0; ws.getRow(1).eachCell((c, n) => { if (c.value === name) i = n; }); return i; };
    const cOrd = col("#"), cCountry = col("Country");
    const byOrdinal = new Map();
    ws.eachRow((r, n) => { if (n > 1) byOrdinal.set(String(r.getCell(cOrd).value ?? ""), String(r.getCell(cCountry).value ?? "")); });
    return { countries: byOrdinal, violations: res?.gateViolations ?? [] };
  } finally { rmSync(out, { force: true }); }
};
const workbookCountries = async (regs) => (await workbookFor(findingsFor(regs))).countries;

for (const [order, regs] of Object.entries(ORDERS)) {
  const html = page(regs);

  test(`${order}: the card heading names both countries before any record is opened`, () => {
    const h = cardHeading(html, 1);
    assert.ok(h, "card 1 has no heading");
    assert.match(h, new RegExp(JP), "the card heading leaves out Japan");
    assert.match(h, new RegExp(BR), "the card heading leaves out Brazil");
    assert.equal(count(h, new RegExp(JP, "g")), 1, "a country with two records is named twice");
  });

  test(`${order}: the chart has one dot for the finding, and its tooltip and name give both countries`, () => {
    assert.equal(count(html, /<a href="#c1" aria-label=/g), 1, "the finding is not one dot");
    const [, name, sub] = dot(html, 1) ?? [];
    assert.ok(name, "the dot for finding 1 is missing");
    for (const c of [JP, BR]) {
      assert.match(name, new RegExp(c), `the dot's accessible name leaves out ${c}`);
      assert.match(sub, new RegExp(c), `the dot's tooltip leaves out ${c}`);
    }
  });

  test(`${order}: the list beside the chart draws the finding's row once, naming both countries, and links it from the other`, () => {
    const [first, other] = listOrder(html, [JP, BR]);
    const home = groupNamed(html, first), away = groupNamed(html, other);
    assert.ok(home && away, "the list lacks one of the finding's countries");
    assert.equal(groups(html).reduce((a, g) => a + g.rows.filter((n) => n === 1).length, 0), 1, "finding 1 is not drawn as exactly one row");
    assert.deepEqual([home.rows.includes(1), home.refs.includes(1)], [true, false], `finding 1's row is not under ${first}, the first of its countries`);
    assert.deepEqual([away.rows.includes(1), away.refs.filter((n) => n === 1).length], [false, 1], `${other} does not link finding 1 once by its number`);
    const row = home.body.match(/<a class="keyrow" href="#c1">[\s\S]*?<\/a>/)?.[0] ?? "";
    assert.deepEqual(namedInOrder(row, [JP, BR]), [first, other], "the row does not name both countries in the list's order");
    // After the holder, classes and source, on the one line the row's holder line becomes: the codes the groups are headed
    // with, in the same order, each named for a screen reader and on hover as its group heading names it.
    const codeOf = { [JP]: "JP", [BR]: "BR" };
    const chip = (name) => `<span class="rcode" title="${name}"><span aria-hidden="true">${codeOf[name]}</span><span class="vh">${name}</span></span>`;
    const line = row.match(/<span class="kcl">([\s\S]*)<\/span><\/a>$/)?.[1] ?? "";
    assert.ok(line.startsWith("Hesketh Botanicals KK · "), "the line does not open with the holder");
    assert.ok(line.endsWith(` · <span class="kcs">${chip(first)} ${chip(other)}</span>`), "the line does not end with the countries' codes, named as their groups are");
    assert.doesNotMatch(row, /<em>/, "a multi-country row keeps a second holder line");
    for (const g of [home, away]) assert.ok(html.includes(`<span class="rcode">${codeOf[g.name]}</span><span class="rname">${g.name}</span>`), `the ${g.name} group heading does not pair its code with that name`);
    const ref = away.body.match(/<a class="kref" href="#c1" aria-label="([^"]*)"/)?.[1] ?? "";
    assert.deepEqual(namedInOrder(ref, [JP, BR]), [first, other], "the number's accessible name does not say what the dot's does");
    assert.match(away.body, new RegExp(`<a class="kref" href="#c1" aria-label="${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}" title="${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}">`), "the number does not show its name on hover");
    // Two Japanese records, one finding: the Japan group counts it once, and each count is the conflicts standing there.
    for (const g of [home, away]) assert.equal(g.n, g.rows.length + g.refs.length, `the ${g.name} group's count is not the number of conflicts standing in it`);
    assert.equal(count(html, /id="c1"/g), 1, "finding 1 is drawn as more than one card");
    assert.match(html, /Chart of 5 conflicts/, "the report's total counts a finding more than once");
  });

  test(`${order}: the card, the dot and the workbook name a conflict's countries in the list's order`, async () => {
    for (const [n, names] of [[1, [JP, BR]], [5, [JP, CH]]]) {
      const want = listOrder(html, names);
      assert.equal(want.length, 2, `the list does not hold both of finding ${n}'s countries`);
      assert.deepEqual(namedInOrder(cardHeading(html, n), names), want, `card ${n} does not follow the list's order`);
      const [, name, sub] = dot(html, n) ?? [];
      assert.deepEqual(namedInOrder(name ?? "", names), want, `dot ${n}'s accessible name does not follow the list's order`);
      assert.deepEqual(namedInOrder(sub ?? "", names), want, `dot ${n}'s tooltip does not follow the list's order`);
    }
    const book = await workbookCountries(regs);
    assert.equal(book.get("1"), listOrder(html, [JP, BR]).join(" · "), "the workbook's Findings row does not name finding 1's countries as the card does");
    assert.equal(book.get("5"), listOrder(html, [JP, CH]).join(" · "), "the workbook's Findings row does not name finding 5's countries as the card does");
    assert.equal(book.get("2"), CH, "a one-country finding's workbook row changed");
    assert.equal(book.get("3"), "", "a marketplace finding's workbook row names a country its card does not");
    assert.equal(book.get("4"), BR, "the workbook names an owner's address as a register country");
  });

  test(`${order}: a one-country finding stays under its one country`, () => {
    assert.match(cardHeading(html, 2), new RegExp(CH));
    assert.deepEqual(groups(html).filter((g) => g.rows.includes(2) || g.refs.includes(2)).map((g) => g.name), [CH]);
    assert.doesNotMatch(groupNamed(html, CH).body.match(/<a class="keyrow" href="#c2">[\s\S]*?<\/a>/)?.[0] ?? "", new RegExp(`${JP}|${BR}`),
      "a one-country finding's row names a country it does not stand in");
  });

  test(`${order}: beside a record with an office, a market of use or an owner's address never adds a country`, () => {
    // The marketplace finding sits only in the common-law group, and its card names no country.
    assert.equal(groupNamed(html, IT), undefined, "a market of use was listed as a register country");
    assert.doesNotMatch(cardHeading(html, 3), new RegExp(IT));
    // The finding whose only office is Brazilian is under Brazil, not under its owner's address.
    assert.doesNotMatch(cardHeading(html, 4), new RegExp(NL), "an owner's address was named as a register country");
    assert.match(cardHeading(html, 4), new RegExp(BR));
    assert.equal(groupNamed(html, NL), undefined, "an owner's address was listed as a register country");
    assert.equal(groupNamed(html, BR).rows.filter((n) => n === 4).length, 1);
  });
}

test("a withdrawn finding changes no country order: the card and the workbook name the same countries in the same order", async () => {
  // A withdrawn finding renders nowhere; were it counted, its Brazilian record would put Brazil first in the workbook.
  const findings = [
    { ...finding(1, "TALLOWMOOR", "Ashgrove Tinctures SA", [{ uri: "/mark/br/7101" }]), disposition: "withdrawn", withdrawn_reason: "Set aside on review." },
    finding(2, "TALLOWMERE", "Hesketh Botanicals KK", [{ uri: "/mark/jp/7102" }, { uri: "/mark/br/7103" }]),
  ];
  const html = renderHtml(REPORT, findings, [], { runId: "every-country", framework: FRAMEWORK });
  const onCard = namedInOrder(cardHeading(html, 2), [JP, BR]);
  assert.deepEqual(onCard, [JP, BR], "card 2 does not name both countries in the list's order");
  const { countries } = await workbookFor(findings);
  assert.equal(countries.get("2"), onCard.join(" · "), "the workbook orders the countries by a finding the page does not show");
});

test("a register row whose owner has no country on file still cites its record by office and number", async () => {
  // On a register that publishes no record pages the office and the number are the citation. The office is the record's
  // own, so a blank owner's country no longer reads as "nothing identifies the record".
  const findings = [{ ...finding(1, "TALLOWMERE", "Hesketh Botanicals KK", [{ uri: "/mark/jp/7201", classes: ["3"] }]),
    source: { source_type: "register-vendor", resolved_link: "" } }];
  const { countries, violations } = await workbookFor(findings, { registerPublishesRecordPages: false });
  assert.equal(countries.get("1"), JP);
  assert.deepEqual(violations.filter((v) => /nothing identifies the record/.test(v)), [], violations.join(" | "));
});
