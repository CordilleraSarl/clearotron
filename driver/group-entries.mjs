// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE ANSWER PER GROUP OF WEAKER FILINGS, on a multi-country or worldwide search.
//
// On a multi-country or worldwide report, the band's later groups reach the reader as one entry each, in place of one
// entry per line. This module decides, from a band shape alone, which lines stay line by line and which an entry answers,
// and it accounts for every record: nothing leaves the workbook. It rates nothing and words nothing: the one decision step
// rates each group once, with its reason, and may take a line out of its group with a reason of its own
// (register-groups.mjs hands it the groups; no earlier step rates them).
//
// What stays line by line, whatever its group:
//   - every line of (a): identical or near-identical, live, in the ordered classes, for the client's goods;
//   - every line whose goods could not be read that holds a floor: a live identical or near-identical filing in the
//     ordered classes. Unknown goods pass (a)'s own test, so such a line is (a)'s, not a group's;
//   - a (b) floor line whose record has no goods once read: its goods are unknown and can never be read whole.
// What is kept apart from every group: lines whose mark the classifier could not compare (another script) and that are
// live in the ordered classes. Whether one is the client's mark in that script is a reading, never a count, so these
// lines form their own set, answered by its own entry after each is compared (`otherScripts`).
// The rest is one entry like the others; where it holds a thousand records or more it stands, as today, on its first
// page read and its count (`crowded`).
//
// Only a Global preliminary search and a Multi-country focus search take the rule, by the product the run froze
// (products.mjs `productFor`, the answer the report names). A Full country search, a Knockout, and a run that froze no
// product are untouched: `groupEntriesApply` says no, and nothing here runs for them.
// No line is chosen by its owner, its mark or the case: every rule below reads only the fields the shape gives a line.
import { isLiveRecord } from "./band-shape.mjs";

/** The shape's lists, in the order they are read. */
export const SHAPE_LISTS = ["a", "b", "c", "d", "rest", "no_goods"];

/** The choices left open to the design ruling, each named. */
export const GROUP_ENTRY_SETTINGS = Object.freeze({
  // "review-set": lines in another script are kept apart in one set the model reads; "fold": they stay in their group.
  otherScripts: "review-set",
  // Which lists the other-script set draws from. The rest is included: a mark in another script is not "other" for
  // having failed a test it could not be put to.
  otherScriptsFrom: ["b", "c", "d", "rest", "no_goods"],
  // Only lines live in the ordered classes go to the set; a lapsed or out-of-class one stays in its group.
  otherScriptsLiveInScopeOnly: true,
  // "entry": the rest is one rated entry like (b), (c) and (d); "count": a count with no rating.
  rest: "entry",
});

/** The products that take the rule: worldwide and multi-country clearance, a region included. */
export const GROUP_ENTRY_PRODUCTS = Object.freeze(["global-preliminary-search", "multi-country-focus-search"]);

/** Does the rule apply to this run? By the product it froze; none frozen, none applies. PURE. */
export function groupEntriesApply({ product = null } = {}) {
  return GROUP_ENTRY_PRODUCTS.includes(String(product ?? "").trim());
}

/**
 * One line's disposition. PURE.
 *   "line"          stays line by line
 *   "entry:<g>"     answered by group g's entry (b, c, d, no_goods, or rest when `rest` is "entry")
 *   "other-script"  kept apart in the other-script set
 *   "rest-count"    counted in the rest, with no rating
 */
export function lineDisposition(line, list, settings = GROUP_ENTRY_SETTINGS) {
  if (list === "a") return "line";
  if (list === "no_goods" && Number(line?.floors) > 0) return "line";
  // A (b) line holding a live floor whose record, opened, holds no goods: its goods are unknown, as a no-goods floor's are.
  if (list === "b" && settings.bFloorLinesWithoutGoods?.has?.(line?.key)) return "line";
  if (settings.otherScripts === "review-set" && line?.best_tier === "unclassifiable" && settings.otherScriptsFrom.includes(list)
    && (!settings.otherScriptsLiveInScopeOnly || Number(line?.live_in_scope) > 0))
    return "other-script";
  if (list === "rest") return settings.rest === "entry" ? "entry:rest" : "rest-count";
  return `entry:${list}`;
}

