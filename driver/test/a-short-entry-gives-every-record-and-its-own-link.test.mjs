// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the real fold, plan, assembly and page on invented findings; no model and no network
//
// A SHORT ENTRY GIVES EVERY RECORD'S NUMBER, AND A LINK ONLY ON ITS OWN. A right folded from two records keeps both numbers and
// the link of the one rated higher. The Markdown wrote the first number with that link, whichever record it opened, and left
// the other number out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registrationOfSource } from "../report-card-record.mjs";
import { memberLine, shortEntryBody } from "../write-up-render.mjs";
import { finding, published, TOP, VENDOR } from "./helpers/short-entry-report.mjs";

const EU = "/mark/eu/018777001", GB = "/mark/gb/UK00003555002";
const at = (uri) => ({ num: uri.split("/").at(-1), link: `https://records.example.test${uri}` });
for (const [first, second] of [[EU, GB], [GB, EU]]) for (const higher of [first, second])
  test(`a right folded from ${first.slice(6, 8)} then ${second.slice(6, 8)} records, the ${higher.slice(6, 8)} one rated higher: both numbers, and the link on its own record`, () => {
    const band = (uri) => (uri === higher ? "Moderate" : "Manageable"), part = (o, uri) => finding(o, "LANTERN REEF", "Yelden Oy", band(uri), [uri], VENDOR(uri));
    const { fs, md, row } = published([TOP, part(2, first), part(3, second)]); assert.equal(fs.length, 2, "premise: the two fold into one");
    assert.equal(fs[1].source.resolved_link, at(higher).link, "premise: the fold keeps the higher record's link"); assert.deepEqual(fs[1].owner.registrations.map((r) => r.uri), [first, second]);
    const other = higher === first ? second : first, linked = `[Register · ${at(higher).num}](${at(higher).link})`, want = [first, second].map((u) => (u === higher ? linked : at(u).num)).join(", ");
    assert.ok(md.includes(`\n- Source: ${want}\n`), `the short entry: ${md.match(/^- Source: .*$/gm)}`); assert.ok(memberLine(fs[1]).endsWith(` · ${want}`), memberLine(fs[1]));
    assert.ok(!md.includes(`${at(other).num}](${at(higher).link})`), "never one record's number on another's link");
    // On paper too: both numbers, the link on its own.
    const paper = row(2).match(/<div class="ksrc">[\s\S]*<\/div>/)[0]; assert.ok(paper.includes(`<a href="${at(higher).link}" target="_blank" rel="noopener noreferrer">${higher}</a>`)); assert.ok(paper.replace(/<a [\s\S]*?<\/a>/g, "").includes(other), paper);
  });

test("a link is given to a record only where it is shown to be that record's; otherwise it stands apart, and nothing is left out", () => {
  const entry = (uris, source) => shortEntryBody(finding(2, "LANTERN REEF", "Yelden Oy", "Manageable", uris, source)).match(/^- Source: (.*)$/m)?.[1];
  const euipo = { source_type: "register-euipo", resolved_link: "https://euipo.europa.eu/eSearch/#details/trademarks/018777001" };
  assert.equal(entry([GB, EU], euipo), "UK00003555002, [EUIPO · 018777001](https://euipo.europa.eu/eSearch/#details/trademarks/018777001)", "the office's own page, by the number in it");
  assert.equal(entry([EU, GB], VENDOR("/mark/us/90111222")), "018777001, UK00003555002, [Register](https://records.example.test/mark/us/90111222)", "another record's page");
  assert.equal(entry(["/mark/gb/018777001"], VENDOR(EU)), "018777001, [Register](https://records.example.test/mark/eu/018777001)", "the same digits at another office are another record");
  assert.equal(entry(["/mark/gb/3555002", "/mark/ie/3555002"], { source_type: "register-vendor", resolved_link: "https://records.example.test/view?id=3555002" }), "GB 3555002, IE 3555002, [Register](https://records.example.test/view?id=3555002)", "one number at two offices: which one it opens isn't shown");
  assert.equal(entry([EU, GB], { source_type: "common-law-web", resolved_link: "https://shop.example.test/018777001" }), "018777001, UK00003555002, https://shop.example.test/018777001", "a web page is never a record's link");
  assert.equal(entry([`https://records.example.test${EU}`, GB], VENDOR(EU)), "[Register · 018777001](https://records.example.test/mark/eu/018777001), UK00003555002", "an address written whole");
  assert.equal(entry([EU, GB], { source_type: "register-vendor", resolved_link: "" }), "018777001, UK00003555002"); assert.equal(entry([EU, EU], VENDOR(EU)), `[Register · 018777001](${at(EU).link})`, "one record cited twice is said once");
  assert.equal(entry([], { source_type: "common-law-web", resolved_link: "https://shop.example.test/reef" }), "https://shop.example.test/reef"); assert.equal(registrationOfSource({ owner: {}, source: null }), null);
  // On paper a page that is none of the records' stands apart by its site.
  const { row } = published([TOP, finding(2, "LANTERN REEF", "Yelden Oy", "Manageable", [EU, GB], { source_type: "common-law-web", resolved_link: "https://www.shop.example.test/018777001" })]);
  assert.match(row(2), /<div class="ksrc">\/mark\/eu\/018777001 · \/mark\/gb\/UK00003555002 · <a href="https:\/\/www\.shop\.example\.test\/018777001"[^>]*>shop\.example\.test<\/a><\/div>/);
});
