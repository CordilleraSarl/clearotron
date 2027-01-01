// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE CONCERN RECORD: ONE ENTRY PER DISTINCT CONCERN, ONE DECISION EACH, BEFORE THE WRITER DRAFTS.
//
// Evidence about one earlier owner used to reach the writer in pieces: the web notes' pages as bare addresses
// on a decline list, placement's tier for the owner with no page attached, the register lines under their own
// keys, and the review's list of web-only positions as ids. Each step read the pieces again and decided again.
// This record joins them, keyed to the concern, so that one step decides on everything known about it and every
// later step reads that decision instead of making its own:
//
//   - one concern per resolved owner, its name forms and aliases folded; where the web notes give no owner, one
//     concern per page, its owner marked unverified. Code never merges two owners: only the deciding step joins
//     concerns, and only with a stated reason;
//   - every page keeps what the notes said of it (the subsection it was filed under in each half, the owner's
//     use, the row as written), so a page the notes flagged never reaches a decision as an address alone;
//   - coverage says what was searched, so an owner never searched by name is never read as a negative search;
//   - the decision, the writer's choice of write-up and the review's verdict are kept on the concern, each
//     with its reasons, and code refuses the ones that leave something out.
//
// Code decides nothing here. It carries the evidence, refuses a decision that is incomplete, and names what
// the review must see. Which risks matter and how they rate is the deciding step's.

import { canonicalUrl, norm } from "./commonlaw-carry.mjs";
import { ownerIdentity, ownerNames } from "./placement-owner.mjs";
import { findingsSectionLines } from "./hand-off-exits.mjs";
import { FOUR_ANSWER_TOKENS } from "./findings-model.mjs";
import { normalizeRecordUri } from "../providers/_shared/record-uri.mjs";
import { isLiveRecord } from "./band-shape.mjs";   // a lapsed filing is no right whose goods a decision weighs
import { createHash } from "node:crypto";
import { filingKind, isLiveRegistration, quoteFound } from "./held-records.mjs";   // pure: what a filing is, and whether a quote is its own

export const CONCERN_RECORD_FILE = "concern-record.json";
export const CONCERN_RECORD_SCHEMA = "concern-record/1";

export const OUTCOMES = Object.freeze(["finding", "set-aside"]);
export const WRITE_UPS = Object.freeze(["full", "short"]);   // "short" is the finding's `write_up: "grouped"`
export const REVIEW_VERDICTS = Object.freeze(["upheld", "returned", "rewrite"]);   // the review never rates: it upholds, returns to the decision, or sends a writing defect
// The run's own decisions (the assessment of the name, the coverage judgement, the four answers' tokens) as the review
// returns them: they belong to no one concern, so the review names them by this key.
export const RUN_KEY = "run";
export const COVERAGE_STATUSES = Object.freeze(["searched-found", "searched-negative", "counted-not-read", "no-answer", "not-searched"]);
/** Why the register kept a filing out of every group (register-groups.mjs INDIVIDUAL_WHY), in group-entries.mjs's own terms. */
export const KEPT_APART = Object.freeze({
  "a": "line (a), identical or near-identical, live, in the ordered classes, for the client's goods",
  "unknown-goods-close-match": "a live close match in the ordered classes whose goods are unknown",
  "kept-line-by-line": "a line whose goods could not be read that holds a live identical or near-identical filing in the ordered classes",
  "no-line": "a filing the band shape lists on no line",
});
/** Every record of a product that takes no groups: answered by name, and described by nothing beyond what it shows. */
export const DECIDED_BY_NAME = "by-name";

// ── Pages ───────────────────────────────────────────────────────────────────────────────────────────────────

const URL_IN = /https?:\/\/[^\s|)<>"]+/i;
// A leading path segment that names a language or a market, not the listing: /en/, /en-us/, /de_DE/.
const LOCALE_SEGMENT = /^\/[a-z]{2}(?:[-_][a-z]{2,4})?(?=\/.)/i;
const NO_OWNER = /^(?:not extracted|n\/?a|none|unknown|—|–|-|\?|)$/i;

/**
 * The key two citations of one listing share: the canonical address (host, decoded path without a trailing
 * slash, the query without locale and tracking parameters) with a leading locale segment dropped. Two
 * listings that share only a host keep two keys. "" for no address. PURE.
 */
export function pageKey(url) {
  const c = canonicalUrl(url);
  if (!c) return "";
  const slash = c.indexOf("/");
  if (slash < 0) return c;
  const host = c.slice(0, slash), rest = c.slice(slash);
  return host + rest.replace(LOCALE_SEGMENT, "");
}

const cells = (line) => {
  const t = String(line ?? "").trim();
  if (!t.startsWith("|")) return null;
  return t.replace(/^\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim());
};
const isRule = (cs) => cs.every((c) => /^:?-{2,}:?$/.test(c));

/**
 * The pages one half's web notes filed under its findings section, meaning left out, each with the
 * subsection it sits under, the owner the row names (the of-record columns only; a value the notes mark as
 * not extracted is no owner), the row's notes on use, and the row as written. A table row with no address is
 * not a page. PURE.
 */
export function readerPages(notesText, half = null) {
  const out = [];
  let header = null, under;
  for (const { line, heading } of findingsSectionLines(notesText)) {
    // A new subsection starts a new table, even with no blank line between them.
    if (heading !== under) { header = null; under = heading; }
    const cs = cells(line);
    if (!cs) { header = null; continue; }
    if (isRule(cs)) continue;
    if (!header) { header = cs.map((c) => c.toLowerCase()); continue; }
    const at = (re) => { const i = header.findIndex((h) => re.test(h)); return i >= 0 ? (cs[i] ?? "") : ""; };
    const url = (at(/^url$/).match(URL_IN) ?? line.match(URL_IN) ?? [null])[0];
    if (!url) continue;
    const owner = [at(/developer_of_record/), at(/publisher_of_record/), at(/^owner$/)]
      .map((v) => v.trim()).find((v) => !NO_OWNER.test(v)) ?? null;
    out.push({
      url: url.replace(/[.,;:]+$/, ""), key: pageKey(url), title: at(/^finding$/) || null,
      label: heading, half, owner, use: at(/^notes$/) || null, type: at(/^type$/) || null,
      row: cs.join(" | "),
    });
  }
  return out;
}

// ── Building the record ─────────────────────────────────────────────────────────────────────────────────────

/** The concern key an owner name gives: the owner as one owner is told from another, case and spacing folded. PURE. */
export const ownerKey = (name) => { const id = norm(ownerIdentity(name)); return id ? `owner:${id}` : ""; };

const COVERAGE_OF_OWNER_USE = new Map([
  ["found", "searched-found"],
  ["not found where looked", "searched-negative"],
  ["looked, no answer", "no-answer"],
  ["no owner check or use check", "not-searched"],
]);

/**
 * Build the record from what the earlier steps left. Every input is optional and plain:
 *   halves        { a: notesText, b: notesText, … }  the web notes per half (never the merged file)
 *   scale         the customer framework's bands, lowest to highest, verbatim
 *   records       [{ uri, owner, why, list, status, trademark }]   register records kept individual, by reference,
 *                                                    with why the register kept each apart (register-groups.mjs)
 *   groups        [{ groupId, group, owners: [], recordIds: [], lineKeys: [], goodsToRead: [], reason }]
 *                                                    register groups, by reference, with what each owes before its answer
 *   ownerSearches [{ owner, ran: bool, hits: number|null, ref }]      the register search by owner name
 *   ownerUse      [{ owner, status }]                the owner-use statuses already kept for the run
 *   flags         [{ id, text, owners: [], urls: [] }]  the sceptic's flags; one naming no owner or page is run-wide
 *   contrary      [{ text, source, owners: [], urls: [], uris: [], groups: [] }]  the other side, as a step stated it;
 *                                                    one naming no owner, page, record or group is run-wide
 *   stated        [{ owner, band, by }]              a band an earlier step stated for an owner
 *   forms         [{ form, state, why, latinKey }]   the search coverage of the client's own forms (search-coverage.mjs)
 * PURE: the same inputs give the same record.
 */
export function buildConcernRecord(inputs = {}) {
  const { halves = {}, scale = [], records = [], groups = [], ownerSearches = [], ownerUse = [], flags = [],
    contrary = [], stated = [], forms = [], floors = null } = inputs;
  const byKey = new Map();
  const aliasKey = new Map();   // every name form of an owner → its concern key
  const concernFor = (key, owner, identified) => {
    if (!byKey.has(key)) {
      byKey.set(key, {
        concernKey: key,
        owner: { name: owner, aliases: [], identified },
        evidence: { pages: [], records: [], groups: [] },
        riskSignal: null, contrary: [], coverage: [], flags: [],
        decision: null, writer: null, review: null,
      });
    }
    const c = byKey.get(key);
    if (identified === "register" && c.owner.identified !== "register") c.owner.identified = "register";
    return c;
  };
  const keyOfOwner = (name) => {
    for (const n of ownerNames(name)) { const k = aliasKey.get(norm(n)); if (k) return k; }
    return ownerKey(name);
  };
  const remember = (name, key) => { for (const n of ownerNames(name)) if (!aliasKey.has(norm(n))) aliasKey.set(norm(n), key); };
  const addAlias = (c, name) => {
    for (const n of ownerNames(name)) if (n !== c.owner.name && !c.owner.aliases.includes(n)) c.owner.aliases.push(n);
  };

  // Register owners first: a register line names its owner as the register holds it.
  for (const r of records) {
    if (!r?.uri) continue;
    const k = r.owner ? keyOfOwner(r.owner) : `record:${r.uri}`;
    const c = concernFor(k, r.owner ?? null, r.owner ? "register" : "unverified");
    if (r.owner) { remember(r.owner, k); addAlias(c, r.owner); }
    c.evidence.records.push({ id: null, uri: r.uri, why: r.why ?? null, list: r.list ?? null, status: r.status ?? null, trademark: r.trademark ?? null });
  }
  // A register group is ONE concern, with one answer for the group, never one per owner in it. Its owners are
  // carried as the group's names; an owner's own kept lines and pages stay with that owner's concern.
  for (const g of groups) {
    if (!g?.groupId) continue;
    const key = String(g.groupId).startsWith("group:") ? String(g.groupId) : `group:${g.groupId}`;
    const c = concernFor(key, `register group ${String(g.groupId).replace(/^group:/, "")}`, "register");
    for (const o of g.owners ?? []) if (o && !c.owner.aliases.includes(o)) c.owner.aliases.push(o);
    c.evidence.groups.push({ id: null, groupId: g.groupId, group: g.group ?? String(g.groupId).replace(/^group:/, ""),
      recordIds: [...(g.recordIds ?? [])], lineKeys: [...(g.lineKeys ?? [])], goodsToRead: [...(g.goodsToRead ?? [])], reason: g.reason ?? null,
      ...(g.lineOfRecord ? { lineOfRecord: { ...g.lineOfRecord } } : {}),
      counts: { lines: g.lines ?? null, records: g.records ?? (g.recordIds ?? []).length, live: g.live ?? null, lapsed: g.lapsed ?? null } });
  }

  // Web pages: under their owner where the notes name one, else one concern per listing.
  for (const [half, text] of Object.entries(halves)) {
    for (const p of readerPages(text, half)) {
      if (!p.key) continue;
      const k = p.owner ? keyOfOwner(p.owner) : `page:${p.key}`;
      const c = concernFor(k, p.owner ?? p.title ?? p.url, p.owner ? "reader" : "unverified");
      if (p.owner) { remember(p.owner, k); addAlias(c, p.owner); }
      let page = c.evidence.pages.find((x) => x.key === p.key);
      if (!page) {
        page = { id: null, url: p.url, key: p.key, title: p.title, labels: [], use: p.use, type: p.type, rows: [] };
        c.evidence.pages.push(page);
      }
      if (p.label && !page.labels.some((l) => l.label === p.label && l.half === half)) page.labels.push({ label: p.label, half });
      if (!page.rows.includes(p.row)) page.rows.push(p.row);
      if (!page.use && p.use) page.use = p.use;
    }
  }

  const concerns = [...byKey.values()].sort((a, b) => a.concernKey.localeCompare(b.concernKey));
  const ownerOf = (c) => [c.owner.name, ...c.owner.aliases].filter(Boolean).map((n) => norm(ownerIdentity(n)));
  const namesOwner = (c, owners = []) => owners.some((o) => ownerOf(c).includes(norm(ownerIdentity(o))));
  const namesPage = (c, urls = []) => urls.some((u) => c.evidence.pages.some((p) => p.key === pageKey(u)));
  const uriKey = (u) => normalizeRecordUri(u) || String(u ?? "");
  const namesRecord = (c, uris = []) => uris.map(uriKey).some((u) => c.evidence.records.some((r) => uriKey(r.uri) === u)
    || c.evidence.groups.some((g) => g.recordIds.some((x) => uriKey(x) === u)));
  const namesGroup = (c, keys = []) => keys.some((k) => c.evidence.groups.some((g) => g.groupId === k || `group:${g.group}` === k));

  for (const c of concerns) {
    // Ids local to the concern, in a fixed order, so a decision can cite them.
    c.evidence.pages.forEach((p, i) => { p.id = `p${i + 1}`; });
    c.evidence.records.forEach((r, i) => { r.id = `r${i + 1}`; });
    c.evidence.groups.forEach((g, i) => { g.id = `g${i + 1}`; });

    // The risk signal: every label the notes filed this concern's pages under, as written, with its page and
    // half. Code ranks none of them. A band only where a step stated one.
    const labels = c.evidence.pages.flatMap((p) => p.labels.map((l) => ({ label: l.label, page: p.id, half: l.half })));
    const band = stated.find((s) => namesOwner(c, [s.owner]) && s.band);
    c.riskSignal = labels.length || band ? { labels, ...(band ? { band: band.band, bandBy: band.by ?? null } : {}) } : null;

    // Coverage: what was searched for this owner, never inferred from an empty list. A register group is many owners'
    // filings answered together: no owner-name search or use check belongs to it, and none is listed as missing.
    const isGroup = c.concernKey.startsWith("group:");
    const known = c.owner.identified !== "unverified" && !isGroup;
    const search = known ? ownerSearches.find((s) => namesOwner(c, [s.owner])) : null;
    // A search counted but not read is its own state; neither it nor an unsearched owner can stand for a negative.
    const registerStatus = isGroup ? null : !search ? "not-searched"
      : search.ran ? (Number(search.hits) > 0 ? "searched-found" : "searched-negative")
      : (search.state === "counted-not-read" ? "counted-not-read" : "not-searched");
    if (!isGroup) {
      c.coverage.push({ id: "k1", kind: "register-owner-search", status: registerStatus, ref: search?.ref ?? null, why: search?.why ?? null });
      const use = known ? ownerUse.find((u) => namesOwner(c, [u.owner])) : null;
      c.coverage.push({ id: "k2", kind: "owner-use", status: COVERAGE_OF_OWNER_USE.get(String(use?.status ?? "").toLowerCase()) ?? "not-searched", ref: use?.status ?? null });
    }

    // Flags and the other side: those naming this owner or one of its pages are this concern's; those naming
    // neither are run-wide. A run-wide item is carried, but it alone never carries a set-aside.
    let fi = 0, ci = 0;
    for (const f of flags) {
      const own = namesOwner(c, f.owners) || namesPage(c, f.urls);
      const wide = !(f.owners?.length) && !(f.urls?.length);
      if (own || wide) c.flags.push({ id: `f${++fi}`, ref: f.id ?? null, text: f.text, scope: own ? "concern" : "run" });
    }
    for (const x of contrary) {
      const own = namesOwner(c, x.owners) || namesPage(c, x.urls) || namesRecord(c, x.uris) || namesGroup(c, x.groups);
      const wide = !(x.owners?.length) && !(x.urls?.length) && !(x.uris?.length) && !(x.groups?.length);
      if (own || wide) c.contrary.push({ id: `c${++ci}`, text: x.text, source: x.source ?? null, scope: own ? "concern" : "run" });
    }
    // An owner searched by name with nothing found is a fact against the concern; an owner never searched is not.
    if (registerStatus === "searched-negative") {
      c.contrary.push({ id: `c${++ci}`, text: "the register search by this owner's name returned no record", source: "k1", scope: "concern" });
    }
    // What the concern was built from, fingerprinted before any decision splits or joins it, so a rebuild after the
    // evidence moved can keep the decisions on concerns whose evidence did not (concern-record-run.mjs carryDecisions).
    c.builtHash = builtHash(c);
  }

  // The run's floors (band-shape.json floors.in_class_identical_or_near, the rows the live-filings warning reconciles), by
  // record, kept beside the concerns rather than on their records so no concern's build fingerprint moves. Absent when the
  // run holds no floors slice: absent is unknown, never none.
  const floorList = Array.isArray(floors) ? { floors: [...new Set(floors.map(floorKey).filter(Boolean))].sort() } : {};
  return { schema: CONCERN_RECORD_SCHEMA, scale: [...scale], forms: forms.map((f) => ({ ...f })), run: null, concerns, history: [], ...floorList };
}
const floorKey = (u) => String(normalizeRecordUri(u) || u || "").trim().toLowerCase();
/**
 * A FLOOR: a live identical or mechanically near-identical mark in an ordered or added class (record-rules.md), as the run's
 * floors list names it, and any record the register kept out of every group on line (a), which is one by its definition;
 * a record saved without the list is known by the second alone. PURE.
 */
