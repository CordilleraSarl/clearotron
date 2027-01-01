// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// weighed-sources.mjs — what a finding's `weighed_sources` may name: a record or page its concern's decision cites, by id,
// for or against. The save holds the field to it (synthesis-record.mjs `driverReadsFor`); nothing renders the field.
// A pure leaf over the concern record.
import { pageKey, sourceStanding, joinGroundsOf, SAME_OWNER_GROUND } from "./concern-record.mjs";
import { normalizeRecordUri } from "../providers/_shared/record-uri.mjs";

/**
 * The standings of a source that count as weighed: cited for, against, or both (concern-record.mjs `sourceStanding`). An
 * allowlist, so any other standing, a source only attached or one the decision says bears on neither side, is never
 * weighed by default.
 */
export const WEIGHED_STANDINGS = Object.freeze(["for", "against", "both"]);

/**
 * WHETHER THIS CONCERN'S DECISION WEIGHS A SOURCE: `entry` is a record number or a page address, and the concern's
 * decision, a finding, cites that record or page for or against (`sourceStanding`). A page is matched by its page key, so
 * another locale of the same page is the same page and another page on the same site is not. A source the concern holds
 * but its decision does not cite, one its reasons only mention, one another concern holds, and anything that is not a
 * record or a page are not weighed. PURE.
 */
export function decisionWeighs(concern, entry) {
  if (concern?.decision?.outcome !== "finding") return false;
  const s = String(entry ?? "").trim();
  if (!s) return false;
  const recKey = (u) => String(normalizeRecordUri(u) || u || "").toLowerCase();
  const isPage = /^https?:\/\//i.test(s);
  return sourceStanding(concern).some((x) => WEIGHED_STANDINGS.includes(x.standing) && x.ref
    && (x.kind === "page" ? isPage && pageKey(x.ref) === pageKey(s) : !isPage && recKey(x.ref) === recKey(s)));
}

/**
 * THE REGISTRATIONS A FINDING SHOWS AS ITS OWNER'S, BECAUSE THE REGISTER SAYS SO. A record that joined the concern on the
 * ground that the register shows it held by the same owner (the join's own ground, concern-record.mjs `joinGroundsOf`) is
 * that owner's registration. Where the decision weighs it, the finding lists it among `owner.registrations`, the list the
 * reader sees; `weighed_sources` is never shown, so a registration named only there reaches no reader. The same rule the
 * delivery check reads (`joinedSourcesUnnamed`), applied where the writer can still correct it. One entry per record
 * number. [{ id, uri }]. PURE.
 */
export function sameOwnerJoinedWeighed(record, concern) {
  const d = concern?.decision;
  if (d?.outcome !== "finding") return [];
  const weighed = new Set([...(d.for ?? []), ...(d.against ?? [])]);
  const seen = new Set();
  return (concern?.evidence?.records ?? [])
    .filter((r) => r?.joinedFrom && r.uri && weighed.has(r.id) && joinGroundsOf(record, r)?.has(SAME_OWNER_GROUND))
    .filter((r) => { const k = recKey(r.uri); return seen.has(k) ? false : (seen.add(k), true); })
    .map((r) => ({ id: r.id, uri: r.uri }));
}
const recKey = (u) => String(normalizeRecordUri(u) || u || "").toLowerCase();

/** The save's test for `weighed_sources`, over the run's record: (concern key, entry) => whether that decision weighs it. PURE. */
export function weighedSourceTest(record) {
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  return (key, entry) => Boolean(key) && decisionWeighs(byKey.get(key), entry);
}

/** The writer's save's test for the registrations a finding lists, over the run's record: (concern key) => the
 * registrations that finding must list as its owner's (`sameOwnerJoinedWeighed`). PURE. */
export function sameOwnerJoinedTest(record) {
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  return (key) => (key ? sameOwnerJoinedWeighed(record, byKey.get(key)) : []);
}