/**
 * The plan for one band shape: every line's disposition, the entries, and a ledger that accounts for every record. PURE.
 *
 * @param shape     the run's band shape (band-shape.json)
 * @param records   the band's enumerated records (register-named-band.json `enumerated`)
 * @param lineOf    record → the key of the line that holds it, or null (the shape's own `keysOf`, read through positions)
 * @param settings  GROUP_ENTRY_SETTINGS, or a ruling's choices
 */
export function groupEntryPlan(shape, { records = [], lineOf = () => null, settings = null } = {}) {
  settings = settings ?? settingsOf(shape?.groups);
  const groups = shape?.groups ?? {};
  const lines = new Map();
  for (const list of SHAPE_LISTS) {
    (groups[list]?.list ?? []).forEach((l, i) => {
      if (!lines.has(l.key)) lines.set(l.key, { key: l.key, list, position: i + 1, line: l, disposition: lineDisposition(l, list, settings), records: [] });
    });
  }
  const unmapped = [];
  for (const r of Array.isArray(records) ? records : []) {
    const k = lineOf(r);
    const at = k != null ? lines.get(k) : null;
    if (at) at.records.push(r); else unmapped.push(r);
  }
  const entries = new Map(), others = { lines: 0, records: 0, byList: {} }, rest = { lines: 0, records: 0 };
  let lineByLine = 0, lineByLineRecords = 0;
  for (const x of lines.values()) {
    const n = x.records.length;
    if (x.disposition === "line") { lineByLine++; lineByLineRecords += n; continue; }
    if (x.disposition === "other-script") { others.lines++; others.records += n; others.byList[x.list] = (others.byList[x.list] ?? 0) + 1; continue; }
    if (x.disposition === "rest-count") { rest.lines++; rest.records += n; continue; }
    const g = x.disposition.slice("entry:".length);
    const e = entries.get(g) ?? { group: g, lines: 0, records: 0, live: 0, lapsed: 0, floors: 0 };
    if (Number(x.line?.floors) > 0) e.floors++;
    e.lines++; e.records += n;
    for (const r of x.records) (isLiveRecord(r) ? e.live++ : e.lapsed++);
    entries.set(g, e);
  }
  const accounted = [...lines.values()].reduce((s, x) => s + x.records.length, 0);
  // The crowd rule, as today: a group of a thousand records or more outside (a) stands on its first page and count.
  const crowdedAt = Number(groups.crowded_at) || 1000;
  for (const e of entries.values()) e.crowded = e.records >= crowdedAt;
  return {
    lines: [...lines.values()].map(({ line, records: rs, ...x }) => ({ ...x, records: rs.length })),
    lineByLine: { lines: lineByLine, records: lineByLineRecords },
    entries: [...entries.values()].filter((e) => e.lines > 0),
    otherScripts: others,
    rest,
    ledger: { records: Array.isArray(records) ? records.length : 0, accounted, unmapped: unmapped.length },
    dispositionOf: (key) => lines.get(key)?.disposition ?? null,
    listOf: (key) => lines.get(key)?.list ?? null,
  };
}

// ── THE MARKER AND THE ROUTE'S GROUPS, as the register's preparation reads them ──────────────────────────────────────────────────────
//
// The run writes the marker into its band shape (`groups.group_entries`) when the rule applies; every reader decides by
// it alone, so a shape without one, an older run's or a test's, is read exactly as before.

/** The marker the run writes beside its groups, or null where the rule does not apply. PURE. */
export function groupEntriesMarker({ product = null, bFloorLinesWithoutGoods = [], bGoodsOwed = {} } = {}, settings = GROUP_ENTRY_SETTINGS) {
  return groupEntriesApply({ product })
    ? { applies: true, product, settings: { ...settings }, b_floor_lines_without_goods: [...bFloorLinesWithoutGoods].sort(), b_goods_owed: bGoodsOwed }
    : null;
}

/** A live line whose goods the line does not show whole: no goods shown, cut short, or a quotation the merge trimmed. PURE. */
export const goodsNotWholeOnLine = (l) => (l?.live ?? 0) > 0 && (!l?.floor_goods || /…$/.test(String(l.floor_goods)) || l?.floor_goods_omits === true);