export const isFloorRecord = (record, r) => Boolean(r) && (r.why === "a" || (Array.isArray(record?.floors) && record.floors.includes(floorKey(r.uri))));

// ── The decisions made once per run ─────────────────────────────────────────────────────────────────────────

/**
 * The problems with the run's own decisions, [] when they stand: the assessment of the proposed name, the coverage
 * judgement (each material gap with its slice) and the overall position, in the four answers' own keys and tokens,
 * so the writer carries them as decided. PURE.
 */
export function runDecisionProblems(run) {
  const p = [];
  if (!run || typeof run !== "object") return ["the run's own decisions are missing"];
  if (!String(run.nameAssessment ?? "").trim()) p.push("nameAssessment: the assessment of the proposed name, once per run");
  // The verdict gate's own shape, so its clamp on an insufficient coverage keeps working from this decision.
  const cj = run.coverageJudgement;
  if (!cj || typeof cj !== "object" || typeof cj.sufficient !== "boolean" || !Array.isArray(cj.gaps)) {
    p.push("coverageJudgement: { sufficient: true|false, reason, gaps: [{ gap, slice }] }");
  } else {
    if (!String(cj.reason ?? "").trim()) p.push("coverageJudgement.reason: why the coverage is or is not sufficient, in one line");
    for (const [i, g] of cj.gaps.entries()) if (!String(g?.gap ?? "").trim() || !String(g?.slice ?? "").trim()) p.push(`coverageJudgement.gaps[${i}] names the gap and its slice`);
    if (cj.sufficient === true && cj.gaps.length) p.push("coverageJudgement cannot be sufficient while it names a gap");
  }
  const pos = run.overallPosition;
  if (!pos || typeof pos !== "object") p.push("overallPosition: the four answers the decided findings and gaps add up to");
  else for (const [key, tokens] of Object.entries(FOUR_ANSWER_TOKENS)) {
    // All four answers, each with its read and its token: the writer carries every token as decided, so none is left to it.
    const a = pos[key];
    if (!a || typeof a !== "object") { p.push(`overallPosition.${key}: the answer is missing ({ read, token })`); continue; }
    if (!String(a.read ?? "").trim()) p.push(`overallPosition.${key} needs its read`);
    if (!tokens.includes(a.token)) p.push(`overallPosition.${key}.token must be one of ${tokens.join(", ")}`);
  }
  return p;
}

// ── The decision, the writer and the review: what code refuses ──────────────────────────────────────────────

const idsOf = (c) => new Set([
  ...c.evidence.pages.map((p) => p.id), ...c.evidence.records.map((r) => r.id), ...c.evidence.groups.map((g) => g.id),
  ...c.flags.map((f) => f.id),
]);
const flaggedByReader = (c) => c.evidence.pages.some((p) => p.labels.length > 0);
const bandIndex = (scale, band) => scale.indexOf(band);
/** The register records this concern holds that the register kept apart from every group: each is answered by name. PURE. */
export const keptApartRecords = (c) => (c?.evidence?.records ?? []).filter((r) => r.why);

// ── THE GROUNDS OF A FINDING'S RATING ───────────────────────────────────────────────────────────────────────────────
//
// A finding names, once, what each input the framework rates rests on: its value, the items of the concern it rests on,
// and one line on what they show. The tool holds the form of three ruled calls to those grounds in the decision's own
// turn (design's tests, ruled-text.md); whether a ground shows what its value needs is the review's, which reads the
// grounds first. Nothing here reads the words of a ground.
export const GROUND_POSITIONS = Object.freeze(["whole", "begins", "part", "later", "none"]);
// The order's own statements about an owner (its matter frame and the facts stated in it) are evidence the client gave: a
// ground of any concern may cite them by this one id. The review reads them against the order.
export const ORDER_ITEM = "order";
const sameWord = (a, b) => String(a ?? "").trim().replace(/\s+/g, " ").toLowerCase() === String(b ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const valueAt = (values, v) => values.findIndex((x) => sameWord(x, v));

/**
 * What a finding's grounds lack, [] when nothing: an entry per input the framework rates, a value among its values, items
 * this concern holds and not only checks that gave no answer, and, for a level resting on a registration or a group, its
 * position, whether it covers the same goods, the ruled read at `whole` or `begins` for the same goods, and the fact
 * specific to the right where the level is below it. `rating.inputs` are the framework's ({ label, values, ordered }); an
 * ordered input is a level, its values running from the lowest to the highest. `rating.heldChecks(c)` gives the concern's
 * held checks with their ids. Without inputs nothing is owed: a framework that rates no input is rated by its band alone.
 *
 * WHAT A GROUND MAY CITE IS WHAT THE DECISION HOLDS IN THE SAME SUBMISSION. Its own items as they stand after this call's
 * splits; under `joined`, the pages and records its join takes in, named as `join.weighs` names them ({ key, item }),
 * kept as the copies this concern holds once the join stands; its held checks, answered in this session or earlier, its
 * join's concerns' among them; and `order`.
 * A copy of a concern this decision releases leaves with it, so a ground cannot rest on it. A ground is a citation and
 * nothing more: it answers no item under `join.weighs`, and takes no item out of `for`, `against` or `neither`. PURE.
 */
export function groundsProblems(concern, d, rating = null, record = null) {
  const inputs = Array.isArray(rating?.inputs) ? rating.inputs : [];
  if (d?.outcome !== "finding" || !inputs.length) return [];
  const p = [];
  const grounds = Array.isArray(d.grounds) ? d.grounds.filter((g) => g && typeof g === "object") : [];
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  const held = new Map((rating.heldChecks?.(concern, groundConcerns(byKey, concern, d)) ?? []).map((h) => [h.id, h]));
  const released = new Set(heldJoinsReleased(concern, d));
  const leaving = new Set([...concern.evidence.pages, ...concern.evidence.records].filter((x) => released.has(x.joinedFrom)).map((x) => x.id));
  const own = new Set([...idsOf(concern), ORDER_ITEM].filter((id) => !leaving.has(id)));
  const taken = answeredKeys(byKey, concern, d);
  const records = new Set(concern.evidence.records.map((r) => r.id)), groups = new Set(concern.evidence.groups.map((g) => g.id));
  // Every input with no entry is named in one answer, so the decision is sent back once for them.
  const missing = inputs.filter((input) => !grounds.some((x) => sameWord(x.input, input.label)));
  if (missing.length) p.push(`\`grounds\` has no entry for ${missing.map((i) => i.label).join(", ")}: give ${missing.length > 1 ? "for each " : ""}its value, the ids of the items it rests on, and one line on what they show`);
  for (const input of inputs) {
    const g = grounds.find((x) => sameWord(x.input, input.label));
    if (!g) continue;
    if (valueAt(input.values, g.value) < 0) p.push(`${input.label} has no value "${g.value ?? ""}": give one of ${input.values.join(", ")}`);
    const items = groundItems(g);
    const holds = (x) => (x.key !== undefined ? taken.has(x.key) && Boolean(itemOf(byKey.get(x.key), x.item)) : own.has(x.id) || held.has(x.id));
    for (const x of items.filter((y) => !holds(y))) p.push(`the ${input.label} entry cites ${itemName(x)}, which this concern does not hold: cite its own pages, records, groups, flags or held checks, the pages and records its join takes in (named as in \`join.weighs\`, under \`joined\`), or the order's statements about an owner (\`order\`); a fact in another concern's record is named in \`shows\` or \`specific\``);
    // A held check that gave no answer may be listed, and counts as no item.
    if (!items.some((x) => holds(x) && (x.key !== undefined || own.has(x.id) || held.get(x.id)?.answered))) {
      p.push(`the ${input.label} entry rests on no item: give the ids of this concern's items its value rests on. A check that gave no answer shows nothing about the owner: rest the value on what the concern holds`);
    }
    if (!input.ordered) continue;
    // A LEVEL ON A LIVE REGISTRATION, its own or one its join takes in, or on a group, through the live registration that
    // sets its band. What kind of filing a record is comes from the record itself (`rating.filing`), never from the
    // concern record alone: a record split out of a group carries no status there. A page, an application or a record that
    // is not live is weighed under the ordinary rules, and gives none of the fields below (design's scope).
    const cited = items.filter(holds).map((x) => citedFiling(x, concern, byKey)).filter(Boolean);
    const kindOf = (r) => (r.kind === "page" ? "page" : rating?.filing ? rating.filing(r.uri, r.status).kind : (isLiveRecord({ status: r.status }) ? filingKind(r.status) : "not-live"));
    const live = cited.filter((r) => r.kind === "record" && isLiveRegistration(kindOf(r)));
    const registration = live[0] ?? null;
    // A group rests the level on a live registration only when one of its filings is one. Without the run's records to
    // read, a group is taken to hold one, as before.
    const groupHasLive = (x) => !rating?.filing || ((concern.evidence.groups.find((y) => y.id === x.id)?.recordIds) ?? []).some((u) => isLiveRegistration(rating.filing(u, null).kind));
    const citedGroups = registration ? [] : items.filter((x) => x.key === undefined && groups.has(x.id));
    const group = citedGroups.find(groupHasLive) ?? null;
    if (!registration && !group) {
      const given = RULED_FIELDS.filter((k) => g[k] != null && !(Array.isArray(g[k]) && !g[k].length));
      if (given.length) {
        const what = [...cited.map((r) => `${r.label}: ${KIND_SAID[kindOf(r)] ?? "not live"}`), ...citedGroups.map((x) => `${x.id}: a group with no live registration`)];
        p.push(`the ${input.label} entry gives ${given.map((k) => `\`${k}\``).join(", ")} for a level that rests on no live registration (${what.join(", ")}). Weigh it under the ordinary rules, and give none of these`);
      }
      continue;
    }
    const position = g.position == null ? "" : String(g.position).trim().toLowerCase();
    if (!position || typeof g.sameGoods !== "boolean") {
      p.push(registration ? `the level rests on registration ${registration.label}: give \`position\`, its position in the title that sets the band (\`ruled-text.md\`), and \`sameGoods\``
        : `the level rests on group ${group.id}: give \`position\`, the position in the title of the filing that sets its band (\`ruled-text.md\`), and \`sameGoods\``);
      continue;
    }
    if (!GROUND_POSITIONS.includes(position)) { p.push(`\`position\` "${g.position}" is not one of ${GROUND_POSITIONS.join(", ")}`); continue; }
    // THE TERM OF EACH, QUOTED, wherever \`sameGoods\` is given: for each live registration the level cites, and for a group
    // the one that sets its band, the term nearest the offer, found in that filing's own goods (termsProblems).
    p.push(...termsProblems(input, g, d, live, group ? concern.evidence.groups.find((x) => x.id === group.id) : null, rating, concern));
    if (!["whole", "begins"].includes(position) || g.sameGoods !== true) continue;
    if (g.ruled == null || !String(g.ruled).trim()) {
      p.push(`the level rests on a registration at \`${position}\` for the same goods: give \`ruled\`, the value of the framework's read that the owner is likely to win`);
      continue;
    }
    const ruled = valueAt(input.values, g.ruled), at = valueAt(input.values, g.value);
    if (ruled < 0) { p.push(`${input.label} has no value "${g.ruled}": give one of ${input.values.join(", ")}`); continue; }
    if (at >= 0 && at < ruled && !String(g.specific ?? "").trim()) {
      p.push(`the level ${input.values[at]} is below ${input.values[ruled]}, the framework's read that the owner is likely to win, for a registration at \`${position}\` for the same goods: name under \`specific\` the fact specific to that right that explains it, or give the level those rules give`);
    }
  }
  return p;
}
// The fields a level gives only where it rests on a live registration, or a group through one (design's scope).
const RULED_FIELDS = ["position", "sameGoods", "ruled", "specific", "terms"];
const KIND_SAID = { page: "a page", application: "an application", "not-live": "not live" };
/** A cited page or record, with what the grounds check reads of it: its label as the level cites it, its uri and the status the concern record carries. PURE. */
function citedFiling(x, concern, byKey) {
  if (x.key !== undefined) {
    const kind = KIND_OF(x.item), orig = itemOf(byKey.get(x.key), x.item);
    if (!orig) return null;
    return kind === "records" ? { kind: "record", label: `${x.item} of ${x.key}`, ids: [x.item, orig.uri], uri: orig.uri, status: orig.status } : kind === "pages" ? { kind: "page", label: `${x.item} of ${x.key}` } : null;
  }
  const r = concern.evidence.records.find((e) => e.id === x.id);
  if (r) return { kind: "record", label: r.id, ids: [r.id, r.uri], uri: r.uri, status: r.status };
  return concern.evidence.pages.some((e) => e.id === x.id) ? { kind: "page", label: x.id } : null;
}
const sameRecord = (a, b) => { const k = (u) => normalizeRecordUri(u) || String(u ?? "").trim().toLowerCase(); return Boolean(String(a ?? "").trim()) && k(a) === k(b); };
/** The terms a part or a level gives, as entries ({ record, term }). PURE. */
export const termEntries = (xs) => (Array.isArray(xs) ? xs : []).filter((t) => t && typeof t === "object").map((t) => ({ record: String(t.record ?? "").trim(), term: String(t.term ?? "") }));
/** Whether the run holds a filing's goods in the ordered classes for a term to be quoted from, or the decision named them not read. PURE given `rating`. */
const termOwed = (r, d, rating) => {
  const f = rating?.filing?.(r.uri, r.status);
  if (f && (!f.held || !f.listed)) return false;
  const open = new Set((Array.isArray(d?.open) ? d.open : []).flatMap((o) => (Array.isArray(o?.items) ? o.items : [])).map(String));
  return !(r.ids ?? [r.label]).some((id) => open.has(String(id)));
};
/**
 * WHAT A LEVEL'S TERMS LACK, [] when nothing: for each live registration it cites, and for a group the live registration
 * that sets its band, a term found in that filing's own goods (held-records.mjs `quoteFound`); and no term for a record
 * the level does not cite. A filing whose goods in the ordered classes the run does not hold takes no term. Form only: it
 * never reads whether the offer falls within the term. Without `rating.filing` (no run to read), nothing is owed. PURE
 * given `rating`.
 */
