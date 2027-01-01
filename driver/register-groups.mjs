// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// register-groups.mjs — THE REGISTER'S PREPARATION FOR THE ONE DECISION, where the band shape carries the rule of one
// answer per later group (group-entries.mjs: the multi-country and worldwide graded route). Code only: nothing here rates.
// Every band record is handed on once: on a line kept individual, each record its own concern ((a), a live close match in
// the ordered classes whose goods are unknown, a line with no position), or in a group, which takes one answer for the
// group, whatever the number of owners in it. Per group, what must be read before it is answered: in (b), every live record
// in the ordered classes whose whole goods its line does not show. The decision step rates each group and each individual
// record, once; its answers come back through the concern record, and the register's surfaces print them.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { entryGroups, groupEntriesApply } from "./group-entries.mjs";
import { groupEntriesSurface, GROUP_LABELS } from "./publish/group-entries-surface.mjs";
import { normalizeRecordUri } from "./registry-fidelity.mjs";
import { setAsideKeysOf } from "./placement-form.mjs";

export const REGISTER_GROUPS_SCHEMA = "register-groups/2";
/** Why a record is handed on individually, never in a group. */
// `byName` is every record of a product that takes no groups: decided by name, with nothing said about its goods or its
// match that the record itself does not show (lineByLinePrep).
export const INDIVIDUAL_WHY = Object.freeze({ a: "a", unknownGoods: "unknown-goods-close-match", line: "kept-line-by-line", noLine: "no-line", byName: "by-name" });

/**
 * The preparation. PURE.
 * @param shape      the run's band shape (_driver/band-shape.json)
 * @param positions  the run's register positions (`positions`)
 * @param records    the band's records (register-named-band.json `enumerated`)
 * @returns null without the rule; else { schema, product, groups: [{ groupId, group, lineKeys, lines, owners, recordIds,
 *          records, live, lapsed, groupTotal, goodsToRead }], individual: [{ recordId, list, why, owner, trademark, status }],
 *          counts: { records, inGroups, individual } }
 */
export function registerGroupsPrep({ shape = null, positions = null, records = [], product = null } = {}) {
  // The product is the run's, else the one the shape's rule was written for. Line by line wherever it takes no groups, a
  // run that froze none included; a grouped product whose shape carries no rule writes no file, and its decision fails by
  // name (register_groups_missing).
  const marker = shape?.groups?.group_entries?.applies === true ? shape.groups.group_entries : null;
  const own = product || marker?.product || null;
  if (!groupEntriesApply({ product: own })) return lineByLinePrep({ records, product: own });
  const surface = groupEntriesSurface({ shape, positions, decisions: [], records });
  if (!surface) return null;
  const owed = marker.b_goods_owed ?? {};
  const unknownGoods = new Set(marker.b_floor_lines_without_goods ?? []);
  const eg = entryGroups(shape.groups);
  const keyOfLabel = Object.fromEntries(Object.entries(GROUP_LABELS).map(([k, v]) => [v, k]));
  const id = (x) => normalizeRecordUri(x) || String(x ?? "");
  const keyOf = setAsideKeysOf(Array.isArray(positions) ? positions : null);
  const lineOfRecord = new Map((Array.isArray(records) ? records : []).map((r) => [id(r?.record_id), keyOf(r)?.line ?? null]));
  const members = new Map(), individual = [];
  for (const f of surface.filings) {
    const group = keyOfLabel[f.group] ?? f.group;
    const row = { recordId: f.record, owner: f.owner ?? null, trademark: f.trademark ?? null, status: f.status ?? null };
    if (f.line === "no line") { individual.push({ ...row, list: null, why: INDIVIDUAL_WHY.noLine }); continue; }
    if (f.line === "individual") {
      individual.push({ ...row, list: group, why: group === "a" ? INDIVIDUAL_WHY.a : INDIVIDUAL_WHY.line });
      continue;
    }
    const m = members.get(group) ?? { owners: new Set(), recordIds: [] };
    if (f.owner) m.owners.add(f.owner);
    m.recordIds.push(f.record);
    members.set(group, m);
  }
  // A (b) line whose live floor holds no goods once read stays individual by the rule: say so of each of its records.
  for (const x of individual) if (x.why === INDIVIDUAL_WHY.line && unknownGoods.has(lineOfRecord.get(id(x.recordId)))) x.why = INDIVIDUAL_WHY.unknownGoods;
  const groups = surface.entries.map((e) => {
    const m = members.get(e.group) ?? { owners: new Set(), recordIds: [] };
    const lineKeys = (eg[e.group]?.list ?? []).map((l) => l.key);
    return { groupId: `group:${e.group}`, group: e.group, lineKeys, lines: e.lines, owners: [...m.owners].sort(), recordIds: m.recordIds,
      records: e.records, live: e.live, lapsed: e.lapsed, groupTotal: e.group_total ?? null,
      goodsToRead: [...new Set(lineKeys.flatMap((k) => owed[k] ?? []))].sort(),
      // The other-script set is answered after each line is compared, and a line is compared when it, or any record on
      // it, was shown to the decision: so the set says which line each of its records is on.
      ...(e.group === "other_script" ? { lineOfRecord: Object.fromEntries(m.recordIds.map((r) => [r, lineOfRecord.get(id(r)) ?? null])) } : {}) };
  });
  const inGroups = groups.reduce((n, g) => n + g.recordIds.length, 0);
  return { schema: REGISTER_GROUPS_SCHEMA, product: marker.product ?? null, groups, individual,
    counts: { records: surface.filings.length, inGroups, individual: individual.length } };
}

