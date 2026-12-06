// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// partner-condition.mjs — a partner's open authority is a condition on a conflict, never coexistence with it.
//
// A title held by the client's apparent partner reached a report as a mark that can coexist. The record said, in its
// own fields, that the market overlap was real: the partner's use was confirmed, for goods of high proximity. The
// record's first action asked the client to establish its authority to use the title, a condition still open. The
// uncertainty was about rights under an agreement; the placement said there was no conflict to speak of.
//
// So the writer's save reads the record for that contradiction: a finding placed as `coexistence-partner` while a
// condition action asking for consent or authority (`consent`, `senior-clearance`) is open on it, and while its own
// meters record confirmed use and high goods proximity. Each half is the record's own word; code judges neither the
// market nor the agreement. Coexistence or authority that stands on the record is the writer's to show, by taking the
// finding off the action and saying where the record shows it.
//
// THE KINDS ARE CHOSEN, NOT ALL CONDITIONS. A `coexistence-agreement`, a `territorial-delimitation` or a
// `goods-amendment` can sit beside a coexistence that is documented: extending it, or keeping to its line. Consent and
// clearance from the senior owner are the two that say the use is not yet authorised.
//
// THE FRAMEWORK'S WORDS ARE NOT READ. A framework's rating inputs are the customer's own vocabulary; whether one of them
// says the markets do not meet is the writer's reading of that framework, never a test in code.
//
// PURE.

/** The condition kinds that say the client's use is not yet authorised by the owner. */
export const AUTHORITY_CONDITION_KINDS = Object.freeze(["consent", "senior-clearance"]);
export const PARTNER_CONDITION_TOKEN = "partner_condition_open";

/**
 * The findings placed as coexistence while an authority condition is open on them and their meters record the market
 * overlap: `[{ordinal, action, kind}]`, one per finding, naming the first such action. `judged`, when given, limits the
 * read to the findings a patch changed.
 */
export function partnerConditionFaults(doc, { judged = null } = {}) {
  const findings = Array.isArray(doc?.findings) ? doc.findings : [];
  const actions = Array.isArray(doc?.actions) ? doc.actions : [];
  const out = [];
  for (const f of findings) {
    if (f?.disposition !== "coexistence-partner" || (judged && !judged(f))) continue;
    if (f?.meters?.use?.token !== "confirmed" || f?.meters?.goods_proximity?.token !== "high") continue;
    const a = actions.find((x) => AUTHORITY_CONDITION_KINDS.includes(x?.kind)
      && Array.isArray(x?.ordinals) && x.ordinals.includes(f.ordinal));
    if (a) out.push({ ordinal: f.ordinal, action: a.id ?? null, kind: a.kind });
  }
  return out;
}

/** The refusal the writer's save gives for those findings, token first. */
export function partnerConditionRefusal(token, faults) {
  const at = faults.map((x) => x.ordinal).join(",");
  const each = faults.map((x) => `finding ${x.ordinal} is placed as coexistence-partner while condition action ${x.action} (${x.kind}) is open on it`).join("; ");
  return `${token}:${at} — ${each}, and its own meters record confirmed use for high-proximity goods. `
    + "The market overlap is evidenced and the client's authority for this use is not on the record. Place and rate it on "
    + "that evidence, and keep the condition action linked to it while the condition is genuinely open. If documented "
    + "coexistence or the client's documented authority stands on the record, cite it in the finding, and take the finding "
    + "off a condition that is no longer open.";
}