export function termsProblems(input, g, d, live, group, rating, concern) {
  if (!rating?.filing) return [];
  const p = [], terms = termEntries(g.terms);
  const textsOf = (r) => rating.filing(r.uri, r.status).texts ?? { statements: [], limits: [] };
  const elsewhere = (term, r) => (concern?.evidence?.records ?? []).filter((x) => x.uri && !sameRecord(x.uri, r.uri)).find((x) => quoteFound(term, rating.filing(x.uri, x.status).texts ?? { statements: [], limits: [] }))?.id ?? null;
  const used = new Set();
  for (const r of live) {
    const t = terms.find((x) => r.ids.some((id) => x.record === id || sameRecord(x.record, id)));
    if (t) used.add(t);
    if (!termOwed(r, d, rating)) continue;
    if (!t || !t.term.trim()) { p.push(TERM_OWED(input.label, r.label)); continue; }
    if (!quoteFound(t.term, textsOf(r))) p.push(TERM_NOT_IN_FILING(r.label, elsewhere(t.term, r)));
  }
  if (group) {
    const members = (group.recordIds ?? []).map((u) => ({ kind: "record", label: u, ids: [u], uri: u, status: null }));
    const t = terms.find((x) => members.some((m) => sameRecord(x.record, m.uri)));
    if (t) used.add(t);
    const m = t ? members.find((x) => sameRecord(t.record, x.uri)) : null;
    const anyOwed = members.some((x) => termOwed(x, d, rating) && isLiveRegistration(rating.filing(x.uri, null).kind));
    if (!t || !t.term.trim()) { if (anyOwed) p.push(TERM_OWED(input.label, `${group.id}'s registration that sets its band`)); }
    else if (!isLiveRegistration(rating.filing(m.uri, null).kind)) p.push(`the ${input.label} entry gives \`terms\` for a level that rests on no live registration (${m.label}: ${KIND_SAID[rating.filing(m.uri, null).kind] ?? "not live"}). Weigh it under the ordinary rules, and give none of these`);
    else if (termOwed(m, d, rating) && !quoteFound(t.term, textsOf(m))) p.push(TERM_NOT_IN_FILING(m.label, null));
  }
  for (const t of terms) if (!used.has(t)) p.push(TERM_NOT_CITED(t.record || "no record", input.label));
  return p;
}
export const TERM_OWED = (label, id) => `the ${label} entry rests on registration ${id} and \`terms\` gives no term for it: quote the term of its goods nearest the client's offer, as the record holds it, with any limitation the term carries`;
export const TERM_NOT_IN_FILING = (id, other) => `the term given for ${id} is not in that registration's goods as this run holds them${other ? `; it is in the goods of ${other}` : ""}: quote ${id}'s own term, as its record holds it`;
export const TERM_NOT_CITED = (id, label) => `\`terms\` gives a term for ${id}, which the ${label} entry does not cite: cite it under \`items\`, or give no term for it`;
/** A ground's items: the ids under `items` ({ id }), and under `joined` the items its join takes in ({ key, item }), named as `join.weighs` names them. PURE. */
const groundItems = (g) => [...(Array.isArray(g?.items) ? g.items : []), ...(Array.isArray(g?.joined) ? g.joined : [])].flatMap((x) => (x && typeof x === "object"
  ? weighsItems(x).map((item) => ({ key: String(x.key ?? "").trim(), item }))
  : [{ id: String(x ?? "").trim() }]));
/** The concerns whose checks a decision on `concern` holds beside its own: those its join takes in, and those it still holds from an earlier join. PURE. */
function groundConcerns(byKey, concern, d) {
  const released = new Set(heldJoinsReleased(concern, d));
  const keys = new Set([...answeredKeys(byKey, concern, d), ...[...heldJoinedKeys(concern)].filter((k) => !released.has(k))]);
  return [...keys].map((k) => byKey.get(k)).filter(Boolean);
}
const itemName = (x) => (x.key !== undefined ? `${x.item || "no item"} of ${x.key || "no concern"}` : x.id || "no id");

/**
 * The grounds as the record keeps them, once the decision stands: an item its join took in becomes the copy this concern
 * now holds, and each held check it cites keeps what it was (whose owner, answered or not), so the grounds read the same
 * after the run's checks change. MUTATES nothing; returns the grounds. PURE given `checks`.
 */
function groundsAsKept(c, grounds, byKey, checks) {
  return grounds.filter((g) => g && typeof g === "object").map((g) => {
    const items = groundItems(g).map((x) => (x.key !== undefined ? copyOf(c, x.key, byKey.get(x.key), x.item)?.id ?? itemName(x) : x.id));
    const cited = items.map((id) => checks.get(id)).filter(Boolean).map((h) => ({ id: h.id, owner: h.owner ?? null, answered: Boolean(h.answered) }));
    const { joined: _joined, ...kept } = g;
    return { ...kept, items, ...(cited.length ? { checks: cited } : {}) };
  });
}

/** One finding's grounds as the decision, the writer and the review read them, ahead of its reasons. PURE. */
export const groundsLines = (d, indent = "    ") => (Array.isArray(d?.grounds) ? d.grounds : []).filter((g) => g && typeof g === "object").map((g) => {
  const check = new Map((Array.isArray(g.checks) ? g.checks : []).map((h) => [h.id, h]));
  const items = (Array.isArray(g.items) ? g.items : []).map((id) => (check.has(id) ? `${id} (owner check on ${line(check.get(id).owner)}, ${check.get(id).answered ? "answered" : "no answer"})` : line(id)));
  return `${indent}ground: ${line(g.input)} ${line(g.value)} — ${items.join(", ") || "no item"}${String(g.shows ?? "").trim() ? ` — ${line(g.shows)}` : ""}` +
    `${g.position != null ? `; position ${line(g.position)}${g.sameGoods === true ? ", the same goods" : g.sameGoods === false ? ", other goods" : ""}` : ""}` +
    `${g.ruled != null ? `; ruled ${line(g.ruled)}` : ""}${String(g.specific ?? "").trim() ? `; specific: ${line(g.specific)}` : ""}` +
    `${termEntries(g.terms).length ? `; terms: ${termEntries(g.terms).map((t) => `${line(t.record)} "${line(t.term)}"`).join(", ")}` : ""}`;
});

/**
 * What a concern's register groups still owe before the concern is answered, [] when nothing: in (b), the records whose
 * whole goods are to be read; in the other-script set, the lines to be compared. `reading` carries the decision's own
 * reads (concern-record-run.mjs `decisionReading`); without it nothing is owed, so a record built in a test reads as read.
 * PURE given `reading`.
 */
export function groupReadingOwed(c, reading = null, d = null) {
  if (!reading) return [];
  const out = [];
  // A record the run holds no body of cannot be opened: the decision names it under `open`, as goods not read, and is
  // then decided on what is held. Named there, it is owed nothing more; not named, it is owed by name.
  const namedOpen = namedUnderOpen(d);
  for (const g of c?.evidence?.groups ?? []) {
    const unavailable = new Set(reading.unavailableGoods?.(g) ?? []);
    const goods = (reading.unreadGoods?.(g) ?? []).filter((id) => !(unavailable.has(id) && namedOpen.has(String(id))));
    const untried = goods.filter((id) => !unavailable.has(id)), unopenable = goods.filter((id) => unavailable.has(id));
    const said = (id) => withPartRead(id, reading);
    if (untried.length) out.push({ id: g.id, groupId: g.groupId, kind: "goods", owed: g.goodsToRead.length, unread: untried.map(said) });
    if (unopenable.length) out.push({ id: g.id, groupId: g.groupId, kind: "unopenable", owed: g.goodsToRead.length, unread: unopenable });
    const lines = g.group === "other_script" ? (reading.unreadLines?.(g) ?? []) : [];
    if (lines.length) out.push({ id: g.id, groupId: g.groupId, kind: "lines", owed: g.lineKeys.length, unread: lines });
  }
  return out;
}

/**
 * A DECISION READS WHAT IT HOLDS. What a concern's own register records still owe before it is answered, [] when nothing:
 * each live record it holds, a copy a join brought included, whose goods in the ordered classes the decision has not
 * read whole (concern-record-run.mjs `decisionReading`). A lapsed filing is no right, and owes nothing. A record the run
 * holds no body of is named under `open`, as goods not read, as a group's is, and is then decided on what is held.
 * Without `reading` nothing is owed. PURE given `reading`.
 */
