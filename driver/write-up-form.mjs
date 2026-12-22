// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// write-up-form.mjs — §8/§9: which of the three write-up forms a finding earns.
//
// PURE. No IO, and one import: the writer's own call, read from the finding as the findings model defines it.
// It takes the depth row the run resolved and one finding, and returns a form.
//
// ── WHY THIS READS THE DEPTH TABLE RATHER THAN A CATEGORY NAME ────────────────────────────────────
//
// The spec writes the predicate as `form(category, judgment)`. Taking the category literally would mint a
// SECOND vocabulary for the same decision — one table saying a product grades its prose, another saying
// which findings earn a card — and the two would drift the first time a product was added. The depth row
// already carries the graded/ungraded answer per product, and the ladder already resolves it once per run
// through `depthFor`. So the category arrives as the row it produced.
//
// ── THE WRITER CHOOSES, AT EVERY RATING (owner, 2026-12-21) ───────────────────────────────────────
//
// On a graded product the writer decides which rights change the advice and are written up in full, and which stay
// in the report as a rated short entry. Nothing here reads how a mark was matched: another owner's
// registration of the client's mark was given a full card whatever the writer had chosen, and on a crowded name most of a report's full
// write-ups were made that way. Such a right is still placed, rated and kept in the report; the declination rules
// still refuse to drop it. Only the length of its write-up is the writer's.
//
// ── WHAT THIS DOES NOT DECIDE ─────────────────────────────────────────────────────────────────────
//
// Short entry vs grouped row. That cannot be answered per finding: §8 sets a minimum group size of two
// and renders a single-member group as a short entry, so it is a property of the population. This returns
// `full` or `entry`, and the grouping pass turns `entry` into one or the other.
import { isFullWriteUp, isGroupedWriteUp } from "./findings-model.mjs";

/**
 * The form one finding earns.
 *
 * @param {object|null} depth        the resolved depth row (`depthFor`'s output), or null
 * @param {object|null} finding      a findings.json finding
 * @returns {"full"|"entry"}
 */
/**
 * Is this depth row one of the GRADED rungs — the ones on which a finding can render below a full card?
 *
 * The same test `writeUpForm` opens with, named once so the two callers cannot state it differently. The
 * other caller is the `write-up-forms` journal row, which is owed on exactly the products where the
 * distinction between "full" and "entry" is a fact about the run rather than a constant: on one country
 * every form is `full` by construction, so a row there would report the product's own definition back.
 *
 * FAIL-SAFE DIRECTION, and it is the same one `writeUpForm` uses: an unrecognised or missing rung answers
 * NO. Every consequence downstream of a `true` here can only shorten a report.
 *
 * @param {object|null} depth  the resolved depth row (`depthFor`'s output), or null
 */
export function gradedWriteUpRung(depth) {
  const rung = String(depth?.narrativeProse ?? "every-finding");
  return rung === "adversarial" || rung === "adversarial+floors";
}

export function writeUpForm(depth, finding) {
  // UNGRADED IS FULL, and it is the first test on purpose: a run whose depth is missing, malformed, or
  // from a product this build has no row for renders exactly as it does today. Every other branch below
  // can only REMOVE a card, so an unrecognised ladder must never reach them.
  if (!gradedWriteUpRung(depth)) return "full";

  // THE WRITER KEPT IT AND GROUPED IT. A live right that completes the record without changing the advice stays in the
  // report, rated, in the short-entry or grouped-line form; it never earns a card for that alone. Read before the
  // disposition, because a grouped `adversarial` finding is exactly the case the disposition alone used to send to a
  // full card.
  if (isGroupedWriteUp(finding)) return "entry";

  // THE WRITER SAID FULL. It named the right as changing the advice, so it is written up whatever its disposition: a
  // partner's or a distinguished right marked `full` was shortened here, which is the same choice overridden the other way.
  if (isFullWriteUp(finding)) return "full";

  // With no call from the writer, `adversarial`, the conflicts genuinely in the way, earns the full card in every
  // graded product.
  if (String(finding?.disposition ?? "") === "adversarial") return "full";

  // A withdrawn finding never reaches a card at all (fullProseOrdinals filters it upstream); it is not
  // this function's business, and returning `entry` for one would be answering a question nobody asked.
  return "entry";
}
