// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A WEB-ONLY RIGHT IS CARRIED ONLY ON A LINE THAT NAMES ITS OWN OWNER.
//
// A common-law candidate names no register record, so the carry join looks for its mark in the register
// findings' lines. The owner used to be recorded beside that match and never required. On a test run, a web-only
// right placed on the secondary list matched its mark on another owner's line. The join called it carried, so
// nothing owed it a hand-off, and the right never reached the report. A shared mark is not identity: a line
// ends a common-law entry, in any class, only when it also names the entry's owner as written. A line naming the
// mark alone ends nothing and is kept as `mark_only`. So is an entry with no owner to check, which stays open.
// Entries that name records are joined on their records, as before. Every mark and owner below is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCarrySurfaces, classifyPlacement, reconcilePlacementCarry, mintPlacementCarryDoubts } from "../placement-carry.mjs";

const FINDINGS = [
  "## Register findings",
  "### Sheet 1",
  "| Mark | Owner | Record |",
  "|---|---|---|",
  "| BRAMVELLE | Corvane Holdings | /mark/eu/c1 |",
  "### Incumbent-context (Sheet 2 candidates)",
  "| VELMARRO shop listing | Quintor Retail Oy | marketplace |",
  "| ZEPPRIN storefront | Ostwind Trading GmbH | marketplace |",
  "### Negative results",
  "| DRASKOLL | Halberd Foods | different goods, a food stall |",
  "### Disagreement resolutions",
  "| TOLVENIX — placed sheet-2 as borderline | Arnavel Studio | OVERRODE — promoted to headline |",
].join("\n");

const web = (mark, owner, tier = "sheet-2") => ({ mark, owner, jurisdiction: "", tier, records: [] });

test("a web-only right whose mark sits on another owner's line is not carried, and the line is kept as mark-only", () => {
  const surfaces = parseCarrySurfaces(FINDINGS);
  const c = classifyPlacement(web("VELMARRO", "Pellucid Wares Ltd"), surfaces);
  assert.equal(c.class, "uncarried", "a shared mark carried another owner's right");
  assert.equal(c.owner_confirmed, false);
  assert.deepEqual(c.mark_only, { class: "carried", section: "Incumbent-context (Sheet 2 candidates)", line: "| VELMARRO shop listing | Quintor Retail Oy | marketplace |" });
});

test("a web-only right is carried, dropped or resolved on a line naming its own owner, in each class", () => {
  const surfaces = parseCarrySurfaces(FINDINGS);
  for (const [entry, cls] of [[web("VELMARRO", "Quintor Retail Oy"), "carried"], [web("DRASKOLL", "Halberd Foods"), "reasoned-negative"],
    [web("TOLVENIX", "Arnavel Studio"), "adjudicated"]]) {
    const c = classifyPlacement(entry, surfaces);
    assert.equal(c.class, cls, `${entry.mark}: ${JSON.stringify(c)}`);
    assert.equal(c.owner_confirmed, true);
    assert.equal(c.mark_only, undefined);
  }
  for (const [entry, line] of [[web("DRASKOLL", "Ferrowin Mills"), "| DRASKOLL | Halberd Foods | different goods, a food stall |"],
    [web("TOLVENIX", "Lumbar Kites AB"), "| TOLVENIX — placed sheet-2 as borderline | Arnavel Studio | OVERRODE — promoted to headline |"]]) {
    const c = classifyPlacement(entry, surfaces);
    assert.equal(c.class, "uncarried", `${entry.mark}: another owner's drop or resolution ended this one`);
    assert.equal(c.mark_only.line, line);
  }
});

test("an entry with no owner to check stays open; a later line naming the owner still ends it", () => {
  const surfaces = parseCarrySurfaces(FINDINGS);
  const none = classifyPlacement(web("ZEPPRIN", ""), surfaces);
  assert.equal(none.class, "uncarried", "an entry with no owner was carried on its mark alone");
  assert.equal(none.owner_confirmed, null);
  assert.equal(none.mark_only.line, "| ZEPPRIN storefront | Ostwind Trading GmbH | marketplace |");
  const later = parseCarrySurfaces(`${FINDINGS}\n### Sheet 1 addendum\n| ZEPPRIN | Pellucid Wares Ltd | marketplace |`);
  const c = classifyPlacement(web("ZEPPRIN", "Pellucid Wares Ltd"), later);
  assert.equal(c.class, "carried", "the owner's own line, after another owner's, did not end the entry");
  assert.equal(c.ended_by, "| ZEPPRIN | Pellucid Wares Ltd | marketplace |");
});