export function recordReadingOwed(c, reading = null, d = null, { byUri = false } = {}) {
  if (!reading?.unreadRecords) return [];
  const live = (c?.evidence?.records ?? []).filter((r) => r?.uri && isLiveRecord({ status: r.status }));
  if (!live.length) return [];
  const namedOpen = namedUnderOpen(d);
  const uris = live.map((r) => r.uri);
  const unread = new Set(reading.unreadRecords(uris)), unavailable = new Set(reading.unavailableRecords?.(uris) ?? []);
  // A join's records are named by uri: the joining decision's own ids are not theirs.
  const owed = live.filter((r) => unread.has(r.uri) && !(unavailable.has(r.uri) && ((!byUri && namedOpen.has(String(r.id))) || namedOpen.has(String(r.uri)))));
  const label = (r) => `${r.id} ${withPartRead(r.uri, reading)}`;
  const untried = owed.filter((r) => !unavailable.has(r.uri)), unopenable = owed.filter((r) => unavailable.has(r.uri));
  const out = [];
  if (untried.length) out.push({ kind: "records", owed: live.length, unread: untried.map(label), ids: untried.map((r) => r.id) });
  if (unopenable.length) out.push({ kind: "records-unopenable", owed: live.length, unread: unopenable.map((r) => `${r.id} ${r.uri}`), ids: unopenable.map((r) => r.id) });
  return out;
}
const namedUnderOpen = (d) => new Set((Array.isArray(d?.open) ? d.open : []).flatMap((o) => (Array.isArray(o?.items) ? o.items : [])).map(String));
// A record whose goods reached the decision in part is named with what did, so the step reads only the rest.
const withPartRead = (id, reading) => { const part = reading?.partRead?.(id); return part ? `${id} (${part})` : String(id); };
const listed = (xs) => `${xs.slice(0, 5).join(", ")}${xs.length > 5 ? ", …" : ""}`;
const owedText = (o) => o.kind === "goods"
  ? `${o.groupId}: ${o.unread.length} of the ${o.owed} records whose whole goods its lines do not show have not had their goods in the ordered classes read — read them with band_record {"record_ids": [the record ids], "goods": true} before answering the group; goods that come in parts are read alone, every part (${listed(o.unread)})`
  : o.kind === "unopenable"
  ? `${o.groupId}: ${o.unread.length} record(s) whose whole goods are owed have no record body in this run, so band_record cannot open them — name each under \`open\` ({"what": "goods not read", "items": [the record ids]}) and decide on what is held (${listed(o.unread)})`
  : o.kind === "records"
  ? `${o.unread.length} of the ${o.owed} live register records this concern holds have not had their goods in the ordered classes read — read them with band_record {"record_ids": [their uris], "goods": true} before deciding; goods that come in parts are read alone, every part (${o.unread.join(", ")})`
  : o.kind === "records-unopenable"
  ? `${o.unread.length} of the live register records this concern holds have no record body in this run, so band_record cannot read their goods — name each under \`open\` by its uri ({"what": "goods not read", "items": [their uris]}) and decide on what is held (${o.unread.join(", ")})`
  : `${o.groupId}: ${o.unread.length} of its ${o.owed} lines were never shown to this step — compare each line's mark before answering the set, reading it with band_shape or band_lookup (${listed(o.unread)})`;

/**
 * The problems with one decision on one concern, [] when it stands. Mechanical only: whether it is complete,
 * cites what the concern holds, answers by name every record the register kept apart, has read what its groups owe,
 * and rests no absence on a search that never ran. PURE given `reading` (see groupReadingOwed).
 */
export function decisionProblems(record, concern, d, reading = null, rating = null) {
  const scale = record?.scale ?? [];
  const p = [];
  if (!d || typeof d !== "object") return ["no decision"];
  if (!OUTCOMES.includes(d.outcome)) p.push(`outcome must be one of ${OUTCOMES.join(", ")}`);
  if (d.outcome === "finding") {
    if (!d.band) p.push("a finding needs its band");
    else if (!scale.includes(d.band)) p.push(`band "${d.band}" is not a band of this run's scale`);
  }
  if (!d.changesAdvice || typeof d.changesAdvice.value !== "boolean" || !String(d.changesAdvice.why ?? "").trim()) {
    p.push("changesAdvice needs yes or no and one line why");
  }
  // The decision in words: the writer explains it from these, and the review checks them.
  if (typeof d.reasons !== "string" || !d.reasons.trim()) p.push("reasons: the decision in words, with the reasons on both sides");
  const ids = idsOf(concern);
  const forIds = Array.isArray(d.for) ? d.for : [];
  if (!forIds.length && d.outcome === "finding") p.push("a finding cites the evidence it rests on in `for`");
  for (const id of forIds) if (!ids.has(id)) p.push(`\`for\` cites ${id}, which this concern does not hold`);
  // The other side may cite the concern's own evidence (a page read the other way) or its contrary items. Of
  // these, the concern's own evidence, its own flags and its own contrary items are this concern's; a
  // run-wide flag or contrary item (a crowd or a genre stated once for the run) is not.
  const contraryById = new Map(concern.contrary.map((x) => [x.id, x]));
  const flagById = new Map(concern.flags.map((f) => [f.id, f]));
  const against = Array.isArray(d.against) ? d.against : [];
  for (const id of against) if (!contraryById.has(id) && !ids.has(id)) p.push(`\`against\` cites ${id}, which this concern does not hold`);
  const ownItem = (id) => (contraryById.has(id) ? contraryById.get(id).scope === "concern"
    : flagById.has(id) ? flagById.get(id).scope === "concern" : ids.has(id));
  const stated = concern.riskSignal?.band ?? null;
  const below = d.outcome === "finding" && stated && scale.includes(stated) && scale.includes(d.band)
    && bandIndex(scale, d.band) < bandIndex(scale, stated);
  const setAsideFlagged = d.outcome === "set-aside" && flaggedByReader(concern);
  if ((setAsideFlagged || below) && !against.some(ownItem)) {
    p.push(setAsideFlagged
      ? "a set-aside of a concern the web notes flagged cites at least one item of the other side that is this concern's own"
      : `a band below ${stated} cites at least one item of the other side that is this concern's own`);
  }
  // A record the register kept out of every group ((a), a floor whose goods are unknown, a line kept line by line) is
  // answered by name: cited for or against, whatever the outcome, so no such filing is carried silently by its owner.
  const cited = new Set([...forIds, ...against]);
  for (const r of keptApartRecords(concern)) {
    if (r.joinedFrom) continue;   // a copy a join brought is answered under join.weighs, and weighed there (joinAnswerProblems)
    if (!cited.has(r.id)) p.push(`${r.id} (${r.uri}) was kept apart by the register (${r.why}): cite it in \`for\` or \`against\``);
  }
  // A group is answered once its owed reading is done, and a concern once the goods of the records it holds are read; a
  // join that takes a group or a concern's records in owes the same. In a run decided in sessions, what counts is what
  // this decision's own session read (concern-record-run.mjs `decisionReading`).
  const own = reading?.for ? reading.for(concern.concernKey) : reading;
  for (const o of [...groupReadingOwed(concern, own, d), ...recordReadingOwed(concern, own, d)]) p.push(owedText(o));
  for (const k of d.join?.keys ?? []) {
    const other = (record?.concerns ?? []).find((c) => c.concernKey === k);
    if (!other || other === concern) continue;
    // The joining decision's `open` counts for the group it takes in, as it does for a group decided on its own.
    for (const o of groupReadingOwed(other, own, d)) p.push(`join takes in ${owedText(o)}`);
    for (const o of recordReadingOwed(other, own, d, { byUri: true })) p.push(`join takes in ${k}: ${owedText(o)}`);
  }
  // A finding names the grounds of each input the framework rates, and the ruled calls are held to them.
  p.push(...groundsProblems(concern, d, rating, record));
  const coverage = new Map(concern.coverage.map((k) => [k.id, k]));
  for (const id of Array.isArray(d.reliesOnAbsence) ? d.reliesOnAbsence : []) {
    const k = coverage.get(id);
    if (!k) p.push(`reliesOnAbsence cites ${id}, which is not this concern's coverage`);
    else if (k.status !== "searched-negative") p.push(`reliesOnAbsence cites ${id}, which is ${k.status}, not a negative search`);
  }
  if (d.join) {
    if (!String(d.join.reason ?? "").trim()) p.push("a join states its reason");
    const keys = new Set(record.concerns.map((c) => c.concernKey));
    for (const k of d.join.keys ?? []) if (!keys.has(k)) p.push(`join names ${k}, which is not a concern of this run`);
    // ONE ANSWER COVERS EACH GROUP. A group joined into another concern, or a concern joined into a group, would leave the
    // group's filings answered by something that is not the group's answer; an exception leaves a group by `split`.
    if (isGroupKey(concern.concernKey) && (d.join.keys ?? []).length) p.push("a register group's answer covers the group alone: join nothing into it, and take an exception out with `split`");
    for (const k of d.join.keys ?? []) if (isGroupKey(k)) p.push(`join names ${k}, a register group, which keeps its own answer`);
    for (const x of joinGroundProblems(record, d.join)) p.push(x);
  }
  for (const x of joinAnswerProblems(record, concern, d)) p.push(x);
  return p;
}

// ── A JOIN NAMES, FOR EACH CONCERN IT TAKES IN, THE ITEM THAT SHOWS IT BELONGS ─────────────────────────────────────────
//
// A join is made where the evidence shows one owner or one business. On saved runs a third of the joins rested on no
// such item: other people's pages about a product, different businesses raising the same question, knowledge the
// record does not hold. A join now names, under `shows`, for each concern it takes in, an item of THAT concern and the
// one of three grounds it shows: the same owner on the register (a register record), the same business on a ruled
// ground (a page or a record), or the same listing or page (a page). Code checks that the item is the joined concern's
// and that the ground is one of the three and fits the item; whether the item shows it is the review's to read, as it
// reads every reason. A concern with no such item is not joined: it is decided on its own.
export const JOIN_GROUNDS = { "same-owner-on-register": ["records"], "same-business": ["pages", "records"], "same-listing": ["pages"] };
const ITEM_KIND = { p: "pages", r: "records", g: "groups" };
export function joinGroundProblems(record, join) {
  const out = [];
  const shows = Array.isArray(join?.shows) ? join.shows : [];
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  for (const k of new Set(Array.isArray(join?.keys) ? join.keys : [])) {
    const other = byKey.get(k);
    if (!other || isGroupKey(k)) continue;   // refused above, by name
    const named = shows.filter((x) => x?.key === k);
    if (!named.length) { out.push(JOIN_NO_ITEM(k)); continue; }
    for (const x of named) {
      const item = String(x?.item ?? "").trim(), ground = String(x?.ground ?? "").trim();
      const kind = ITEM_KIND[item[0]];
      const held = kind && (other.evidence?.[kind] ?? []).some((e) => e?.id === item);
      if (!held) { out.push(JOIN_ITEM_NOT_HELD(k, item)); continue; }
      if (!JOIN_GROUNDS[ground]) { out.push(JOIN_GROUND_UNKNOWN(k, ground)); continue; }
      if (!JOIN_GROUNDS[ground].includes(kind)) out.push(JOIN_GROUND_MISFIT(k, item, ground));
    }
  }
  for (const x of shows) if (x?.key && !(join.keys ?? []).includes(x.key)) out.push(JOIN_SHOWS_UNJOINED(x.key));
  return out;
}

// ── EVERY JOINED SOURCE IS ANSWERED ────────────────────────────────────────────────────────────────────────────────
//
// A decision's `for` and `against` can name only items its concern holds, and a join's items reach the concern only once
// the join is applied, so a decision that joins could never cite what it joined. A source that bears on neither side is a
// valid result, but the absence of a citation does not show the decision reached it. So the decision on a concern answers
// every page and record of each concern joined into it, those this join takes in and those an earlier join brought, once,
// under `join.weighs`, by the joined concern's own ids: for (the risk rests on it), against (it is on the other side),
// both, or neither with the reason it bears on neither side. Several items of one concern may share an entry, and so one
// reason. A copy the decision cites by its own id in `for` or `against` is answered by that citation. Every item without an
// answer is named in one refusal. A for, against or both item is cited as its copy; a neither item is kept with its
// reason and is never cited or counted as weighed. Each decision answers for itself: one sent again replaces the earlier
// decision whole, so it inherits no answer and no citation.
export const WEIGHS_ANSWERS = ["for", "against", "both", "neither"];
const KIND_OF = (id) => ({ p: "pages", r: "records" })[String(id ?? "")[0]] ?? null;
const itemOf = (c, id) => { const kind = KIND_OF(id); return kind ? (c?.evidence?.[kind] ?? []).find((e) => e?.id === id) ?? null : null; };
const weighsItems = (w) => (Array.isArray(w?.items) ? w.items : w?.item !== undefined ? [w.item] : []).map((x) => String(x ?? "").trim());
/** The copy a concern holds of item `id` of joined concern `other` (key `k`); a copy saved before copies kept their id is found by its address. PURE. */
function copyOf(host, k, other, id) {
  const kind = KIND_OF(id), orig = itemOf(other, id);
  if (!kind || !orig) return null;
  const ref = (x) => (kind === "pages" ? x?.url : x?.uri) ?? null;
  return (host?.evidence?.[kind] ?? []).find((x) => x.joinedFrom === k && (x.joinedId ? x.joinedId === id : ref(x) !== null && ref(x) === ref(orig))) ?? null;
}
const heldJoinedKeys = (c) => new Set([...(c?.evidence?.pages ?? []), ...(c?.evidence?.records ?? [])].map((x) => x.joinedFrom).filter(Boolean));
/**
 * The concerns whose sources `d`, a decision on `concern`, answers: those its join names, taken in now or held from an
 * earlier join. A concern held from an earlier join that the decision no longer names is not answered: it leaves this
 * concern with its copies when the decision is applied, to be decided on its own (heldJoinsReleased). PURE.
 */
