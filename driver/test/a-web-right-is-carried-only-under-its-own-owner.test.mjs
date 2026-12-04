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