test("an entry naming records is joined on its records, whatever the owner", () => {
  const c = classifyPlacement({ mark: "BRAMVELLE", owner: "Someone Else SA", jurisdiction: "EU", tier: "headline-candidate", records: ["/mark/eu/c1"] }, parseCarrySurfaces(FINDINGS));
  assert.equal(c.class, "carried");
  assert.equal(c.basis, "record-uri");
});

test("the record lists the right as uncarried with its mark-only line, and the hand-off is owed", () => {
  const artifact = reconcilePlacementCarry({ placements: [web("VELMARRO", "Pellucid Wares Ltd"), web("VELMARRO", "Quintor Retail Oy")], registerFindingsText: FINDINGS });
  assert.equal(artifact.totals.uncarried, 1);
  assert.equal(artifact.totals.carried, 1);
  assert.deepEqual(artifact.uncarried.map((r) => [r.owner, r.owner_confirmed, r.mark_only?.line]),
    [["Pellucid Wares Ltd", false, "| VELMARRO shop listing | Quintor Retail Oy | marketplace |"]]);
  const doubts = mintPlacementCarryDoubts(artifact);
  assert.equal(doubts.length, 1, "the uncarried right owes no hand-off");
  assert.equal(doubts[0].subject.owner, "Pellucid Wares Ltd");
});

// ── THE DOUBT THE JOIN MINTS FOLLOWS THE SAME STANDARD ───────────────────────────────────────────────
// An uncarried entry owes a hand-off: a doubt in the ledger. Settled on the same mark alone, by another owner's finding
// or line, it would ship as settled and undo the rule above. So it settles only on evidence naming its own right.
test("a web-only right's doubt is settled by its own finding or line, never by another owner's on the same mark", async () => {
  const { stitchDoubts, applyClosure } = await import("../doubt-ledger.mjs");
  const artifact = reconcilePlacementCarry({ placements: [web("VELMARRO", "Pellucid Wares Ltd")], registerFindingsText: FINDINGS });
  const [doubt] = mintPlacementCarryDoubts(artifact);
  const finding = (mark, owner) => ({ ordinal: 4, mark, owner: { name: owner, registrations: [] }, disposition: "conflict" });
  // The stitch reads a line for a mark in the answer and watchlist sections; another owner's line sits there.
  const WATCH = `${FINDINGS}\n### Watchlist\n| VELMARRO shop listing | Quintor Retail Oy | marketplace |`;
  const stitched = (findings, text = WATCH) => stitchDoubts([doubt], { findings: { findings }, registerFindingsText: text })[0];
  assert.equal(stitched([finding("VELMARRO", "Quintor Retail Oy")]).status, "open", "another owner's finding on the same mark settled it");
  assert.equal(stitched([]).status, "open", "another owner's watchlist line on the same mark settled it");
  const own = stitched([finding("Velmarro", "PELLUCID WARES LTD")]);
  assert.equal(own.status, "checked-and-settled", "its own finding did not settle it");
  assert.equal(own.ending.evidence.file, "findings.json");
  const line = stitched([], `${WATCH}\n| VELMARRO listing | Pellucid Wares Ltd | marketplace |`);
  assert.equal(line.status, "checked-and-settled", "a line naming its mark and owner did not settle it");
  // The closure stage may point at evidence; the code settles only a quote that names both.
  const closed = (quote) => applyClosure([{ ...doubt, status: "open" }], [{ verdict: "SETTLED", id: doubt.id, file: "notes.md", quote, reason: "r" }],
    { "notes.md": "| VELMARRO shop listing | Quintor Retail Oy | marketplace |\n| VELMARRO listing | Pellucid Wares Ltd | marketplace |" });
  assert.equal(closed("| VELMARRO shop listing | Quintor Retail Oy | marketplace |").doubts[0].status, "open", "a quote naming another owner closed it");
  assert.equal(closed("| VELMARRO listing | Pellucid Wares Ltd | marketplace |").doubts[0].status, "checked-and-settled");
  // A register entry's doubt is read as before: its records are its identity.
  const reg = mintPlacementCarryDoubts(reconcilePlacementCarry({ placements: [{ mark: "VELMARRO", owner: "Pellucid Wares Ltd", jurisdiction: "EU",
    tier: "sheet-2", records: ["/mark/eu/v9"] }], registerFindingsText: FINDINGS }));
  assert.equal(stitchDoubts(reg, { findings: { findings: [finding("VELMARRO", "Quintor Retail Oy")] }, registerFindingsText: FINDINGS })[0].status,
    "checked-and-settled", "control: a register entry's doubt is no longer stitched as before");
  assert.equal(stitchDoubts(reg, { findings: { findings: [] }, registerFindingsText: WATCH })[0].status, "checked-and-settled",
    "control: a register entry's doubt is no longer settled by a watchlist line as before");
});

