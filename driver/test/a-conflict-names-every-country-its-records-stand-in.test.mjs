// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A CONFLICT NAMES EVERY COUNTRY ITS REGISTER RECORDS STAND IN. A finding that cites registrations in two countries
// was headed with the first registration's country alone, on its card, on its chart dot and in the rights-holders
// list beside the chart, and the audit workbook's Findings row named one country too. The second country and its
// registration number were only inside the folded register details, so a reader looking under the second country
// could conclude that nothing had been found there. Now the card heading, the dot and the workbook name every country
// the finding's own records stand in, all in the rights-holders list's order of countries, and the list shows the
// finding under each of them, once per country, linking to the one card. Only a cited register record puts a country
// there: an owner's address or a market where the name is used never does.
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
const FM = { title: "TALLOWMERE", matter: "every-country", classes: "9, 41", overall_label: "Moderate" };
const REPORT = (() => {
  const dir = mkdtempSync(join(tmpdir(), "every-country-"));
  try {
    writeFileSync(join(dir, "r.report.md"), ["---", "type: clearance-clearance", "matter: every-country", `title: ${FM.title}`,
      "overall_label: MEDIUM", "overall_badge: l3", "classes: 9, 41", "jurisdiction: Worldwide", "run: 2026-12-07", "---", ""].join("\n"));
    return parseReport(join(dir, "r.report.md"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();

const US = regionName("US");
const CA = regionName("CA");
const UK = regionName("UK");
const DE = regionName("DE");
const FR = regionName("FR");

const meters = { mark_similarity: { token: "high", basis: "verified-from-record" }, goods_proximity: { token: "high", basis: "verified-from-record" },
  use: { token: "low", basis: "inferred-from-signal" }, enforcer: { token: "low", basis: "inferred-from-signal" } };
const finding = (ordinal, mark, owner, registrations, extra = {}) => ({
  ordinal, mark, band: "Moderate", disposition: "adversarial", net: "A sentence.", quadrant: { x: 0.8, y: 0.8 }, meters,
  owner: { name: owner, ...extra.owner, registrations }, source: { source_type: extra.source ?? "register-vendor", resolved_link: "https://example.invalid/record" },
  ...(extra.use_check ? { use_check: extra.use_check } : {}),
});

// Finding 1 cites two U.S. records and one Canadian one. The order is the only difference between the two pages.
const TWO_COUNTRIES = [{ uri: "/mark/us/7001", classes: ["9"] }, { uri: "/mark/ca/7002", classes: ["9", "41"] }, { uri: "/mark/us/7003", classes: ["41"] }];
const OTHERS = [
  // One country, named by the record's jurisdiction field.
  finding(2, "TALLOWMEAD", "Quillfen Games Ltd", [{ uri: "/mark/gb/7004", jurisdiction: "GB", classes: ["9"] }]),
  // A marketplace finding: the owner's country is where the name is used, not a register.
  finding(3, "TALLOWMERE", "Brisket Lane Studio", [], { owner: { country: "FR" }, source: "common-law-marketplace",
    use_check: { source: "https://example.invalid/store/tallowmere" } }),
  // The first record carries no office; the owner's address is in Germany. Only the Canadian record is a register entry.
  finding(4, "TALLOW MERE", "Orrin Vale GmbH", [{ uri: "https://example.invalid/record/7005" }, { uri: "/mark/ca/7006" }], { owner: { country: "DE" } }),
  // Cited U.K. first, then U.S.; the list puts the United States first (its first conflict is number 1), so every
  // surface names the United States first.
  finding(5, "TALLOWMARE", "Penhallow Interactive Ltd", [{ uri: "/mark/gb/7007", jurisdiction: "GB" }, { uri: "/mark/us/7008" }]),
];
const ORDERS = { "cited U.S. first": TWO_COUNTRIES, "cited Canada first": [TWO_COUNTRIES[1], TWO_COUNTRIES[0], TWO_COUNTRIES[2]] };
const findingsFor = (regs) => [finding(1, "TALLOWMERE", "Hesketh Arcade Inc", regs), ...OTHERS];
const page = (regs) => renderHtml(REPORT, findingsFor(regs), [], { runId: "every-country", framework: FRAMEWORK });

const count = (html, re) => (html.match(re) ?? []).length;
const cardHeading = (html, n) => html.match(new RegExp(`id="c${n}"[\\s\\S]*?<h3 class="who mark-first">([\\s\\S]*?)</h3>`))?.[1] ?? "";
const dot = (html, n) => html.match(new RegExp(`<a href="#c${n}" aria-label="([^"]*)"[^>]*data-tip-sub="([^"]*)"`));
// The rights-holders list: each country's group, its count, and the conflicts listed in it, in the list's order.
const groups = (html) => {
  const panel = html.match(/<div class="panel keypanel">([\s\S]*?)<\/div>\s*<\/div>/)?.[1] ?? "";
  return [...panel.matchAll(/<details class="rrow[^"]*"[^>]*><summary><span class="rcode">([^<]*)<\/span><span class="rname">([^<]*)<\/span>[\s\S]*?<span class="rcount">(\d+)<\/span><\/summary><div class="rbody">([\s\S]*?)<\/div><\/details>/g)]
    .map(([, code, name, n, body]) => ({ code, name, n: Number(n), rows: [...body.matchAll(/<a class="keyrow" href="#c(\d+)">/g)].map((m) => Number(m[1])) }));
};
const groupNamed = (html, name) => groups(html).find((g) => g.name === name);
// The countries a text names, in the order it names them, out of those given.
const namedInOrder = (text, names) => names.filter((n) => text.includes(n)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
const listOrder = (html, names) => groups(html).map((g) => g.name).filter((n) => names.includes(n));

const workbookCountries = async (regs) => {
  const out = join(tmpdir(), `every-country-${process.pid}-${Math.random().toString(36).slice(2)}.xlsx`);
  try {
    await buildAudit({ findings: findingsFor(regs), coverage: [], fetchState: {}, verdict: { tier: "Moderate" }, jurisdiction: "Worldwide" },
      { findings: [], audit: [], negatives: [] }, out, FM.title, FM);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(out);
    const ws = wb.getWorksheet("Findings");
    const col = (name) => { let i = 0; ws.getRow(1).eachCell((c, n) => { if (c.value === name) i = n; }); return i; };
    const cOrd = col("#"), cCountry = col("Country");
    const byOrdinal = new Map();
    ws.eachRow((r, n) => { if (n > 1) byOrdinal.set(String(r.getCell(cOrd).value ?? ""), String(r.getCell(cCountry).value ?? "")); });
    return byOrdinal;
  } finally { rmSync(out, { force: true }); }
};

for (const [order, regs] of Object.entries(ORDERS)) {
  const html = page(regs);

  test(`${order}: the card heading names both countries before any record is opened`, () => {
    const h = cardHeading(html, 1);
    assert.ok(h, "card 1 has no heading");
    assert.match(h, new RegExp(US), "the card heading leaves out the United States");
    assert.match(h, new RegExp(CA), "the card heading leaves out Canada");
    assert.equal(count(h, new RegExp(US, "g")), 1, "a country with two records is named twice");
  });

  test(`${order}: the chart has one dot for the finding, and its tooltip and name give both countries`, () => {
    assert.equal(count(html, /<a href="#c1" aria-label=/g), 1, "the finding is not one dot");
    const [, name, sub] = dot(html, 1) ?? [];
    assert.ok(name, "the dot for finding 1 is missing");
    for (const c of [US, CA]) {
      assert.match(name, new RegExp(c), `the dot's accessible name leaves out ${c}`);
      assert.match(sub, new RegExp(c), `the dot's tooltip leaves out ${c}`);
    }
  });

  test(`${order}: the list beside the chart shows the finding once under each country, both linking to its one card`, () => {
    for (const c of [US, CA]) {
      const g = groupNamed(html, c);
      assert.ok(g, `the list has no ${c} group`);
      assert.equal(g.rows.filter((n) => n === 1).length, 1, `finding 1 is not listed exactly once under ${c}`);
    }
    // Two U.S. records, one finding: the U.S. group counts it once.
    const us = groupNamed(html, US);
    assert.equal(us.n, us.rows.length, "the U.S. group's count is not the number of conflicts it lists");
    assert.equal(count(html, /id="c1"/g), 1, "finding 1 is drawn as more than one card");
    assert.match(html, /Chart of 5 conflicts/, "the report's total counts a finding more than once");
  });

  test(`${order}: the card, the dot and the workbook name a conflict's countries in the list's order`, async () => {
    for (const [n, names] of [[1, [US, CA]], [5, [US, UK]]]) {
      const want = listOrder(html, names);
      assert.equal(want.length, 2, `the list does not hold both of finding ${n}'s countries`);
      assert.deepEqual(namedInOrder(cardHeading(html, n), names), want, `card ${n} does not follow the list's order`);
      const [, name, sub] = dot(html, n) ?? [];
      assert.deepEqual(namedInOrder(name ?? "", names), want, `dot ${n}'s accessible name does not follow the list's order`);
      assert.deepEqual(namedInOrder(sub ?? "", names), want, `dot ${n}'s tooltip does not follow the list's order`);
    }
    const book = await workbookCountries(regs);
    assert.equal(book.get("1"), listOrder(html, [US, CA]).join(" · "), "the workbook's Findings row does not name finding 1's countries as the card does");
    assert.equal(book.get("5"), listOrder(html, [US, UK]).join(" · "), "the workbook's Findings row does not name finding 5's countries as the card does");
    assert.equal(book.get("2"), UK, "a one-country finding's workbook row changed");
    assert.equal(book.get("3"), "FR", "a marketplace finding's workbook row lost its owner's country");
  });

  test(`${order}: a one-country finding stays under its one country`, () => {
    assert.match(cardHeading(html, 2), new RegExp(UK));
    assert.deepEqual(groups(html).filter((g) => g.rows.includes(2)).map((g) => g.name), [UK]);
  });

  test(`${order}: a market of use or an owner's address never becomes a register entry`, () => {
    // The marketplace finding sits only in the common-law group, and its card names no country.
    assert.equal(groupNamed(html, FR), undefined, "a market of use was listed as a register country");
    assert.doesNotMatch(cardHeading(html, 3), new RegExp(FR));
    // The finding whose only office is Canadian is under Canada, not under its owner's address.
    assert.doesNotMatch(cardHeading(html, 4), new RegExp(DE), "an owner's address was named as a register country");
    assert.match(cardHeading(html, 4), new RegExp(CA));
    assert.equal(groupNamed(html, DE), undefined, "an owner's address was listed as a register country");
    assert.equal(groupNamed(html, CA).rows.filter((n) => n === 4).length, 1);
  });
}