function answeredKeys(byKey, concern, d) {
  const out = new Set();
  for (const k of Array.isArray(d?.join?.keys) ? d.join.keys : []) if (byKey.has(k) && k !== concern.concernKey && !isGroupKey(k)) out.add(k);
  return out;
}
/** The concerns `concern` holds from an earlier join that `d`, a decision sent again on it, no longer names. PURE. */
export function heldJoinsReleased(concern, d) {
  const named = new Set(Array.isArray(d?.join?.keys) ? d.join.keys : []);
  return [...heldJoinedKeys(concern)].filter((k) => !named.has(k));
}
export function joinAnswerProblems(record, concern, d) {
  if (!concern || !d || d.outcome === "joined") return [];
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  const keys = answeredKeys(byKey, concern, d);
  const out = [], answered = new Map();   // `${k}\u0000${item}` -> answer
  for (const w of Array.isArray(d.join?.weighs) ? d.join.weighs : []) {
    const k = w?.key, items = weighsItems(w), side = String(w?.side ?? "").trim();
    if (!keys.has(k)) { out.push(JOIN_WEIGHS_UNJOINED(k)); continue; }
    if (!WEIGHS_ANSWERS.includes(side)) { out.push(JOIN_WEIGHS_SIDE(k, items.join(", ") || "no item", side)); continue; }
    if (side === "neither" && !String(w?.reason ?? "").trim()) out.push(JOIN_WEIGHS_NO_REASON(k, items.join(", ") || "no item"));
    if (!items.length) out.push(JOIN_WEIGHS_NOT_HELD(k, ""));
    for (const item of items) {
      if (!itemOf(byKey.get(k), item)) { out.push(JOIN_WEIGHS_NOT_HELD(k, item)); continue; }
      const at = `${k}\u0000${item}`;
      if (answered.has(at)) out.push(JOIN_WEIGHS_TWICE(k, item)); else answered.set(at, side);
    }
  }
  // A copy cited by this concern's own id is answered by the citation; named neither as well, it is answered twice.
  const cited = new Set([...(Array.isArray(d.for) ? d.for : []), ...(Array.isArray(d.against) ? d.against : [])]);
  // A copy of a concern this decision releases leaves with it, so no citation may rest on one.
  for (const k of heldJoinsReleased(concern, d)) {
    for (const x of [...(concern.evidence?.pages ?? []), ...(concern.evidence?.records ?? [])]) if (x.joinedFrom === k && cited.has(x.id)) out.push(JOIN_RELEASED_CITED(k, x.id));
  }
  for (const k of keys) {
    const other = byKey.get(k);
    const items = [...(other?.evidence?.pages ?? []), ...(other?.evidence?.records ?? [])].map((x) => x.id);
    const missing = [];
    for (const item of items) {
      const at = `${k}\u0000${item}`, copy = copyOf(concern, k, other, item);
      if (copy && cited.has(copy.id)) { if (answered.get(at) === "neither") out.push(JOIN_WEIGHS_TWICE(k, item)); continue; }
      // A floor is weighed, for, against or both, or its concern stays its own: never answered neither, never left silent.
      if (KIND_OF(item) === "records" && isFloorRecord(record, itemOf(other, item))) {
        if (answered.get(at) === "neither") { out.push(JOIN_WEIGHS_FLOOR_NEITHER(k, item)); continue; }
        if (!answered.has(at)) { out.push(JOIN_WEIGHS_FLOOR_UNANSWERED(k, item)); continue; }
      }
      if (!answered.has(at)) missing.push(item);
    }
    if (missing.length) out.push(JOIN_WEIGHS_UNANSWERED(k, missing.length, missing.join(", ")));
  }
  return out;
}
export const JOIN_WEIGHS_UNJOINED = (k) => `join.weighs names ${k}, which this join does not take in`;
export const JOIN_WEIGHS_NOT_HELD = (k, item) => `join.weighs names ${item || "no item"} for ${k}, which is not a page or record of ${k}`;
export const JOIN_WEIGHS_SIDE = (k, item, side) => `join.weighs gives ${side || "no answer"} for ${item} of ${k}: the answer is for, against, both or neither`;
export const JOIN_WEIGHS_UNANSWERED = (k, n, list) => `join takes in ${k}, and ${n} of its item(s) have no answer under \`weighs\`: ${list}. Answer each for, against, both, or neither with its reason; where one would change the advice on its own, leave ${k} unjoined and decide it apart`;
export const JOIN_WEIGHS_NO_REASON = (k, item) => `join.weighs gives neither for ${item} of ${k} with no reason: say in one line why it bears on neither side`;
export const JOIN_WEIGHS_FLOOR_NEITHER = (k, item) => `join.weighs answers ${item} of ${k} neither, but it is a floor, a live identical or near-identical record in an ordered or added class: weigh it for, against or both, or leave ${k} unjoined and decide it on its own`;
export const JOIN_WEIGHS_FLOOR_UNANSWERED = (k, item) => `join takes in ${k}, and its ${item} has no answer under \`weighs\`; it is a floor, a live identical or near-identical record in an ordered or added class: weigh it for, against or both, or leave ${k} unjoined and decide it on its own`;
export const JOIN_RELEASE_REFUSED = (k, host) => `${k} is joined into ${host}, and the decision on ${host} that would release it was refused in this call: ${k} stays joined, and this decision is not taken. Send ${host}'s decision again, corrected, with this one`;
export const JOIN_RELEASED_CITED = (k, id) => `${id} came from ${k}, which this decision's join no longer names, so ${k} leaves this concern to be decided on its own: name ${k} in the join and answer its items, or cite nothing of it and decide ${k} on its own`;
export const JOIN_WEIGHS_TWICE = (k, item) => `join.weighs answers ${item} of ${k} more than once: give it one answer, for, against, both or neither`;

/**
 * How a concern's decision treats each page and record the concern holds, its own and those a join brought: cited `for`,
 * cited `against`, or `attached` — held by the concern and cited neither way. Only a citation in `for` or `against` is an
 * assessment; a source the decision names only in its reasons, or that a join brought and the decision does not cite, is
 * attached. A joined concern holds nothing of its own here: its sources are its host's. PURE.
 */
export function sourceStanding(concern, record = null) {
  const d = concern?.decision ?? null;
  // What the join showed for each concern it took in (applyDecisions keeps it on the joined concern), when the record is given.
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  const groundsOf = (k) => [...new Set((byKey.get(k)?.decision?.shows ?? []).map((x) => x.ground))];
  if (!d || d.outcome === "joined") return [];
  const pro = new Set(Array.isArray(d.for) ? d.for : []), con = new Set(Array.isArray(d.against) ? d.against : []);
  const none = new Map((Array.isArray(d.neither) ? d.neither : []).flatMap((n) => (n.ids ?? []).map((id) => [id, n.reason])));
  const out = [];
  for (const [kind, list] of [["page", concern.evidence?.pages ?? []], ["record", concern.evidence?.records ?? []]]) {
    for (const x of list) {
      const standing = pro.has(x.id) && con.has(x.id) ? "both" : pro.has(x.id) ? "for" : con.has(x.id) ? "against"
        : none.has(x.id) ? "neither" : x.joinedFrom ? "unanswered" : "attached";
      out.push({ id: x.id, kind, ref: kind === "page" ? (x.url ?? null) : (x.uri ?? null), ...(x.joinedFrom ? { joinedFrom: x.joinedFrom } : {}), standing,
        ...(standing === "neither" ? { reason: none.get(x.id) } : {}), ...(kind === "record" && isFloorRecord(record, x) ? { floor: true } : {}),
        ...(x.joinedFrom ? { grounds: Array.isArray(x.joinedAs) ? x.joinedAs : groundsOf(x.joinedFrom) } : {}) });
    }
  }
  return out;
}
export const JOIN_NO_ITEM = (k) => `join takes in ${k} and names no item of it under \`shows\`: name the item of ${k} that shows the same owner on the register, the same business or the same listing, and which of the three it shows; a concern with no such item is not joined: decide it on its own`;
export const JOIN_ITEM_NOT_HELD = (k, item) => `join.shows names ${item || "no item"} for ${k}, which is not an item of ${k}`;
export const JOIN_GROUND_UNKNOWN = (k, ground) => `join.shows gives ${ground || "no ground"} for ${k}: the ground is one of ${Object.keys(JOIN_GROUNDS).join(", ")}`;
export const JOIN_GROUND_MISFIT = (k, item, ground) => `join.shows gives ${ground} for ${k} on ${item}: ${ground === "same-owner-on-register" ? "the same owner on the register is shown by a register record" : ground === "same-listing" ? "the same listing or page is shown by a page" : "the same business is shown by a page or a register record"}`;
export const JOIN_SHOWS_UNJOINED = (k) => `join.shows names ${k}, which this join does not take in`;
const isGroupKey = (k) => String(k ?? "").startsWith("group:");
/** The fingerprint of a concern as built: its owner, evidence, other side, flags, coverage and risk signal. PURE. */
export const builtHash = (c) => createHash("sha256")
  .update(JSON.stringify([c.owner, c.evidence, c.contrary, c.flags, c.coverage, c.riskSignal])).digest("hex").slice(0, 16);
const recordKey = (u) => normalizeRecordUri(u) || String(u ?? "");
/** The next free id of one kind on a concern ("p", "r"), past every id it holds, so no two items share one. PURE. */
const nextId = (items, prefix) => `${prefix}${Math.max(0, ...items.map((x) => Number(/^\D+(\d+)$/.exec(String(x?.id ?? ""))?.[1] ?? 0))) + 1}`;
const decidedAs = (d) => `${d.outcome}${d.band ? `, ${d.band}` : ""}`;

/**
 * ONE CONCERN, ONE ANSWER: joined into one other concern, or decided on its own, never both. For each decision of a call,
 * by its index, the problems that come from the call as a whole or from what the record already holds, and that no
 * decision alone shows. Inside one call no order wins: a concern the call both joins and decides on its own, or that
 * two concerns both join, has every decision involved refused, each naming the others, and the step sends one answer.
 * Against an earlier call the standing answer is kept and the new one is refused by name: a decision of its own for a
 * concern already joined, or a join of a concern that already has its own decision or is joined elsewhere. A concern
 * joined again into the concern it already joined, as a returned concern decided again does, is no conflict, and a
 * decision that names its own key in its join is not a join. PURE.
 */
function joinConflicts(byKey, decisions) {
  const own = new Map(), claims = new Map();
  const push = (m, k, i) => m.set(k, [...(m.get(k) ?? []), i]);
  decisions.forEach((d, i) => {
    if (!byKey.has(d?.concernKey)) return;
    push(own, d.concernKey, i);
    for (const k of new Set(Array.isArray(d?.join?.keys) ? d.join.keys : [])) if (k !== d.concernKey && byKey.has(k)) push(claims, k, i);
  });
  const out = new Map();
  const add = (i, text) => out.set(i, [...(out.get(i) ?? []), text]);
  const headOf = (i) => decisions[i].concernKey;
  for (const [k, by] of claims) {
    const heads = [...new Set(by.map(headOf))];
    const mine = own.get(k) ?? [];
    if (mine.length) {
      const choose = `To join it, send ${heads.join(", ")} again and no decision for ${k}; to keep it a concern of its own, send ${heads.join(", ")} again without ${k} in the join, and ${k}'s own decision`;
      for (const i of mine) add(i, `${k} is decided on its own and also joined into ${heads.join(", ")} in this call: a concern is joined or decided on its own, never both. ${choose}`);
      for (const i of by) add(i, `join names ${k}, which this call also decides on its own: a concern is joined or decided on its own, never both. ${choose}`);
    }
    if (heads.length > 1) {
      for (const i of by) add(i, `join names ${k}, which ${heads.filter((h) => h !== headOf(i)).join(", ")} also joins in this call: a concern joins one other concern. Send again the one it belongs to with ${k} in its join, and the other without it`);
    }
    const held = byKey.get(k).decision;
    if (mine.length || !held) continue;
    for (const i of by) {
      if (held.outcome === "joined" && held.into === headOf(i)) continue;
      add(i, held.outcome === "joined"
        ? `join names ${k}, which an earlier decision joined into ${held.into}: a concern joins one other concern. Send ${headOf(i)} again without ${k} in its join`
        : `join names ${k}, which an earlier decision decided on its own (${decidedAs(held)}): a concern with a decision of its own is not joined into another as well. Send ${headOf(i)} again without ${k} in its join`);
    }
  }
  for (const [k, mine] of own) {
    const held = byKey.get(k).decision;
    if (claims.has(k) || held?.outcome !== "joined") continue;
    // Its host is decided again in this call without it in the join: it leaves the host and is decided here on its own.
    if (decisions.some((d) => d?.concernKey === held.into && d?.outcome !== "joined" && heldJoinsReleased(byKey.get(held.into), d).includes(k))) continue;
    for (const i of mine) add(i, `${k} is joined into ${held.into} by an earlier decision, and its pages and records are part of ${held.into}'s evidence: a joined concern is decided by the concern it joined, never on its own as well. Send no decision for ${k} on its own: it stays joined unless a review returns it, or a decision on ${held.into} that no longer names it in its join is sent with this one`);
  }
  return out;
}

/**
 * Apply the deciding step's decisions, keyed by concern. Returns the record with the decisions that stand
 * applied, and the refusals. A concern left with no decision is a refusal: nothing leaves this record unseen.
 * A join keeps every page of every joined concern, by name, under the one reason, once. PURE.
 */
