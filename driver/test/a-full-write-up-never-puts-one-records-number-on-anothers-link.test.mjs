// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the real parse, fold, plan, card acceptance and assembly on invented findings; no model and no network
//
// A FULL WRITE-UP NEVER PUTS ONE RECORD'S NUMBER ON ANOTHER'S LINK. A right folded from two records keeps both and the link of
// the one rated higher. The card's Source line named the first record beside that link, whichever it opened. The writer can
// now choose a full write-up for a right that isn't a conflict, so the fault reached reports where that right was a short entry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { assembleReportMd } from "../pipeline.mjs";
import { planWriteUps, writeShortEntries } from "../coverage-rows-run.mjs";
import { consolidateFindings, FINDINGS_SCHEMA_VERSION, parseFindingsJson } from "../findings-model.mjs";
import { depthFor } from "../search-policy.mjs";
import { paths } from "../stages.mjs";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";
import { acceptReportCard, renderSourceBullet } from "../report-card-record.mjs";
import { finding, MANIFEST } from "./helpers/short-entry-report.mjs";

const GB = "/mark/gb/UK00003555002", GB2 = "/mark/gb/UK00003555777", US = "/mark/us/90111222", LINK = (uri) => `https://records.example.test${uri}`, NUM = (uri) => uri.split("/").at(-1);
const meter = (token) => ({ token, basis: "inferred-from-signal" });
const right = (o, uri, band, disposition, link = LINK(uri)) => finding(o, "LANTERN REEF", "Yelden Oy", band, [uri], { source_type: "register-vendor", resolved_link: link }, { disposition, write_up: "full", quadrant: { x: 0.5, y: 0.5 },
  meters: { mark_similarity: meter("medium"), goods_proximity: meter("medium"), use: meter("not-confirmed"), enforcer: meter("low") }, ...(disposition === "distinguished" ? { manageable: { category: "commercial-partner", reason: "They supply the client." } } : {}) });
const parsed = (findings) => parseFindingsJson(JSON.stringify({ schema_version: FINDINGS_SCHEMA_VERSION, rated_under_framework: MANIFEST.framework_key, findings, coverage: [] })).findings;

/** The Source line a full write-up reaches the Markdown with, by the run's own steps; the page must print the same words on the same link. */
function sourceLine(findings, product) {
  const dir = mkdtempSync(join(tmpdir(), "full-")), P = { ...paths(dir), runDir: dir };
  try {
    mkdirSync(P.reportCardsDir, { recursive: true }); mkdirSync(dirname(P.reportOverview), { recursive: true }); writeFileSync(P.reportOverview, "---\ntitle: T\n---\n\n# Scope\n\nNone.\n");
    const fs = parsed(consolidateFindings(parsed(findings), MANIFEST).findings); assert.equal(fs.length, 1, "premise: one right");
    const plan = planWriteUps(fs, depthFor({ product })); assert.deepEqual(plan.cardOrdinals, [1], `premise: ${product} writes it up in full`);
    const card = acceptReportCard({ ordinal: "1", full_detail: [{ lead: "Filing", text: "Two records." }, { lead: "Risk assessment", text: "The owner would probably lose." }] }, { boundOrdinal: "1", finding: fs[0] }); assert.equal(card.ok, true, card.reason);
    writeFileSync(P.reportCard("1"), card.content); writeShortEntries(P, plan.entrySingles); assembleReportMd(P, fs, plan.assembledOrdinals, { grouped: plan.groupedMembers, byRight: plan.byRight });
    const lines = readFileSync(P.report, "utf8").match(/^- Source: .*$/gm) ?? []; assert.equal(lines.length, 1);
    const [, words, link] = lines[0].match(/\[([^\]]*)\]\((.*)\)$/), page = renderHtml(parseReport(P.report), structuredClone(fs), [], { runId: "full", framework: MANIFEST, gradedWriteUps: product !== "full-country-search" });
    assert.ok(page.includes(`<a href="${link}" target="_blank" rel="noopener noreferrer">${words}</a>`), "the page's card says it otherwise"); return lines[0];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

for (const product of ["global-preliminary-search", "multi-country-focus-search", "full-country-search"]) for (const disposition of ["distinguished", "adversarial"])
  test(`${product}, ${disposition}: the link carries its own record's number, in either order and whichever is rated higher`, () => {
    const second = product === "full-country-search" ? GB2 : US;
    for (const [a, b] of [[GB, second], [second, GB]]) for (const higher of [a, b]) {
      const band = (uri) => (uri === higher ? "Moderate" : "Manageable");
      assert.equal(sourceLine([right(1, a, band(a), disposition), right(2, b, band(b), disposition)], product), `- Source: [Register · ${NUM(higher)}](${LINK(higher)})`, `${a} then ${b}, ${higher} higher`);
    }
    // One record on its own link reads as it always has, and a link that isn't shown to be any record's asserts no number.
    assert.equal(sourceLine([right(1, GB, "Moderate", disposition)], product), `- Source: [Register · ${NUM(GB)}](${LINK(GB)})`);
    assert.equal(sourceLine([right(1, GB, "Moderate", disposition, "https://records.example.test/view?id=77"), right(2, second, "Manageable", disposition)], product), "- Source: [Register](https://records.example.test/view?id=77)");
  });

test("a missing or dead link still composes no Source line, and a record written as a whole address is numbered", () => {
  const line = (link, uris = [GB]) => renderSourceBullet({ owner: { registrations: uris.map((uri) => ({ uri })) }, source: { source_type: "register-vendor", resolved_link: link } });
  for (const link of ["", "#", "/mark/gb/1", null]) assert.equal(line(link), "", String(link));
  assert.equal(line(LINK(GB), [LINK(GB)]), `- Source: [Register · ${NUM(GB)}](${LINK(GB)})`); assert.equal(line(LINK(GB), []), `- Source: [Register](${LINK(GB)})`);
});
