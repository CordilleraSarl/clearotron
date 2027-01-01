// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FOUR-ANSWER BASIS THAT IS ONLY THE EVIDENCE STAMP PRINTS NO LINE. Each of the four answers may name, in words, what it
// rests on, and the page prints that under the answer. A writer that put the evidence stamp itself in that place
// ("verified-from-record", "inferred-from-signal") printed an internal token to the reader. The stamp's own word
// ("verified") would claim what no check on this field backs, so the line is left off. The answer's read and its token
// still print, and a basis in words prints as before. Every name here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";

const REPORT = (() => {
  const dir = mkdtempSync(join(tmpdir(), "clearotron-basis-"));
  try {
    writeFileSync(join(dir, "r.report.md"), ["---", "type: clearance-clearance", "matter: basis-test", "title: TARLOWEN",
      "overall_label: MEDIUM", "overall_badge: l3", "classes: 9", "jurisdiction: European Union", "run: 2026-12-31", "---", ""].join("\n"));
    return parseReport(join(dir, "r.report.md"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();
const FINDINGS = [{ ordinal: 1, mark: "VESKARI", composite: 4, disposition: "adversarial", net: "Halvenmoor would probably object to TARLOWEN.",
  owner: { name: "Halvenmoor Optics Ltd", registrations: [] } }];
const render = (fourAnswers) => renderHtml(REPORT, FINDINGS, [], { runId: "basis-test", fourAnswers });
const row = (html, read) => html.match(new RegExp(`<div class="fa-row">(?:(?!<div class="fa-row">)[\\s\\S])*?${read}[\\s\\S]*?</span></div>`))?.[0] ?? "";

test("a basis that is the evidence stamp prints no line, and the answer's read and token still print", () => {
  const html = render({
    third_party_rights: { read: "A senior registration covers the same optical goods.", token: "strong", basis: "verified-from-record", ordinals: [1] },
    objection_likelihood: { read: "An objection is possible.", token: "possible", basis: "Inferred-From-Signal." },
  });
  assert.doesNotMatch(html, /verified-from-record|inferred-from-signal/i, "an evidence stamp reached the page");
  const first = row(html, "A senior registration covers the same optical goods\\.");
  assert.ok(first, "the answer's row is missing");
  assert.match(first, /fa-token tone-[a-z]+">Strong<\/span>/, "the answer's token is missing");
  assert.doesNotMatch(first, /class="fa-based"/, "a rests-on line printed with nothing to say");
  assert.doesNotMatch(row(html, "An objection is possible\\."), /class="fa-based"/, "a stamp in another case or with a full stop printed");
});

test("a basis in words prints as before", () => {
  const html = render({ third_party_rights: { read: "A senior registration covers the same optical goods.", token: "strong", basis: "the registration's goods, as the record holds them", ordinals: [1] } });
  assert.match(row(html, "A senior registration covers the same optical goods\\."), /<div class="fa-based"><span class="fa-bk">[^<]+<\/span> the registration’?'?s goods, as the record holds them<\/div>/,
    "a basis in words no longer prints");
});