// ── ONE HOLDER'S MARK IN TWO MARKETS, AND ONE MARK HELD BY TWO OWNERS ─────────────────────────────────
// Placed in two jurisdictions, one holder's mark is two positions, and a line naming the mark and holder alone cannot
// say which it ends: it ends one only when it names that jurisdiction too. A resolution row naming a mark two owners'
// entries share settles an entry only when it names that entry's owner. The ambiguous one stays open.
test("a line naming a holder's mark ends one of its two markets' positions only when it names that market", () => {
  const two = ["EU", "CH"].map((jurisdiction) => ({ ...web("VELMARRO", "Quintor Retail Oy"), jurisdiction }));
  const plain = reconcilePlacementCarry({ placements: two, registerFindingsText: FINDINGS });
  assert.deepEqual(plain.rows.map((r) => [r.jurisdiction, r.class, r.ambiguous]), [["EU", "uncarried", true], ["CH", "uncarried", true]],
    "a line naming neither market ended a position");
  const named = reconcilePlacementCarry({ placements: two, registerFindingsText: `${FINDINGS}\n### Sheet 1 addendum\n| VELMARRO, EU | Quintor Retail Oy | marketplace |` });
  assert.deepEqual(named.rows.map((r) => [r.jurisdiction, r.class]), [["EU", "carried"], ["CH", "uncarried"]]);
  const [doubt] = mintPlacementCarryDoubts(named);
  assert.deepEqual([doubt.subject.jurisdiction, doubt.subject.ambiguous], ["CH", true], "the open position's doubt does not say which market it is");
  // A single market's entry is read as before.
  assert.equal(reconcilePlacementCarry({ placements: [two[0]], registerFindingsText: FINDINGS }).rows[0].class, "carried");
});

test("an ambiguous position's doubt settles only on evidence naming its market, never on a finding", async () => {
  const { stitchDoubts } = await import("../doubt-ledger.mjs");
  const two = ["EU", "CH"].map((jurisdiction) => ({ ...web("VELMARRO", "Quintor Retail Oy"), jurisdiction }));
  const doubts = mintPlacementCarryDoubts(reconcilePlacementCarry({ placements: two, registerFindingsText: "" }));
  const finding = { ordinal: 4, mark: "VELMARRO", owner: { name: "Quintor Retail Oy", registrations: [] }, disposition: "conflict" };
  const watch = `### Watchlist\n| VELMARRO, CH | Quintor Retail Oy | marketplace |`;
  const out = stitchDoubts(doubts, { findings: { findings: [finding] }, registerFindingsText: watch });
  assert.deepEqual(out.map((d) => [d.subject.jurisdiction, d.status]), [["EU", "open"], ["CH", "checked-and-settled"]],
    "a finding settled a position it cannot tell from its sibling, or a line named for one market settled the other");
});

test("a resolution naming a mark two owners share settles only the owner it names", () => {
  const entries = [{ ...web("TOLVENIX", "Arnavel Studio"), borderline: true }, { ...web("TOLVENIX", "Brisk Kites AB"), borderline: true }];
  const out = reconcilePlacementCarry({ placements: entries, registerFindingsText: FINDINGS });
  assert.deepEqual(out.rows.map((r) => [r.owner, r.adjudicated]), [["Arnavel Studio", true], ["Brisk Kites AB", false]]);
  const alone = reconcilePlacementCarry({ placements: [{ ...web("TOLVENIX", "Brisk Kites AB"), borderline: true }],
    registerFindingsText: FINDINGS.replace("| Arnavel Studio |", "| (no owner named) |") });
  assert.equal(alone.rows[0].adjudicated, true, "control: a mark one owner holds is still resolved by a row naming the mark");
});