export function applyDecisions(record, decisions = [], run = undefined, reading = null, rating = null) {
  const next = structuredClone(record);
  const byKey = new Map(next.concerns.map((c) => [c.concernKey, c]));
  const refusals = [];
  // SPLITS FIRST. Only the deciding step may take part of a concern out as a concern of its own, for a distinct
  // risk of the same owner or an exception out of a register group, and only with a reason. The new concern
  // carries the items it names, keeps everything else the parent knew (coverage, flags, the other side), and
  // owes its own decision, in the same call or the next.
  for (const d of decisions) {
    for (const sp of Array.isArray(d?.split) ? d.split : []) {
      const parent = byKey.get(d?.concernKey);
      const problems = [];
      if (!parent) problems.push("no such concern");
      if (!String(sp?.reason ?? "").trim()) problems.push("a split states its reason");
      if (!String(sp?.key ?? "").trim()) problems.push("a split names its new concern's key");
      else if (byKey.has(sp.key)) problems.push(`a concern ${sp.key} already exists`);
      else if (isGroupKey(sp.key)) problems.push("a split's new concern is not a register group: name it by its owner or its record");
      const ids = Array.isArray(sp?.ids) ? sp.ids : [];
      // AN EXCEPTION OUT OF A REGISTER GROUP is named by its record: a group is one item of evidence, and its filings are
      // listed by record id. The filing leaves the group as a concern of its own; the group's answer covers the rest.
      const recs = Array.isArray(sp?.records) ? sp.records.map(String) : [];
      if (!ids.length && !recs.length) problems.push("a split names the evidence it takes: `ids` of this concern's items, or `records` out of its groups");
      if (parent) for (const id of ids) if (!citation(parent, id) || !/^[prg]\d+$/.test(id)) problems.push(`split names ${id}, which is not a page, record or group of ${parent.concernKey}`);
      const groupOf = (u) => parent?.evidence.groups.find((g) => g.recordIds.some((x) => recordKey(x) === recordKey(u))) ?? null;
      if (parent) for (const u of recs) if (!groupOf(u)) problems.push(`split names record ${u}, which is in none of ${parent.concernKey}'s groups`);
      if (parent && isGroupKey(parent.concernKey) && ids.some((id) => /^g\d+$/.test(id))) problems.push("a register group is not split from itself whole: name the records to take out");
      if (problems.length) { refusals.push({ concernKey: d?.concernKey ?? null, problems }); continue; }
      const take = new Set(ids);
      const child = structuredClone(parent);
      child.concernKey = sp.key;
      child.splitFrom = { key: parent.concernKey, reason: sp.reason };
      // The new concern is decided as itself: it takes none of its parent's decision, reading or parts.
      child.decision = null; child.writer = null; child.review = null; delete child.read; delete child.parts;
      for (const kind of ["pages", "records", "groups"]) {
        child.evidence[kind] = parent.evidence[kind].filter((x) => take.has(x.id));
        parent.evidence[kind] = parent.evidence[kind].filter((x) => !take.has(x.id));
      }
      for (const u of recs) {
        const g = groupOf(u);
        g.recordIds = g.recordIds.filter((x) => recordKey(x) !== recordKey(u));
        g.takenOut = [...(g.takenOut ?? []), { uri: u, into: sp.key }];
        child.evidence.records.push({ id: null, uri: u, why: null, fromGroup: g.groupId });
      }
      if (recs.length) {
        child.owner = { name: String(sp.owner ?? "").trim() || `taken out of ${parent.concernKey}`, aliases: [], identified: "register" };
        child.evidence.records.forEach((r, i) => { r.id = `r${i + 1}`; });
      }
      next.concerns.push(child);
      byKey.set(child.concernKey, child);
    }
  }
  const conflicts = joinConflicts(byKey, decisions);
  // A CONCERN IS RELEASED ONLY BY A HOST'S DECISION THAT STANDS. A concern its host holds from an earlier join, and that
  // the host's decision in this call no longer names, may be decided on its own in this call (joinConflicts), but only
  // once that host decision is accepted: its decision is taken after the host's, and refused when the host's is, so a
  // refused host leaves the concern joined, its copies and the host's citations untouched, and nothing decided twice.
  const releasedBy = new Map();   // released concern key -> index of the host decision that releases it
  decisions.forEach((d, i) => {
    const h = byKey.get(d?.concernKey);
    if (h && d?.outcome !== "joined") for (const k of heldJoinsReleased(h, d)) if (!releasedBy.has(k)) releasedBy.set(k, i);
  });
  const order = [...decisions.keys()].sort((a, b) => Number(releasedBy.has(decisions[a]?.concernKey)) - Number(releasedBy.has(decisions[b]?.concernKey)) || a - b);
  const accepted = new Set();
  for (const i of order) {
    const d = decisions[i];
    const c = byKey.get(d?.concernKey);
    if (!c) { refusals.push({ concernKey: d?.concernKey ?? null, problems: ["no such concern"] }); continue; }
    const host = releasedBy.has(c.concernKey) ? releasedBy.get(c.concernKey) : null;
    if (host !== null && !accepted.has(host) && c.decision?.outcome === "joined") {
      refusals.push({ concernKey: c.concernKey, problems: [JOIN_RELEASE_REFUSED(c.concernKey, c.decision.into)] }); continue;
    }
    const problems = [...(conflicts.get(i) ?? []), ...decisionProblems(next, c, d, reading, rating)];
    if (problems.length) { refusals.push({ concernKey: c.concernKey, problems }); continue; }
    accepted.add(i);
    // The held checks its grounds were checked against, as they stood when it was checked.
    const checksAtCheck = new Map((rating?.heldChecks?.(c, groundConcerns(byKey, c, d)) ?? []).map((h) => [h.id, h]));
    // `neither` is the record's, built from join.weighs below; a decision that sends one of its own has it dropped, unchecked answers never stand.
    // A concern held from an earlier join that this decision no longer names leaves with its copies, to be decided on its
    // own: in this call, or it is named below as having no decision.
    for (const k of heldJoinsReleased(c, d)) {
      leaveHead(c, k, new Map());
      const other = byKey.get(k);
      if (other?.decision?.outcome === "joined" && other.decision.into === c.concernKey) other.decision = null;
    }
    const { concernKey, split, neither: _sentNeither, outcome, band, grounds, ...decision } = d;
    // The grounds are kept ahead of the reasons, where whoever reads the record meets them first.
    c.decision = { outcome, ...(band !== undefined ? { band } : {}), ...(Array.isArray(grounds) && grounds.length ? { grounds } : {}), ...decision,
      ...(Array.isArray(split) && split.length ? { split: split.map((x) => ({ key: x.key, ids: x.ids, reason: x.reason })) } : {}) };
    // What its groups owed, as read when it was answered: the driver's fact, kept beside the decision, never the step's.
    if (reading && c.evidence.groups.length) c.read = { checkedWith: "reading-log", owed: c.evidence.groups.map((g) => ({ id: g.id, goods: g.goodsToRead.length, lines: g.group === "other_script" ? g.lineKeys.length : 0,
      notReadable: (reading.unavailableGoods?.(g) ?? []).length })), unread: 0 };   // notReadable: owed goods with no record body, named under `open`
    for (const k of d.join?.keys ?? []) {
      const other = byKey.get(k);
      if (!other || other === c) continue;
      // Joined again into the concern that already holds its pages (a returned concern decided again): they are held once.
      const held = c.evidence.pages.some((p) => p.joinedFrom === k) || c.evidence.records.some((r) => r.joinedFrom === k);
      if (!held) {
        // Each copy keeps the ground the join showed for its concern, which says where the writer names it.
        const joinedAs = [...new Set((Array.isArray(d.join.shows) ? d.join.shows : []).filter((x) => x?.key === k).map((x) => x.ground))];
        for (const page of other.evidence.pages) c.evidence.pages.push({ ...page, id: nextId(c.evidence.pages, "p"), joinedFrom: k, joinedId: page.id, joinedAs });
        for (const r of other.evidence.records) c.evidence.records.push({ ...r, id: nextId(c.evidence.records, "r"), joinedFrom: k, joinedId: r.id, joinedAs });
      }
      other.decision = { outcome: "joined", into: c.concernKey, reason: d.join.reason,
        shows: (Array.isArray(d.join.shows) ? d.join.shows : []).filter((x) => x?.key === k).map((x) => ({ item: x.item, ground: x.ground })) };
    }
    // Each answer under join.weighs lands on the copy this concern now holds: for, against or both as a citation, neither
    // kept with its reason and cited nowhere. It covers what this join brought and what an earlier one did.
    for (const w of Array.isArray(d.join?.weighs) ? d.join.weighs : []) {
      const other = byKey.get(w?.key);
      const ids = weighsItems(w).map((item) => copyOf(c, w.key, other, item)?.id).filter(Boolean);
      if (!ids.length) continue;
      const add = (side) => { c.decision[side] = [...new Set([...(Array.isArray(c.decision[side]) ? c.decision[side] : []), ...ids])]; };
      if (w.side === "for" || w.side === "both") add("for");
      if (w.side === "against" || w.side === "both") add("against");
      if (w.side === "neither") c.decision.neither = [...(Array.isArray(c.decision.neither) ? c.decision.neither : []), { reason: String(w.reason).trim(), ids }];
    }
    if (Array.isArray(c.decision.grounds)) c.decision.grounds = groundsAsKept(c, c.decision.grounds, byKey, checksAtCheck);
  }
  for (const c of next.concerns) if (!c.decision) refusals.push({ concernKey: c.concernKey, problems: ["no decision"] });
  if (run !== undefined) {
    const problems = runDecisionProblems(run);
    if (problems.length) refusals.push({ concernKey: null, problems });
    else next.run = structuredClone(run);
  } else if (!next.run) refusals.push({ concernKey: null, problems: ["the run's own decisions are missing"] });
  return { record: next, refusals };
}

/** Take a returned concern's joined pages and records out of the concern it joined, noting the ids that left. MUTATES head. */
function leaveHead(head, key, released) {
  if (!head) return;
  const gone = released.get(head.concernKey) ?? { keys: [], ids: new Set() };
  for (const kind of ["pages", "records"]) {
    head.evidence[kind] = head.evidence[kind].filter((x) => (x.joinedFrom === key ? (gone.ids.add(x.id), false) : true));
  }
  gone.keys.push(key);
  released.set(head.concernKey, gone);
}

/**
 * The review's verdicts: upheld, or returned to the deciding step with the question and the evidence it rests on.
 * A returned concern keeps its decision in `history` and owes a new one; the review never re-rates. A returned concern that
 * was joined takes its pages and records back out of the concern it joined. PURE.
 */
export function applyReview(record, verdicts = []) {
  const next = structuredClone(record);
  const byKey = new Map(next.concerns.map((c) => [c.concernKey, c]));
  const refusals = [], returned = [], released = new Map();
  for (const v of verdicts) {
    // THE RUN'S OWN DECISIONS, RETURNED. A flag about an answer's token, the coverage judgement or the assessment of the
    // name goes back to the decision as a flag about a band does: the run's decisions are set aside with the question,
    // the decision step sends them again, and every concern's decision stands unless that pass changes it.
    if (v?.concernKey === RUN_KEY) {
      const problems = [];
      if (v.verdict !== "returned" && v.verdict !== "upheld") problems.push("the run's own decisions are upheld or returned (to the deciding step)");
      for (const k of ["band", "outcome", "changesAdvice", "overallPosition", "token"]) if (k in v) problems.push(`the review may not set ${k}; return the run's decisions with its question instead`);
      if (v.verdict === "returned" && !String(v?.question ?? v?.reason ?? "").trim()) problems.push("a return states the question");
      if (v.verdict === "returned" && !next.run) problems.push("the run's own decisions are already returned");
      if (problems.length) { refusals.push({ concernKey: RUN_KEY, problems }); continue; }
      next.runReview = { verdict: v.verdict, ...(v.question || v.reason ? { question: v.question ?? v.reason } : {}), evidence: v.evidence ?? [] };
      if (v.verdict === "returned") {
        next.history.push({ concernKey: RUN_KEY, run: next.run, returnedWith: next.runReview.question });
        next.run = null;
        returned.push(RUN_KEY);
      }
      continue;
    }
    const c = byKey.get(v?.concernKey);
    const problems = [];
    if (!c) problems.push("no such concern");
    if (!REVIEW_VERDICTS.includes(v?.verdict)) problems.push("verdict must be upheld, returned (to the deciding step) or rewrite (a writing defect, to the writer)");
    for (const k of ["band", "outcome", "changesAdvice"]) if (v && k in v) problems.push(`the review may not set ${k}; return the concern with its question instead`);
    if (v?.verdict !== "upheld" && !String(v?.question ?? v?.reason ?? "").trim()) problems.push("a returned or rewritten concern states the question or the defect");
    if (problems.length) { refusals.push({ concernKey: v?.concernKey ?? null, problems }); continue; }
    c.review = { verdict: v.verdict, ...(v.question || v.reason ? { question: v.question ?? v.reason } : {}), evidence: v.evidence ?? [] };
    if (v.verdict === "returned") {
      next.history.push({ concernKey: c.concernKey, decision: c.decision, returnedWith: c.review.question });
      if (c.decision?.outcome === "joined") leaveHead(byKey.get(c.decision.into), c.concernKey, released);
      c.decision = null; c.writer = null;
      returned.push(c.concernKey);
    }
  }
  // A JOINED CONCERN RETURNED is decided again on its own, so its pages and records leave the concern it joined, and are
  // held once. That concern's decision stands on what it still holds; one that cited an item that left goes back too.
  for (const [key, gone] of released) {
    const head = byKey.get(key), d = head?.decision;
    // The copies are gone, and with them the answers that named them: none is left to credit a source the concern no longer holds.
    if (d && Array.isArray(d.neither)) d.neither = d.neither.map((n) => ({ ...n, ids: (n.ids ?? []).filter((id) => !gone.ids.has(id)) })).filter((n) => n.ids.length);
    if (!d || d.outcome === "joined" || ![...(d.for ?? []), ...(d.against ?? [])].some((id) => gone.ids.has(id))) continue;
    const question = `${gone.keys.join(", ")}, joined into this concern, ${gone.keys.length > 1 ? "were" : "was"} returned to be decided on its own, and the items this decision cites from ${gone.keys.length > 1 ? "them" : "it"} left this concern: decide it again on what it holds`;
    next.history.push({ concernKey: key, decision: d, returnedWith: question });
    head.review = { verdict: "returned", question, evidence: [] };
    head.decision = null; head.writer = null;
    returned.push(key);
  }
  return { record: next, refusals, returned };
}

