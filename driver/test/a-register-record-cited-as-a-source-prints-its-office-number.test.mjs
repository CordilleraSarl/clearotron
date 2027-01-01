// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A REGISTER RECORD CITED AS A SOURCE PRINTS ITS OFFICE NUMBER. A card's source lines link each web address and print the
// rest as text. A source that named a register record by its handle, such as a use check resting on a register record,
// printed the handle itself: an identifier of the vendor's record that a reader can look up nowhere. It now prints as the
// record entries print a record, by the office's number, linked where the office has a page. A web address keeps its
// link, plain text stays text, and a handle inside a web address is part of that address. Every name, number and address
// here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";

const REPORT = (() => {
  const dir = mkdtempSync(join(tmpdir(), "clearotron-src-"));
  try {
    writeFileSync(join(dir, "r.report.md"), ["---", "type: clearance-clearance", "matter: src-test", "title: TARLOWEN",
      "overall_label: MEDIUM", "overall_badge: l3", "classes: 9", "jurisdiction: United States", "run: 2026-12-31", "---", ""].join("\n"));
    return parseReport(join(dir, "r.report.md"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();
const US = "/mark/us/88001234";
const LINKS = new Map([[US, { office: "us", label: "US 6400123", href: "https://register.example/us?caseNumber=88001234", reason: null }]]);
const finding = (source) => ({
  ordinal: 1, mark: "VESKARI", composite: 4, disposition: "adversarial", net: "Halvenmoor would probably object to TARLOWEN.",
  owner: { name: "Halvenmoor Optics Ltd", registrations: [] }, use_check: { source },
});
const render = (source, opts = {}) => renderHtml(REPORT, [finding(source)], [], { runId: "src-test", recordsByUri: new Map(), ...opts });
const useLine = (html) => html.match(/<li><b>Use checked\.<\/b>[\s\S]*?<\/li>/)?.[0] ?? "";

test("a use check resting on a register record prints the record's office number, linked to the office's page", () => {
  const line = useLine(render(US, { recordLinks: LINKS }));
  assert.ok(line, "the use line is missing");
  assert.doesNotMatch(line, /\/mark\//, "the record's handle still prints");
  assert.match(line, /<a href="https:\/\/register\.example\/us\?caseNumber=88001234" target="_blank" rel="noopener noreferrer">US 6400123<\/a>/,
    "the office number does not print, or does not open the office's page");
});

test("a handle beside a web address prints its number beside the address's link, and the remaining words stay", () => {
  const line = useLine(render(`https://shop.example/veskari-scope, ${US} — listing and register record`, { recordLinks: LINKS }));
  assert.match(line, /<a href="https:\/\/shop\.example\/veskari-scope"[^>]*>shop\.example\/veskari-scope<\/a> · <a href="https:\/\/register\.example[^"]*"[^>]*>US 6400123<\/a>/,
    "the address and the record do not both print, in order");
  assert.match(line, /— listing and register record/, "the source's own words are lost");
  assert.doesNotMatch(line, /\/mark\/us\//, "the record's handle still prints");
});

test("a source with no record handle prints as before: a web address links, plain text stays text", () => {
  assert.match(useLine(render("https://shop.example/veskari-scope")), /<a href="https:\/\/shop\.example\/veskari-scope"[^>]*>shop\.example\/veskari-scope<\/a><\/li>|<a href="https:\/\/shop\.example\/veskari-scope"[^>]*>shop\.example\/veskari-scope<\/a> <i/);
  assert.match(useLine(render("Marketplace listing reviewed by hand")), /<li><b>Use checked\.<\/b> Marketplace listing reviewed by hand/);
  const inside = useLine(render("https://vendor.example/mark/us/88001234", { recordLinks: LINKS }));
  assert.match(inside, /<a href="https:\/\/vendor\.example\/mark\/us\/88001234"[^>]*>vendor\.example\/mark\/us\/88001234<\/a>/, "a handle inside a web address was taken out of it");
  assert.doesNotMatch(inside, /US 6400123/, "a handle inside a web address was printed as a record as well");
});