/**
 * WHAT (b) OWES BEFORE ITS ENTRY: on every live (b) line, every live record in the ordered classes, each to be opened, but
 * for a record whose own goods the line shows whole, which counts as read. A line shows one floor's goods, and can hold
 * other live records whose goods differ. A record that holds no goods once read is not owed: it cannot be read whole, and
 * its line, where it is a floor, keeps its own fate. A line that keeps its own fate owes nothing to the entry. PURE.
 * @param inScope    record → in the ordered classes
 * @param shownWhole (record, line) → the line shows this record's goods whole
 * @returns {{[lineKey: string]: string[]}} sorted record ids per line
 */
export function bGoodsOwed({ groups = null, records = [], lineOf = () => null, isLive = () => true, inScope = () => true, stateOf = () => null,
  individual = [], shownWhole = () => false } = {}) {
  const skip = new Set(individual);
  const lines = new Map((groups?.b?.list ?? []).filter((l) => (l?.live ?? 0) > 0 && !skip.has(l.key)).map((l) => [l.key, l]));
  const out = {};
  for (const r of Array.isArray(records) ? records : []) {
    const k = lineOf(r), line = k ? lines.get(k) : null;
    if (!line || !isLive(r) || !inScope(r) || stateOf(r) === "absent" || shownWhole(r, line)) continue;
    (out[k] ??= []).push(String(r.record_id));
  }
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])].sort();
  return out;
}

/**
 * The (b) lines holding a live floor whose record holds no goods once read (goods-evidence.mjs state "absent"): their goods
 * are unknown and can never be read whole, so each keeps its own fate. From the run's own fields. PURE.
 * @param floors   the shape's floors (live identical or near-identical records in the ordered classes)
 * @param stateOf  record → its goods-evidence state, or null
 * @param lineOf   record → the key of its line
 * @param groups   the shape's groups
 */
export function bFloorLinesWithoutGoods({ floors = [], stateOf = () => null, lineOf = () => null, groups = null } = {}) {
  const inB = new Set((groups?.b?.list ?? []).map((l) => l.key));
  return [...new Set((Array.isArray(floors) ? floors : []).filter((f) => stateOf(f) === "absent").map(lineOf).filter((k) => k && inB.has(k)))];
}

/** Does this shape's groups carry the rule? PURE. */
export const groupEntriesOn = (groups) => groups?.group_entries?.applies === true;

const settingsOf = (groups) => ({ ...GROUP_ENTRY_SETTINGS, ...(groups?.group_entries?.settings ?? {}),
  bFloorLinesWithoutGoods: new Set(groups?.group_entries?.b_floor_lines_without_goods ?? []) });

/**
 * The group a line belongs to under the rule: its own list for a line that stays line by line ((a), or a floor whose goods
 * could not be read), "other_script" for the review set, or the group whose entry answers it. PURE.
 */
export function entryGroupOf(line, list, groups) {
  const d = lineDisposition(line, list, settingsOf(groups));
  if (d === "line") return list;
  if (d === "other-script") return "other_script";
  if (d === "rest-count") return "rest";
  return d.slice("entry:".length);
}

/**
 * The groups as the rule reads them: each later group without the lines that stay line by line or went to the review set,
 * and the review set itself, each as `{ lines, records, list }` like the shape's own. (a) and the no-goods floors keep
 * their lists. PURE.
 */
export function entryGroups(groups) {
  const out = {};
  // An entry's records are every record on its lines, live and lapsed apart, each by its own status; the shape's own group
  // total, which counts a record by its own fields, is kept beside them and decides the crowd.
  const put = (g, l) => {
    const e = (out[g] ??= { lines: 0, records: 0, live: 0, lapsed: 0, group_total: 0, list: [] });
    const n = Number(l?.records ?? 0), live = Math.min(n, Number(l?.live ?? 0));
    e.lines++; e.records += n; e.live += live; e.lapsed += n - live; e.group_total += Number(l?.group_records ?? n); e.list.push(l);
  };
  const s = settingsOf(groups);
  for (const list of SHAPE_LISTS) for (const l of groups?.[list]?.list ?? []) {
    if (lineDisposition(l, list, s) === "line") continue;   // line by line: no entry answers it
    put(entryGroupOf(l, list, groups), l);
  }
  return out;
}
