// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// web-positions.mjs — THE WEB-ONLY POSITIONS PLACEMENT KEPT, BY AN ID A REVIEW CAN NAME.
//
// A common-law candidate carries `records: []` by contract, so it has no record id: a review flag's `positions` could not
// name it, and a correction's save, which recognises an added finding by the records it cites, could not take one for it.
// On a test run the review found such a right missing from the report and asked for it, and the save refused the finding
// four times. So each web-only placement entry gets an id the driver mints from what identifies it within the run: its
// mark, its holder and its jurisdiction, the key placement-diff.mjs already joins these entries on (ruled 2026-12-04).
// The review is listed the ones no current finding delivers, under those ids; a flag may name one; and the correction
// that flag reaches may add one finding for it.
//
// IDENTITY IS EXACT. A finding delivers a web-only position when it cites no register record and carries the position's
// mark and holder, each read as the carry join reads text (`normalizeJoinText`: case, spacing and punctuation aside). A
// shared mark, or one word of the holder's name, is not identity, and an entry with no holder cannot be identified, so it
// is never listed and stays with the existing review. An alias would need the run's saved evidence to show it, and the
// run holds none for a web-only holder.
//
// ONE HOLDER'S MARK IN TWO MARKETS IS TWO POSITIONS, AND A FINDING CANNOT TELL THEM APART. A common-law finding carries no
// jurisdiction, so a finding with the mark and holder could be the right in either market: read as delivering both, one
// market's finding would hide the other's right. Such a position is AMBIGUOUS. No finding delivers it on mark and holder
// alone, so it stays listed, and a correction cannot add a finding for it that nothing could tell from its sibling's. It
// stays open for the review (ruled 2026-12-04). Over 34 saved test runs, none of 507 web-only entries had such a sibling.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parsePlacementsJson } from "./placement-model.mjs";
import { findingHolder, normalizeJoinText } from "./doubt-ledger.mjs";
import { paths } from "./run-record.mjs";
import { ownerNames, ownerIdentity } from "./placement-owner.mjs";   // the owner's name, placement's own note set aside

/** Every id a web-only position is given starts so, and no record id does. */
export const WEB_POSITION_PREFIX = "placement-web:";

const text = (s) => normalizeJoinText(String(s ?? ""));
const hasRecords = (e) => Array.isArray(e?.records) && e.records.some((r) => String(r ?? "").trim());

/** The id of a web-only placement entry: its mark, holder and jurisdiction, as text is compared here. PURE. */
export function webPositionId(entry) {
  const key = [entry?.mark, ownerIdentity(entry?.owner), entry?.jurisdiction].map(text).join("|");
  return `${WEB_POSITION_PREFIX}${createHash("sha256").update(key).digest("hex").slice(0, 12)}`;
}

/** Whether an id names a web-only position, rather than a record. PURE. */
export const isWebPositionId = (id) => String(id ?? "").trim().startsWith(WEB_POSITION_PREFIX);

/**
 * The web-only positions among placement's entries: one per mark, holder and jurisdiction, each with what the review is
 * shown of it. An entry naming records is a register position, and an entry with no mark or no holder cannot be
 * identified, so neither is one. PURE.
 */
export function webPositions(placements) {
  const out = new Map();
  for (const e of Array.isArray(placements) ? placements : []) {
    if (hasRecords(e) || !text(e?.mark) || !text(e?.owner)) continue;
    const id = webPositionId(e);
    if (!out.has(id)) out.set(id, { id, mark: String(e.mark).trim(), owner: String(e.owner).trim(), jurisdiction: String(e?.jurisdiction ?? "").trim(),
      tier: e?.tier ?? null, reason: e?.reason ?? null, ambiguous: false });
  }
  // A mark and holder in more than one jurisdiction: each of those positions is ambiguous to a finding.
  const right = (p) => `${text(p.mark)}|${text(ownerIdentity(p.owner))}`;
  const count = new Map();
  for (const p of out.values()) count.set(right(p), (count.get(right(p)) ?? 0) + 1);
  for (const p of out.values()) p.ambiguous = count.get(right(p)) > 1;
  return [...out.values()];
}

/**
 * Whether a finding delivers a web-only position: live, citing no register record, with its exact mark and holder. An
 * ambiguous position is delivered by none, since no finding says which market it is about. PURE.
 */
export function deliversWebPosition(finding, position) {
  if (!finding || finding.disposition === "withdrawn" || !position || position.ambiguous) return false;
  const regs = Array.isArray(finding?.owner?.registrations) ? finding.owner.registrations : [];
  if (regs.some((r) => String(r?.uri ?? r ?? "").trim())) return false;
  return text(finding.mark) === text(position.mark) && ownerNames(position.owner).some((n) => text(n) === text(findingHolder(finding)));
}

/** The run's web-only positions no current finding delivers, in placement's order. PURE. */
export const undeliveredWebPositions = (placements, findings) =>
  webPositions(placements).filter((p) => !(Array.isArray(findings) ? findings : []).some((f) => deliversWebPosition(f, p)));

/**
 * The run's web-only positions by id: id → position, else null. Read from the run's placements when asked. Where they
 * cannot be read, every id answers null, so a flag naming one is refused rather than guessed at. IMPURE (reads the run).
 */
export function webPositionOf(runDir) {
  let byId = null;
  const load = () => {
    if (byId) return byId;
    try { byId = new Map(webPositions(parsePlacementsJson(readFileSync(paths(String(runDir ?? "")).placementModel, "utf8")).placements).map((p) => [p.id, p])); }
    catch { byId = new Map(); }
    return byId;
  };
  return (id) => (isWebPositionId(id) ? load().get(String(id).trim()) ?? null : null);
}