/**
 * The writer's entries: one per finding, the write-up it chose and any contest. It may not rate or re-decide:
 * a band, an outcome or a changed advice in its entry is refused, and so is a finding left without a write-up
 * or a write-up for a concern that is not a finding. PURE.
 */
export function applyWriterEntries(record, entries = []) {
  const next = structuredClone(record);
  const byKey = new Map(next.concerns.map((c) => [c.concernKey, c]));
  const refusals = [];
  for (const e of entries) {
    const c = byKey.get(e?.concernKey);
    if (!c) { refusals.push({ concernKey: e?.concernKey ?? null, problems: ["no such concern"] }); continue; }
    const problems = [];
    for (const k of ["band", "outcome", "changesAdvice"]) if (k in e) problems.push(`the writer may not set ${k}; contest the decision instead`);
    if (c.decision?.outcome !== "finding") problems.push("only a finding takes a write-up");
    if (!WRITE_UPS.includes(e.writeUp)) problems.push(`writeUp must be one of ${WRITE_UPS.join(", ")}`);
    if (e.contest && !String(e.contest.reason ?? "").trim()) problems.push("a contest states its reason");
    if (problems.length) { refusals.push({ concernKey: c.concernKey, problems }); continue; }
    c.writer = { ...(c.writer ?? {}), writeUp: e.writeUp, ...(e.contest ? { contest: { reason: e.contest.reason } } : {}) };
  }
  for (const c of next.concerns) {
    if (c.decision?.outcome === "finding" && !c.writer) refusals.push({ concernKey: c.concernKey, problems: ["a finding with no write-up"] });
  }
  return { record: next, refusals };
}

/** The writer's write-up choices as its findings carry them: `write_up` "grouped" is the short entry, absent or "full" the full one. PURE. */
export function writerEntriesFromFindings(findings = []) {
  return (findings ?? []).filter((f) => f?.concern_key)
    .map((f) => ({ concernKey: f.concern_key, writeUp: String(f.write_up ?? "") === "grouped" ? "short" : "full" }));
}

/**
 * The writer's contests: a decision it thinks wrong, written as decided and sent to the review with its reason and the
 * evidence. Any decided concern may be contested; the contest never changes the decision. PURE.
 */
export function applyContests(record, contests = []) {
  const next = structuredClone(record);
  const byKey = new Map(next.concerns.map((c) => [c.concernKey, c]));
  const refusals = [];
  for (const x of contests) {
    const c = byKey.get(x?.concernKey);
    const problems = [];
    if (!c) problems.push("no such concern");
    else if (!c.decision) problems.push("a concern with no decision cannot be contested");
    for (const k of ["band", "outcome", "changesAdvice"]) if (x && k in x) problems.push(`the writer may not set ${k}; the contest states its reason instead`);
    const reason = x?.contest?.reason ?? x?.reason;
    if (!String(reason ?? "").trim()) problems.push("a contest states its reason");
    if (problems.length) { refusals.push({ concernKey: x?.concernKey ?? null, problems }); continue; }
    c.writer = { ...(c.writer ?? {}), contest: { reason, evidence: x?.contest?.evidence ?? x?.evidence ?? [] } };
  }
  return { record: next, refusals };
}

/**
 * What the review must see, with the reasons on both sides, whether or not a finding survived:
 *   - a concern set aside while the web notes had filed one of its pages under their findings;
 *   - a concern set aside while it holds a filing the register kept out of every group;
 *   - a band below one an earlier step stated;
 *   - every contest the writer filed. PURE.
 */
export function reviewQueue(record) {
  const out = [];
  const scale = record?.scale ?? [];
  for (const c of record?.concerns ?? []) {
    const d = c.decision;
    if (!d || d.outcome === "joined") continue;
    const why = [];
    if (d.outcome === "set-aside" && flaggedByReader(c)) why.push("set aside while the web notes flagged it");
    const apart = keptApartRecords(c).filter((r) => r.why !== DECIDED_BY_NAME);
    if (d.outcome === "set-aside" && apart.length) why.push(`set aside while it holds ${apart.length} filing(s) the register kept out of every group (${[...new Set(apart.map((r) => r.why))].join(", ")})`);
    const stated = c.riskSignal?.band;
    if (d.outcome === "finding" && stated && scale.includes(stated) && scale.indexOf(d.band) < scale.indexOf(stated)) {
      why.push(`rated ${d.band}, below the ${stated} ${c.riskSignal.bandBy ?? "an earlier step"} stated`);
    }
    if (c.writer?.contest) why.push("contested by the writer");
    if (!why.length) continue;
    out.push(reviewEntry(c, why));
  }
  return out;
}

/**
 * One decided concern as the review reads it, surfaced or not: its decision, the items cited for and against it, the
 * writer's contest and its coverage, with `why` it is shown. PURE.
 */
export function reviewEntry(c, why = []) {
  const d = c.decision;
  const cite = (ids) => (ids ?? []).map((id) => citation(c, id)).filter(Boolean);
  return {
    concernKey: c.concernKey, owner: c.owner, why,
    decision: { outcome: d.outcome, band: d.band ?? null, changesAdvice: d.changesAdvice, ...(Array.isArray(d.grounds) && d.grounds.length ? { grounds: d.grounds } : {}), reasons: d.reasons ?? null },
    for: cite(d.for), against: cite(d.against),
    // What the decision found bears on neither side, with its reason: the review reads that reason as it reads any other.
    ...(Array.isArray(d.neither) && d.neither.length ? { neither: d.neither.map((n) => ({ reason: n.reason, items: cite(n.ids) })) } : {}),
    contest: c.writer?.contest ?? null,
    coverage: c.coverage,
  };
}

/** One cited id as the review reads it: the item itself, never only its id. PURE. */
export function citation(c, id) {
  const page = c.evidence.pages.find((p) => p.id === id);
  if (page) return { id, kind: "page", url: page.url, title: page.title, labels: page.labels, use: page.use };
  const rec = c.evidence.records.find((r) => r.id === id);
  if (rec) return { id, kind: "record", uri: rec.uri };
  const grp = c.evidence.groups.find((g) => g.id === id);
  if (grp) return { id, kind: "group", groupId: grp.groupId, records: grp.recordIds.length, reason: grp.reason };
  const flag = c.flags.find((f) => f.id === id);
  if (flag) return { id, kind: "flag", text: flag.text, scope: flag.scope };
  const x = c.contrary.find((k) => k.id === id);
  if (x) return { id, kind: "contrary", text: x.text, source: x.source, scope: x.scope };
  return null;
}

// ── A joined source, named where the finding cites it ───────────────────────────────────────────────────────

/**
 * The pages a finding cites as its sources, by page: its link, every address in its use check, and each meter's source.
 * Its prose cites nothing: a page it mentions in passing, the site a page sits on and the owner's name are not a source.
 * PURE.
 */
export function citedPageKeys(f) {
  const urls = [f?.source?.resolved_link, ...Object.values(f?.meters ?? {}).map((m) => m?.source)]
    .map((u) => String(u ?? "").trim()).filter((u) => /^https?:\/\//i.test(u));
  // A use check may cite several pages in one string (the report links each one), so each address in it counts.
  for (const m of String(f?.use_check?.source ?? "").matchAll(/https?:\/\/[^\s,|]+/g)) urls.push(m[0].replace(/[).,;:]+$/, ""));
  return new Set(urls.map(pageKey));
}

/** The grounds a joined copy came in on: the `joinedAs` the record stamped on it, else the joined concern's `shows` where
 * `record` is passed, else null, for a copy saved before a join named its ground. PURE. */
export function joinGroundsOf(record, copy) {
  if (Array.isArray(copy?.joinedAs) && copy.joinedAs.length) return new Set(copy.joinedAs.filter(Boolean));
  const j = (record?.concerns ?? []).find((c) => c.concernKey === copy?.joinedFrom);
  const shows = j?.decision?.outcome === "joined" ? j.decision.shows : undefined;
  return Array.isArray(shows) ? new Set(shows.map((x) => x?.ground).filter(Boolean)) : null;
}
export const SAME_OWNER_GROUND = "same-owner-on-register";

/**
 * THE SOURCES A JOIN BROUGHT THAT THE DECISION WEIGHS AND THE FINDING DOES NOT NAME, by their ids in the record. A joined
 * concern's pages and records come into the concern it joined, each copy marked `joinedFrom`. A copy the decision cites
 * for or against is weighed, and its finding names it where it belongs:
 * - a record of the same owner on the register (the join shown on that ground) among the finding's registrations;
 * - a record joined on another ground, the same business or the same listing, in the finding's `weighed_sources`, never
 *   among its registrations, which lists a record not joined as the same owner as this owner's (registrationsHeldElsewhere);
 * - a record whose join names no ground (a record written before joins named one) in either place;
 * - a page among the sources the finding cites (citedPageKeys) or in `weighed_sources`.
 * A copy the decision does not cite is not weighed, and nothing is owed for it by this check: whether the decision must
 * answer for it is the decision's own check. Without `record` the ground is unknown, as for a record that names none.
 * [] for a concern that is not a finding. PURE.
 */