/**
 * WHERE THE PRODUCT TAKES NO GROUPS (a full country search: group-entries.mjs GROUP_ENTRY_PRODUCTS), every band record is
 * handed on line by line, each its own filing answered by name, as placement once placed each line. Grouping is a setting
 * of the product; the decision is the same one. PURE.
 */
function lineByLinePrep({ records = [], product = null } = {}) {
  const seen = new Set(), individual = [];
  for (const r of Array.isArray(records) ? records : []) {
    const id = normalizeRecordUri(r?.record_id) || String(r?.record_id ?? "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    individual.push({ recordId: r.record_id, owner: r?.owner_name ?? null, trademark: r?.mark_text ?? null, status: r?.status ?? null,
      list: null, why: INDIVIDUAL_WHY.byName });
  }
  return { schema: REGISTER_GROUPS_SCHEMA, product, grouping: false, groups: [], individual,
    counts: { records: individual.length, inGroups: 0, individual: individual.length } };
}

/** Written with the band shape (`_driver/register-groups.json`): groups where the product takes them, else every record line by line. IMPURE. */
export function writeRegisterGroups(P, { shape, positions, records, product = null }) {
  const doc = registerGroupsPrep({ shape, positions, records, product });
  if (!doc) { rmSync(P.registerGroups, { force: true }); return null; }
  mkdirSync(dirname(P.registerGroups), { recursive: true });
  writeFileSync(P.registerGroups, `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

/**
 * The record ids a reading log shows opened (band_record, answered), for the decision's own sessions: the caller passes
 * the rows of those sessions only. PURE.
 */
export function openedRecordIds(rows = []) {
  const out = new Set();
  for (const r of rows) if (r?.tool === "band_record" && r.ok !== false && r?.args?.record_id) out.add(normalizeRecordUri(r.args.record_id) || String(r.args.record_id));
  return out;
}

/** A group's goods still unread: what the decision must open before it may answer the group. [] once all are read. PURE. */
export function goodsUnread(group, opened = new Set()) {
  return (group?.goodsToRead ?? []).filter((id) => !opened.has(normalizeRecordUri(id) || String(id)));
}

/**
 * Each group's one answer, from the concern record (driver/concern-record.mjs): the concern keyed by the group's id, the
 * band its decision gave and the decision's stated reason; in the shape the
 * register's surfaces print (group-entries-surface.mjs `decisions`), answering every line of the group. A group with no
 * answer is left out, and the surfaces print it as unanswered. PURE.
 */
export function groupAnswers(concernRecord, prep) {
  const byKey = new Map((concernRecord?.concerns ?? []).map((c) => [c?.concernKey, c]));
  const out = [];
  for (const g of prep?.groups ?? []) {
    const c = byKey.get(g.groupId);
    // The decision's band is the group's answer: the review never rates, it returns a concern to be decided again, and a
    // returned group has no decision until it is (concern-record.mjs applyReview), so it prints as unanswered meanwhile.
    const band = c?.decision?.outcome === "finding" ? c.decision.band : null;
    if (!band) continue;
    out.push({ kind: "group", group: g.group, rating: band, ground: c.decision?.changesAdvice?.why ?? null, covered_lines: g.lineKeys, covers_lines: g.lines });
  }
  return out;
}
