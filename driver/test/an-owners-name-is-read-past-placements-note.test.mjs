// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN OWNER'S NAME IS READ PAST PLACEMENT'S NOTE, AND IDENTITY STAYS EXACT.
//
// Placement writes how sure it is beside an owner: "Corvane Holdings (activity unverified)", "Unconfirmed — Corvane
// Holdings". The report names "Corvane Holdings". Compared with the whole field, the owner never matched, and a right the
// report carried was counted lost. The name is now read out where the field holds one owner and a note, and must still
// match in full; a field naming several owners, a disputed one, or a note with no single name in it is compared whole,
// as before. Pure, $0. Every name is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerNameInNote, ownerNames } from "../placement-owner.mjs";
import { parseCarrySurfaces, classifyPlacement, reconcilePlacementCarry } from "../placement-carry.mjs";
import { webPositions, deliversWebPosition } from "../web-positions.mjs";
import { stitchDoubts } from "../doubt-ledger.mjs";
import { mintPlacementCarryDoubts } from "../placement-carry.mjs";

const web = (mark, owner, jurisdiction = "") => ({ mark, owner, jurisdiction, tier: "sheet-2", records: [] });
const FINDINGS = [
  "## Register findings",
  "### Incumbent-context (Sheet 2 candidates)",
  "| VELMARRO shop listing | Corvane Holdings | marketplace |",
  "| ZEPPRIN storefront | Ostwind Trading GmbH | marketplace |",
].join("\n");

test("the name is read out of a note of doubt, before or after it", () => {
  for (const raw of ["Corvane Holdings (activity unverified)", "Corvane Holdings (legal owner unverified)", "Corvane Holdings (ownership to verify)", "Unconfirmed — Corvane Holdings",
    "Unverified: Corvane Holdings", "Unverified (Corvane Holdings)", "Unconfirmed — Corvane Holdings (likely)",
    "Corvane Holdings (current legal proprietor unverified)", "Corvane Holdings (TBC)"])
    assert.equal(ownerNameInNote(raw), "Corvane Holdings", raw);
  assert.deepEqual(ownerNames("Corvane Holdings (activity unverified)"), ["Corvane Holdings (activity unverified)", "Corvane Holdings"]);
  assert.deepEqual(ownerNames("Corvane Holdings"), ["Corvane Holdings"]);
});

test("nothing is read out where the field names no single owner", () => {
  for (const raw of ["Corvane Holdings / Ostwind Trading GmbH (ownership to verify)", "Corvane (half-A) vs Ostwind (half-B); not confirmed",
    "attribution disputed — Corvane vs Ostwind", "not extracted — creator account unidentified (game ID 123)",
    "not extracted — author unidentified on Quarry, Lantern", "unconfirmed owner-of-record", "Unverified legal owner",
    "Corvane Holdings (game ID 12345)", "Unconfirmed — Corvane / Ostwind",
    // A note naming another party is no note of doubt: the field names no single owner.
    "Corvane Holdings (probably Ostwind Trading GmbH)", "Corvane Holdings (unverified; may be Ostwind)",
    "Corvane Holdings (likely a reseller for Ostwind Trading GmbH)", "Unconfirmed — Corvane Holdings (probably Ostwind)"])
    assert.equal(ownerNameInNote(raw), null, raw);
});

test("a line naming the owner carries the right whose owner placement noted as unverified, and no other", () => {
  const surfaces = parseCarrySurfaces(FINDINGS);
  for (const owner of ["Corvane Holdings (activity unverified)", "Unconfirmed — Corvane Holdings"]) {
    const c = classifyPlacement(web("VELMARRO", owner), surfaces);
    assert.equal(c.class, "carried", `${owner}: ${JSON.stringify(c)}`);
    assert.equal(c.owner_confirmed, true);
  }
  // Exact identity still: one owner among several, or another owner's line, carries nothing.
  for (const owner of ["Corvane Holdings / Pellucid Wares Ltd (ownership to verify)", "Pellucid Wares Ltd (activity unverified)"]) {
    const c = classifyPlacement(web("VELMARRO", owner), surfaces);
    assert.equal(c.class, "uncarried", `${owner}: ${JSON.stringify(c)}`);
  }
  // A note on one entry and none on another is one owner: they are told apart by jurisdiction, not by the note.
  const a = reconcilePlacementCarry({ placements: [web("ZEPPRIN", "Ostwind Trading GmbH (unverified)", "DE"), web("ZEPPRIN", "Ostwind Trading GmbH", "AT")],
    registerFindingsText: FINDINGS });
  assert.equal(a.totals.uncarried, 2, "two markets of one owner were each ended by a line naming neither market");
});

test("a finding with the owner's name delivers the web-only position placement noted as unverified, and settles its doubt", () => {
  const [p] = webPositions([web("VELMARRO", "Corvane Holdings (activity unverified)", "EU")]);
  const finding = { ordinal: 4, mark: "VELMARRO", owner: { name: "Corvane Holdings", registrations: [] }, disposition: "conflict" };
  assert.equal(deliversWebPosition(finding, p), true);
  assert.equal(deliversWebPosition({ ...finding, owner: { name: "Pellucid Wares Ltd", registrations: [] } }, p), false);
  const doubts = mintPlacementCarryDoubts(reconcilePlacementCarry({ placements: [web("VELMARRO", "Corvane Holdings (activity unverified)", "EU")], registerFindingsText: "## Register findings" }));
  assert.equal(doubts.length, 1);
  const settled = stitchDoubts(doubts, { findings: [finding] });
  assert.notEqual(settled[0].status, "open", JSON.stringify(settled[0]));
  const other = stitchDoubts(doubts, { findings: [{ ...finding, owner: { name: "Pellucid Wares Ltd", registrations: [] } }] });
  assert.equal(other[0].status, "open", "another owner's finding settled the doubt");
});