export function joinedSourcesUnnamed(concern, f, record = null) {
  const d = concern?.decision;
  if (d?.outcome !== "finding") return [];
  const weighed = new Set([...(d.for ?? []), ...(d.against ?? [])]);
  const recKey = (u) => String(normalizeRecordUri(u) || u || "").toLowerCase();
  // The finding's own list of what the decision weighed; the save has already refused any entry the decision does not
  // cite (weighed-sources.mjs).
  const listedAll = (Array.isArray(f?.weighed_sources) ? f.weighed_sources : []).map((s) => String(s ?? "").trim()).filter(Boolean);
  const listedRecs = new Set(listedAll.filter((s) => !/^https?:\/\//i.test(s)).map(recKey));
  const regs = new Set((Array.isArray(f?.owner?.registrations) ? f.owner.registrations : []).map((r) => recKey(r?.uri ?? r)).filter(Boolean));
  const pages = new Set([...citedPageKeys(f), ...listedAll.filter((s) => /^https?:\/\//i.test(s)).map(pageKey)]);
  const recordNamed = (r) => {
    const g = joinGroundsOf(record, r);
    const u = recKey(r.uri);
    if (!g) return regs.has(u) || listedRecs.has(u);
    return g.has(SAME_OWNER_GROUND) ? regs.has(u) : listedRecs.has(u);
  };
  return [
    ...(concern.evidence?.records ?? []).filter((r) => r.joinedFrom && weighed.has(r.id) && !recordNamed(r)).map((r) => r.id),
    ...(concern.evidence?.pages ?? []).filter((p) => p.joinedFrom && weighed.has(p.id) && !pages.has(pageKey(p.url))).map((p) => p.id),
  ];
}

/**
 * THE REGISTRATIONS A FINDING LISTS THAT ITS CONCERN DOES NOT HOLD AS ITS OWNER'S, by record number, each with where the
 * record does hold it. A concern holds a registration as its owner's when it is one of its own records, a filing of one of
 * its groups, or a record a join brought on the ground of the same owner on the register. Any other is reported with its
 * place: joined on another ground (`joined as same-business`), held by another concern, or held by no concern. That is all
 * this proves. Where a record sits says nothing of who owns it: another concern can hold the same owner's filing, as a
 * group formed by mark or script does, and a join's recorded ground is the decision's word, not the register's. A joined
 * record whose join names no ground, on a record written before joins named one, is not judged. PURE.
 */
export function registrationsHeldElsewhere(record, concern, f) {
  if (concern?.decision?.outcome !== "finding") return [];
  const recKey = (u) => String(normalizeRecordUri(u) || u || "").toLowerCase();
  const own = new Set([...(concern.evidence?.records ?? []).filter((r) => !r.joinedFrom).map((r) => recKey(r.uri)),
    ...(concern.evidence?.groups ?? []).flatMap((g) => g?.recordIds ?? []).map(recKey)]);
  const joined = new Map((concern.evidence?.records ?? []).filter((r) => r.joinedFrom).map((r) => [recKey(r.uri), r]));
  const heldBy = (u) => (record?.concerns ?? []).some((c) => c !== concern && c.concernKey !== concern.concernKey
    && [...(c.evidence?.records ?? []).map((r) => r.uri), ...(c.evidence?.groups ?? []).flatMap((g) => g?.recordIds ?? [])].some((x) => recKey(x) === u));
  const out = [];
  for (const r of Array.isArray(f?.owner?.registrations) ? f.owner.registrations : []) {
    const uri = String(r?.uri ?? r ?? "").trim(), u = recKey(uri);
    if (!u || own.has(u)) continue;
    if (joined.has(u)) {
      const g = joinGroundsOf(record, joined.get(u));
      if (!g || g.has(SAME_OWNER_GROUND)) continue;
      out.push({ uri, held: `joined as ${[...g].join(", ")}` });
      continue;
    }
    out.push({ uri, held: heldBy(u) ? "held by another concern" : "held by no concern" });
  }
  return out;
}

// ── The writer's check: a write-up that contradicts its decision ────────────────────────────────────────────

/**
 * The places the delivered findings contradict the decisions, [] when none. A finding is joined to its concern
 * by `concern_key`. Caught: a decided finding with no delivered finding; a delivered finding for a concern set
 * aside, joined or never in the record; a delivered band other than the decided one; a delivered finding
 * citing none of the pages or records its decision rests on; and a joined source the decision weighs that the finding
 * does not cite (joinedSourcesUnnamed). PURE.
 */
export function writerContradictions(record, findings = []) {
  const out = [];
  const byKey = new Map((record?.concerns ?? []).map((c) => [c.concernKey, c]));
  const delivered = new Map();
  for (const f of findings) {
    const k = f?.concern_key ?? null;
    const c = k ? byKey.get(k) : null;
    // A FINDING WITH NO KEY IS READ BY ITS EVIDENCE: a record written before findings carried the key, or a writer that left
    // it out, still delivers the concern its evidence names. Only a key-less finding is read this way: a key the record does
    // not hold names no concern.
    const byEvidence = !k ? concernOfFinding(record, f) : null;
    if (byEvidence) {
      delivered.set(byEvidence.concernKey, f);
      out.push({ concernKey: byEvidence.concernKey, kind: "key-missing", detail: "a finding with no concern_key, matched to this concern by its evidence" });
      continue;
    }
    if (!c) { out.push({ concernKey: k, kind: "not-in-record", detail: "a finding for no concern of the record" }); continue; }
    delivered.set(k, f);
    if (c.decision?.outcome !== "finding") {
      out.push({ concernKey: k, kind: "set-aside-delivered", detail: `the decision was ${c.decision?.outcome ?? "none"}` });
      continue;
    }
    const band = f?.risk?.band ?? f?.band ?? null;
    if (band !== c.decision.band) out.push({ concernKey: k, kind: "band-changed", detail: `decided ${c.decision.band}, written ${band ?? "no band"}` });
    const cited = (c.decision.for ?? []).map((id) => citation(c, id)).filter((x) => x && (x.kind === "page" || x.kind === "record"));
    if (cited.length) {
      const text = JSON.stringify(f);
      const keys = new Set([...text.matchAll(/https?:\/\/[^\s"\\]+/g)].map((m) => pageKey(m[0])));
      const hit = cited.some((x) => (x.kind === "page" ? keys.has(pageKey(x.url)) : text.includes(x.uri)));
      if (!hit) out.push({ concernKey: k, kind: "sources-dropped", detail: "the finding cites none of the evidence its decision rests on" });
    }
    const unnamed = joinedSourcesUnnamed(c, f, record);
    if (unnamed.length) out.push({ concernKey: k, kind: "joined-source-unnamed", detail: `the decision weighs ${unnamed.length} source(s) joined into this concern that the finding does not cite: ${unnamed.join(", ")}` });
    const elsewhere = registrationsHeldElsewhere(record, c, f);
    if (elsewhere.length) out.push({ concernKey: k, kind: "registration-held-elsewhere", detail: `the finding lists ${elsewhere.length} registration(s) `
      + `that this concern holds neither as its own, nor in its groups, nor joined as the same owner on the register: `
      + `${elsewhere.slice(0, 8).map((x) => `${x.uri} (${x.held})`).join(", ")}${elsewhere.length > 8 ? ` and ${elsewhere.length - 8} more` : ""}. `
      + "This says where each record is held, not who owns it." });
  }
  for (const key of undeliveredFindingKeys(record, findings, delivered)) {
    out.push({ concernKey: key, kind: "finding-missing", detail: "a decided finding the writer did not deliver" });
  }
  return out;
}

/**
 * THE DECIDED FINDINGS NO FINDING DELIVERS, by concern key, in the record's order. A finding delivers its concern by its
 * `concern_key`, or, with no key, by its evidence (`concernOfFinding`). A short entry delivers its concern as a full one
 * does; a joined concern is delivered by the concern it joined, and a concern with no decision owes a decision, not a
 * finding. `delivered` is a map the caller already built, by key. PURE.
 */
export function undeliveredFindingKeys(record, findings = [], delivered = null) {
  const by = delivered ?? new Map();
  if (!delivered) {
    const keys = new Set((record?.concerns ?? []).map((c) => c.concernKey));
    for (const f of Array.isArray(findings) ? findings : []) {
      const k = f?.concern_key ?? null;
      if (k && keys.has(k)) by.set(k, f);
      else if (!k) { const c = concernOfFinding(record, f); if (c) by.set(c.concernKey, f); }
    }
  }
  return (record?.concerns ?? []).filter((c) => c.decision?.outcome === "finding" && !by.has(c.concernKey)).map((c) => c.concernKey);
}

/**
 * The one concern a finding with no `concern_key` writes, read from its evidence: the concern holding a register record the
 * finding names (in its own records or in one of its groups), or a page the finding cites as a source (its source link,
 * its use check, its meters). The owner's name is never read, and nor is its prose. A joined concern's evidence
 * sits in the concern it joined, so only a concern that was not joined is matched. null where the finding's evidence
 * names no concern or more than one: an ambiguous finding is never counted for either. PURE.
 */
export function concernOfFinding(record, f) {
  if (!f || typeof f !== "object") return null;
  const uris = new Set((Array.isArray(f?.owner?.registrations) ? f.owner.registrations : [])
    .map((r) => String(normalizeRecordUri(r?.uri ?? r) || "").toLowerCase()).filter(Boolean));
  // Only the pages the finding cites as its sources: a page its prose mentions in passing names no concern.
  const pages = new Set([f?.source?.resolved_link, f?.use_check?.source, ...Object.values(f?.meters ?? {}).map((m) => m?.source)]
    .map((u) => String(u ?? "").trim()).filter((u) => /^https?:\/\//i.test(u)).map(pageKey));
  const recKey = (u) => String(normalizeRecordUri(u) || u || "").toLowerCase();
  const hits = (record?.concerns ?? []).filter((c) => c.decision?.outcome !== "joined" && (
    (c.evidence?.records ?? []).some((r) => uris.has(recKey(r.uri)))
    || (c.evidence?.groups ?? []).some((g) => (g.recordIds ?? []).some((u) => uris.has(recKey(u))))
    || (c.evidence?.pages ?? []).some((p) => pages.has(pageKey(p.url)))));
  return hits.length === 1 ? hits[0] : null;
}

/** Where the delivered four answers differ from the overall position decided, [] when they agree. PURE. */
export function positionContradictions(record, fourAnswers = null) {
  const pos = record?.run?.overallPosition;
  if (!pos || !fourAnswers) return [];
  const out = [];
  for (const key of Object.keys(FOUR_ANSWER_TOKENS)) {
    const want = pos[key]?.token ?? null, got = fourAnswers[key]?.token ?? null;
    if (want && got !== want) out.push({ concernKey: null, kind: "position-changed", detail: `${key}: decided ${want}, written ${got ?? "none"}` });
  }
  return out;
}

// ── What the deciding step and the writer read ──────────────────────────────────────────────────────────────

const line = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const owedOf = (c, g) => (Array.isArray(c?.readOwed?.groups?.[g.id]) ? c.readOwed.groups[g.id] : g.goodsToRead ?? []);
/** One concern as a data block: everything the record holds on it, every page with what the notes said. PURE. */
export function renderConcern(c, record = null) {
  const joined = (x) => (x.joinedFrom ? ` — joined from ${x.joinedFrom}${Array.isArray(x.joinedAs) && x.joinedAs.length ? ` as ${x.joinedAs.join(", ")}` : ""}` : "");
  const L = [`[${c.concernKey}] ${line(c.owner.name) || "(no name)"} — owner ${c.owner.identified}` +
    (c.owner.aliases.length ? `; also named ${c.owner.aliases.map(line).join("; ")}` : "")];
  for (const p of c.evidence.pages) {
    const labels = p.labels.map((l) => `${line(l.label)}${l.half ? ` (half ${l.half})` : ""}`).join("; ");
    L.push(`  ${p.id} page ${p.url}${p.title ? ` — ${line(p.title)}` : ""}${labels ? ` — filed under: ${labels}` : ""}` +
      `${p.use ? ` — notes: ${line(p.use)}` : ""}${joined(p)}`);
  }
  for (const r of c.evidence.records) {
    L.push(`  ${r.id} register record ${r.uri}${r.trademark ? ` — ${line(r.trademark)}` : ""}${r.status ? ` — ${line(r.status)}` : ""}` +
      `${r.why === DECIDED_BY_NAME ? " — answer it by name" : r.why ? ` — kept out of every group: ${KEPT_APART[r.why] ?? r.why}; answer it by name` : ""}` +
      `${r.fromGroup ? ` — taken out of ${r.fromGroup}` : ""}` +
      `${isFloorRecord(record, r) ? " — a floor" : ""}${joined(r)}`);
  }
  // The decision's own view says what is still owed of its reading (concern-record-run.mjs `concernRecordForDecision`);
  // any other reader is shown the group's whole owed list.
  if (c.readOwed?.records?.length) L.push(`  before deciding, read the goods in the ordered classes of its ${c.readOwed.records.length} live register record(s) (band_record, goods: true): ${c.readOwed.records.join(", ")}`);
  for (const g of c.evidence.groups) {
    const n = g.counts ?? {};
    L.push(`  ${g.id} register group ${g.groupId}: ${n.records ?? g.recordIds.length} records` +
      `${n.live != null ? `, ${n.live} live` : ""}${n.lapsed != null ? `, ${n.lapsed} lapsed` : ""}${n.lines != null ? `, ${n.lines} lines` : ""}` +
      `${owedOf(c, g).length ? `; before its answer, read the goods in the ordered classes of ${owedOf(c, g).length} record(s) (band_record, goods: true): ${owedOf(c, g).join(", ")}` : ""}` +
      `${g.group === "other_script" && g.lineKeys?.length ? `; before its answer, compare the mark on each of its ${g.lineKeys.length} line(s)` : ""}` +
      `${g.takenOut?.length ? `; taken out: ${g.takenOut.map((t) => `${t.uri} into ${t.into}`).join(", ")}` : ""}` +
      `${g.reason ? ` — ${line(g.reason)}` : ""}`);
  }
  for (const h of c.heldChecks ?? []) L.push(h);   // the owner checks the run holds on it (decision-owner-checks.mjs)
  if (c.splitFrom) L.push(`  split from ${c.splitFrom.key}: ${line(c.splitFrom.reason)}`);
  if (c.riskSignal?.band) L.push(`  band stated earlier: ${c.riskSignal.band}${c.riskSignal.bandBy ? ` by ${c.riskSignal.bandBy}` : ""}`);
  for (const x of c.contrary) L.push(`  ${x.id} other side [${x.scope}]: ${line(x.text)}${x.source ? ` (${line(x.source)})` : ""}`);
  for (const f of c.flags) L.push(`  ${f.id} sceptic flag [${f.scope}]: ${line(f.text)}`);
  for (const k of c.coverage) L.push(`  ${k.id} coverage, ${k.kind}: ${k.status}${k.why ? ` — ${line(k.why)}` : ""}`);
  if (c.decision && c.decision.outcome !== "joined") {
    const d = c.decision;
    L.push(`  decision: ${d.outcome}${d.band ? `, ${d.band}` : ""}; changes the advice: ${d.changesAdvice?.value ? "yes" : "no"} — ${line(d.changesAdvice?.why)}`);
    L.push(...groundsLines(d));
    if (String(d.reasons ?? "").trim()) L.push(`    reasons: ${line(d.reasons)}`);
    if (d.for?.length) L.push(`    for: ${d.for.join(", ")}`);
    if (d.against?.length) L.push(`    against: ${d.against.join(", ")}`);
    for (const n of Array.isArray(d.neither) ? d.neither : []) L.push(`    neither: ${(n.ids ?? []).join(", ")} — ${line(n.reason)}`);
    if (d.reliesOnAbsence?.length) L.push(`    relies on the absence in: ${d.reliesOnAbsence.join(", ")}`);
    if (d.monitor) L.push(`    monitor: ${line(d.monitor)}`);
    for (const o of [].concat(d.open ?? [])) if (o) L.push(`    open: ${line(typeof o === "string" ? o : JSON.stringify(o))}`);
  }
  if (c.review?.verdict === "returned") L.push(`  returned by the review: ${line(c.review.question)}`);
  if (c.decision?.outcome === "joined") L.push(`  joined into ${c.decision.into}: ${line(c.decision.reason)}`);
  return L.join("\n");
}

/** The whole record as the deciding step reads it, and its size, so the input volume can be counted. PURE. */
export function renderConcernRecord(record) {
  // The client's own forms first, each as the searches left it: a search that returned nothing, a count nobody read and a
  // form no search asked are three different facts, and only the first is a negative.
  const forms = (record?.forms ?? []).map((f) => `- ${line(f.form)}${f.latinKey ? ` (Latin spelling ${line(f.latinKey)})` : ""}: ${f.state ?? "not-searched"}${f.why ? ` — ${line(f.why)}` : ""}`);
  const text = [
    ...(forms.length ? [`THE CLIENT'S FORMS AS THE REGISTER SEARCHES LEFT THEM (${forms.length}):`, ...forms, ""] : []),
    (record?.concerns ?? []).map((c) => renderConcern(c, record)).join("\n\n"),
  ].join("\n");
  const unverified = (record?.concerns ?? []).filter((c) => c.owner.identified === "unverified").length;
  return { text, bytes: Buffer.byteLength(text), concerns: record?.concerns?.length ?? 0, unverified };
}
