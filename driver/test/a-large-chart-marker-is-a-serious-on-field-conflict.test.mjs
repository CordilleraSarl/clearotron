// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A LARGE CHART MARKER IS A SERIOUS ON-FIELD CONFLICT. Every on-field finding was drawn large, so a page whose writer
// marked many low-rated findings on-field drew a field of large markers that read as many serious conflicts. The large
// marker is now for an on-field finding whose band is medium risk or higher on the run's own ladder, read from each
// band's tone and never from its English label, so a ladder's top rung above High keeps it. An on-field finding rated
// lower keeps the on-field colour, the legend's word for it, and takes the small marker. Where no ladder rates the
// finding, the marker is what it always was. Every finding is still drawn, linked and named; the cards do not change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseReport } from "../publish/parse.mjs";
import { renderHtml } from "../publish/render.mjs";
import { parseFrameworkManifest } from "../framework.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEMO = JSON.parse(readFileSync(join(HERE, "..", "..", "demo", "global-preliminary-search", "run", "_driver", "framework.json"), "utf8"));
const LADDER = parseFrameworkManifest(DEMO);   // Very High > High > Moderate > Manageable
// The same tones under labels no other ladder uses: the rule may not lean on a band's English name.
const RENAMED = parseFrameworkManifest({ ...DEMO, bands: [{ label: "Critical", tone: "severe" }, { label: "Elevated", tone: "high" },
  { label: "Notable", tone: "medium" }, { label: "Minor", tone: "low" }, { label: "Slight", tone: "minimal" }] });

const REPORT = (() => {
  const dir = mkdtempSync(join(tmpdir(), "large-marker-"));
  try {
    writeFileSync(join(dir, "r.report.md"), ["---", "type: clearance-clearance", "matter: large-marker", "title: QUENDLEWISP",
      "overall_label: MEDIUM", "overall_badge: l3", "classes: 3", "jurisdiction: Worldwide", "run: 2026-12-16", "---", ""].join("\n"));
    return parseReport(join(dir, "r.report.md"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();

const meters = { mark_similarity: { token: "high", basis: "verified-from-record" }, goods_proximity: { token: "high", basis: "verified-from-record" },
  use: { token: "low", basis: "inferred-from-signal" }, enforcer: { token: "low", basis: "inferred-from-signal" } };
const finding = (ordinal, band, disposition, extra = {}) => ({
  ordinal, mark: "QUENDLEWISP", band, disposition, net: "An invented sentence.", meters, quadrant: { x: 0.1 + ordinal * 0.08, y: 0.9 - ordinal * 0.07 },
  owner: { name: `Invented Holder ${ordinal}`, registrations: [{ uri: `/mark/us/${90000 + ordinal}`, classes: ["3"], ...(extra.status ? { status: extra.status } : {}) }] },
  source: { source_type: "register-vendor", resolved_link: `https://example.invalid/record/${ordinal}` },
});

/** Each dot on the chart by its number: its radius, its fill and whether it is drawn as a pending right. */
function dots(html) {
  const svg = html.match(/<svg viewBox="0 0 560 430"[\s\S]*?<\/svg>/)?.[0] ?? "";
  const out = new Map();
  for (const m of svg.matchAll(/<a href="#c(\d+)" aria-label="[^"]+"[^>]*data-tip-fill="([^"]+)"[^>]*>[\s\S]*?<\/a>/g)) {
    const inner = m[0].match(/<circle cx="[\d.]+" cy="[\d.]+" r="(\d+)" fill="([^"]+)"/);
    out.set(Number(m[1]), { r: Number(inner[1]), colour: m[2], pending: inner[2] !== m[2] });
  }
  return out;
}

const LARGE = 13, SMALL = 9;

test("on the demo ladder, an on-field Very High, High or Moderate finding is large, and an on-field Manageable one is small in the on-field colour", () => {
  const F = [finding(1, "Very High", "adversarial"), finding(2, "High", "adversarial"), finding(3, "Moderate", "adversarial"),
    finding(4, "Manageable", "adversarial"), finding(5, "High", "distinguished")];
  const d = dots(renderHtml(REPORT, F, [], { runId: "large-marker", framework: LADDER }));
  assert.equal(d.size, 5, "a finding was not drawn");
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => d.get(n).r), [LARGE, LARGE, LARGE, SMALL, SMALL]);
  assert.equal(d.get(4).colour, d.get(1).colour, "a low-rated on-field finding lost the on-field colour the legend names");
  assert.notEqual(d.get(5).colour, d.get(1).colour, "an off-field finding took the on-field colour");
});

test("the line is each band's own tone, so a ladder that names its rungs differently draws the same markers", () => {
  const F = [finding(1, "Critical", "adversarial"), finding(2, "Elevated", "adversarial"), finding(3, "Notable", "adversarial"),
    finding(4, "Minor", "adversarial"), finding(5, "Slight", "adversarial")];
  const d = dots(renderHtml(REPORT, F, [], { runId: "large-marker", framework: RENAMED }));
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => d.get(n).r), [LARGE, LARGE, LARGE, SMALL, SMALL]);
});

test("where no ladder rates the finding, an on-field marker stays as it was", () => {
  // A band this ladder does not name.
  const unnamed = dots(renderHtml(REPORT, [finding(1, "Grave", "adversarial"), finding(2, "Manageable", "adversarial")], [],
    { runId: "large-marker", framework: LADDER }));
  assert.equal(unnamed.get(1).r, LARGE, "a band outside the ladder lost its large marker");
  // A run with no framework, rated by composite: on-field is composite 3 or more, and every on-field marker stays large.
  const legacy = (n, composite) => ({ ...finding(n, undefined, undefined), band: undefined, disposition: undefined, composite });
  const d = dots(renderHtml(REPORT, [legacy(1, 4), legacy(2, 3), legacy(3, 2)], [], { runId: "large-marker" }));
  assert.deepEqual([1, 2, 3].map((n) => d.get(n).r), [LARGE, LARGE, SMALL]);
});

test("a pending right keeps its ring at either size, and every marker still links to its card with its name", () => {
  const F = [finding(1, "High", "adversarial", { status: "Pending application" }), finding(2, "Manageable", "adversarial", { status: "Pending application" })];
  const html = renderHtml(REPORT, F, [], { runId: "large-marker", framework: LADDER });
  const d = dots(html);
  assert.deepEqual([d.get(1).r, d.get(1).pending], [LARGE, true]);
  assert.deepEqual([d.get(2).r, d.get(2).pending], [SMALL, true]);
  for (const n of [1, 2]) {
    assert.match(html, new RegExp(`<a href="#c${n}" aria-label="${n} \\u00b7 QUENDLEWISP`), `dot ${n} lost its link or its name`);
    assert.equal((html.match(new RegExp(` id="c${n}"`, "g")) ?? []).length, 1, `card ${n} is not drawn once`);
  }
});
