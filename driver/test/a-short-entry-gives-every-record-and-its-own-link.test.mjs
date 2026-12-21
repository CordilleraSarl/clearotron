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
  // One of our numbers in another record's return path or tracking value makes the page none of ours, in both short forms and on paper.
  for (const link of [`https://records.example.test/view?id=77&back=${GB}`, "https://records.example.test/view?id=77&ref=UK00003555002"]) {
    const got = published([TOP, finding(2, "LANTERN REEF", "Yelden Oy", "Manageable", [EU, GB], { source_type: "register-vendor", resolved_link: link })]), want = `018777001, UK00003555002, [Register](${link})`;
    assert.ok(got.md.includes(`\n- Source: ${want}\n`), link); assert.ok(memberLine(got.fs[1]).endsWith(` · ${want}`));
    assert.match(got.row(2), /<div class="ksrc">\/mark\/eu\/018777001 \u00b7 \/mark\/gb\/UK00003555002 \u00b7 <a [^>]*>records\.example\.test<\/a><\/div>/);
  }
  // On paper a page that is none of the records' stands apart by its site.
  const { row } = published([TOP, finding(2, "LANTERN REEF", "Yelden Oy", "Manageable", [EU, GB], { source_type: "common-law-web", resolved_link: "https://www.shop.example.test/018777001" })]);
  assert.match(row(2), /<div class="ksrc">\/mark\/eu\/018777001 · \/mark\/gb\/UK00003555002 · <a href="https:\/\/www\.shop\.example\.test\/018777001"[^>]*>shop\.example\.test<\/a><\/div>/);
});

test("a link's record is read from where the link names it, never from a return path or a tracking value", () => {
  const opens = (link, uris = [GB, "/mark/us/90111222"], source_type = "register-vendor") => registrationOfSource({ owner: { registrations: uris.map((uri) => ({ uri })) }, source: { source_type, resolved_link: link } })?.uri ?? null;
  const US = "/mark/us/90111222", EM = "/mark/em/018777001", base = "https://records.example.test";
  // Another record's page, with one of ours somewhere else in the address.
  for (const link of [`/view?id=77&back=${US}`, "/view?id=77&ref=90111222", `/view#back=${US}`, "/view/77?from=90111222", `/mark/us/77?back=${US}`, `/mark/us/77#${US}`, "/90111222/77", `/view?next=${encodeURIComponent(US)}`, "/mark/gb/90111222"]) assert.equal(opens(base + link), null, link);
  // Its own page, whatever ordinary query follows.
  for (const link of [US, `${US}/`, `${US}?lang=en`, `${US}?utm=${GB.split("/").at(-1)}`, `${US}#goods`, `/app${US}?back=${GB}`, "/m/90111222"]) assert.equal(opens(base + link), US, link);
  // The two offices whose own pages a register may cite: the number where that office's address holds it, and that office's record alone.
  const euipo = "https://euipo.europa.eu/eSearch/#details/trademarks/018777001";
  assert.equal(opens(euipo, [GB, EU], "register-euipo"), EU); assert.equal(opens(euipo, [GB, EM], "register-euipo"), EM); assert.equal(opens(euipo, ["/mark/gb/018777001"], "register-euipo"), null, "the same digits at another office");
  assert.equal(opens("https://euipo.europa.eu/eSearch/?ref=018777001#details/trademarks/017000000", [EU], "register-euipo"), null);
  for (const tsdr of ["https://tsdr.uspto.gov/statusview/sn90111222", "https://tsdr.uspto.gov/#caseNumber=90111222&caseType=SERIAL_NO&searchType=statusSearch", "https://tsdr.uspto.gov/#caseType=SERIAL_NO&caseNumber=90111222"]) assert.equal(opens(tsdr), US, tsdr);
  assert.equal(opens("https://tsdr.uspto.gov/#caseNumber=77&ref=90111222"), null); assert.equal(opens("https://tsdr.uspto.gov/statusview/sn90111222", ["/mark/gb/90111222"]), null);
  // Nothing to open, or nothing to choose between.
  for (const link of ["", "#", US, "not a link", "javascript:void(0)", `${base}/%E0%A4%A`]) assert.equal(opens(link), null, link); assert.equal(opens(`${base}/m/555`, ["/mark/gb/555", "/mark/ie/555"]), null); assert.equal(opens(base + US, [US], "common-law-web"), null);
});
