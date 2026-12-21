// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// The run's own steps on invented findings: the fold, the plan, the short entries, the assembly, then the page and its Markdown.
import { after } from "node:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { assembleReportMd } from "../../pipeline.mjs";
import { planWriteUps, writeShortEntries } from "../../coverage-rows-run.mjs";
import { consolidateFindings } from "../../findings-model.mjs";
import { depthFor } from "../../search-policy.mjs";
import { parseFrameworkManifest } from "../../framework.mjs";
import { paths } from "../../stages.mjs";
import { parseReport } from "../../publish/parse.mjs";
import { renderHtml } from "../../publish/render.mjs";

const DEMO = new URL("../../../demo/global-preliminary-search/run/_driver/framework.json", import.meta.url);
export const MANIFEST = parseFrameworkManifest(JSON.parse(readFileSync(DEMO, "utf8")));
const dirs = []; after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
export const VENDOR = (uri) => ({ source_type: "register-vendor", resolved_link: `https://records.example.test${uri}` });
export const finding = (ordinal, mark, owner, band, uris, source, over = {}) => ({ ordinal, mark, band, disposition: "adversarial", write_up: "grouped", net: `Conclusion ${ordinal}`,
  legal_position: "Legal read.", practical_position: "Practical read.", owner: { name: owner, registrations: uris.map((uri) => ({ uri, jurisdiction: uri.split("/")[2].toUpperCase(), classes: ["9"] })) }, source, ...over });
export const TOP = finding(1, "LANTERN COVE", "Vantry Games", "High", ["/mark/eu/018000001"], VENDOR("/mark/eu/018000001"), { write_up: "full" });

/** `row(n)` is a finding's line in the page's list of rights-holders, with what stands under it on paper. */
export function published(findings, { recordLinks = null, recordsByUri = new Map() } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "names-")); dirs.push(dir); const P = { ...paths(dir), runDir: dir };
  mkdirSync(P.reportCardsDir, { recursive: true }); mkdirSync(dirname(P.reportOverview), { recursive: true }); writeFileSync(P.reportOverview, "---\ntitle: T\n---\n\n# Scope\n\nNone.\n");
  const { findings: fs } = consolidateFindings(findings, MANIFEST), plan = planWriteUps(fs, depthFor({ product: "global-preliminary-search" }));
  writeShortEntries(P, plan.entrySingles); assembleReportMd(P, fs, plan.assembledOrdinals, { grouped: plan.groupedMembers, byRight: plan.byRight });
  const html = renderHtml(parseReport(P.report), structuredClone(fs), [], { runId: "names", framework: MANIFEST, gradedWriteUps: true, recordsByUri, ...(recordLinks ? { recordLinks } : {}) });
  const row = (o) => html.match(new RegExp(`<a class="keyrow"[^>]*><span class="kn"[^>]*>${o}</span>[\\s\\S]*?</a>(?:<div class="ksrc">[\\s\\S]*?</div>)?`))?.[0] ?? "";
  return { fs, html, row, md: readFileSync(P.report, "utf8") };
}
