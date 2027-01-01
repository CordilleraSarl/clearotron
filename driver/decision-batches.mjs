// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// decision-batches.mjs — THE DECISION IS MADE WITH ITS FILINGS' TERMS IN VIEW.
//
// The decision used to be handed the whole concern record and told to read each record's goods through the band tool
// before deciding. On a crowded case the session read, summarised its own context, and then wrote every decision from
// the summary: the reading log said the goods were read, and the decision was written with none of them in view. So the
// driver now hands the decision its concerns in batches, each batch a session of its own, and each concern in the batch
// comes with the goods of every record it holds, as the goods view serves them, each under that record's own id. A
// decision is then written in the session whose opening message holds its records' terms.
//
// A batch is filled in the record's order up to the size the record was handed inline before, and a concern larger than
// that comes alone and whole: no concern, record or statement is cut. The record's order puts the register groups and the
// known owners ahead of the pages and records whose owner is not known, so a join can take those in from a later batch
// while they are still undecided. What a batch serves is logged as read by that batch's session, in the rows the run's
// other readers already count, marked as served with the batch.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { driverDir, paths } from "./run-record.mjs";
import { isLiveRecord } from "./band-shape.mjs";
import { groundsLines, renderConcern, renderConcernRecord } from "./concern-record.mjs";
import { recordGoodsView, recordGoodsViewText, untaggedIsEnglish } from "./record-goods.mjs";
import { heldRecordBody, headOf, orderedClassesOf, STATUS_NOT_STATED } from "./held-records.mjs";
import { normalizeRecordUri } from "../providers/_shared/record-uri.mjs";

/** The size, in bytes, the decision was handed its record inline at; a batch is filled up to it. */
export const INLINE_RECORD_BYTES = 150_000;
/** The batch the deciding session is to decide, kept beside the record so the stage's check and the record tool read the same scope. */
export const DECISION_BATCH_FILE = "concern-decision-batch.json";
/** How a row the driver logged for a batch says where it came from. */
export const SERVED_WITH_BATCH = "decision-batch";

const uriKey = (u) => normalizeRecordUri(u) || String(u ?? "").trim();

/**
 * THE RECORDS WHOSE GOODS A CONCERN IS SERVED WITH, in its own order: each live register record it holds (its own, one
 * the register kept apart, a floor, a copy a join brought), then each record one of its register groups owes the reading
 * of its whole goods. A lapsed filing is no right, and is served none. Each record once. PURE.
 */
export function recordsServedWith(c) {
  const out = [], seen = new Set();
  const add = (x) => { const k = uriKey(x.uri); if (!k || seen.has(k)) return; seen.add(k); out.push(x); };
  for (const r of c?.evidence?.records ?? []) if (r?.uri && isLiveRecord({ status: r.status })) add({ id: r.id, uri: r.uri });
  for (const g of c?.evidence?.groups ?? []) for (const uri of g?.goodsToRead ?? []) add({ id: g.id, uri, group: g.groupId });
  return out;
}

/** One record's goods as the goods view serves them, from the body this run holds. IMPURE (reads the run's files). */
export function servedGoods(runDir, uri, classes = []) {
  const held = heldRecordBody(runDir, uri);
  if (!held.body) return { uri, served: false, reason: held.ambiguous ? "ambiguous" : held.miss ?? "not-fetched" };
  const body = held.body;
  const view = recordGoodsView(body, { classes, english: untaggedIsEnglish(uriKey(uri)) });
  // A record that gives no status is served saying so, so the decision sees it is unknown (design's text).
  const head = headOf(Array.isArray(body) ? body[0] : body);
  const text = recordGoodsViewText(uri, view, { classes, head: { ...head, status: head.status ?? STATUS_NOT_STATED } });
  // A body that is not a record is served the way the goods view says it, and is not a read of its goods.
  return { uri, served: view.state !== "unparsable", state: view.state, text, bytes: text.length, ...(held.via ? { via: held.via } : {}) };
}

/** What a concern's decision is owed of records the run holds no body of, in the decision's own words (concern-record.mjs owedText). PURE. */
const notHeldLine = (missed) => `  ${missed.length} of the live register records this concern holds have no record body in this run, so their goods are not shown here — name each under \`open\` by its uri ({"what": "goods not read", "items": [their uris]}) and decide on what is held (${missed.map((m) => `${m.id} ${m.uri}`).join(", ")})`;

/**
 * A CONCERN AS ITS BATCH SERVES IT: its block as the record prints it, and under it the goods of each record it is
 * served with, each under its own id. The block's lines asking for a read are left out, since the goods are here.
 * IMPURE (reads the run's files). Returns the text, its size, and what was served and what could not be.
 */
export function concernAsServed(runDir, record, c, classes = []) {
  const want = recordsServedWith(c);
  const goods = want.map((w) => ({ ...w, ...servedGoods(runDir, w.uri, classes) }));
  const missed = goods.filter((g) => !g.served);
  const block = renderConcern({ ...c, readOwed: { records: [], groups: Object.fromEntries((c.evidence?.groups ?? []).map((g) => [g.id, []])) } }, record);
  const L = [block];
  if (goods.some((g) => g.served)) L.push(`  the goods of the records it holds, each under its own id:`);
  for (const g of goods.filter((x) => x.served)) L.push(`  ${g.id}${g.group ? ` (${g.group})` : ""}:`, g.text);
  if (missed.length) L.push(notHeldLine(missed));
  const text = L.join("\n");
  return { key: c.concernKey, block, text, bytes: Buffer.byteLength(text), served: goods.filter((g) => g.served), missed };
}

/**
 * CONCERNS SERVED IN A TOOL'S ANSWER, within its size: each concern's block, then the goods of its records, each whole,
 * while they fit; a record that does not fit is named, to be read with the goods view (\`didNotFit\`). Returns the text and
 * what each concern was served, so only what reached the session is logged as read. PURE.
 */
export function servedConcernAnswer(served, chars, didNotFit) {
  const L = [], fit = [];
  let used = 0;
  const room = (t) => used + t.length + 1 <= chars;
  for (const s of served) {
    const block = s.block ?? s.text;
    L.push(block); used += block.length + 1;
    const got = [], left = [];
    for (const g of s.served) {
      const piece = `  ${g.id}${g.group ? ` (${g.group})` : ""}:\n${g.text}`;
      if (!left.length && room(piece)) { L.push(piece); used += piece.length + 1; got.push(g); } else left.push(g);
    }
    if (s.missed.length) L.push(notHeldLine(s.missed));
    if (left.length) L.push(`  ${didNotFit(left.length, left.map((g) => `${g.id} ${g.uri}`))}`);
    fit.push({ key: s.key, served: got, missed: s.missed });
  }
  return { text: L.join("\n"), concerns: fit };
}

/**
 * THE NEXT BATCH: the concerns of `keys` still undecided, in the record's order, filled up to `budget` bytes; the first
 * one alone when it is larger. PURE given `serve` (the concern as served).
 */
export function packNextBatch(record, keys, serve, budget = INLINE_RECORD_BYTES) {
  const want = new Set(keys ?? (record?.concerns ?? []).map((c) => c.concernKey));
  const pending = (record?.concerns ?? []).filter((c) => want.has(c.concernKey) && !c.decision);
  const batch = [];
  let bytes = 0;
  for (const c of pending) {
    const s = serve(c);
    if (batch.length && bytes + s.bytes > budget) break;
    batch.push(s); bytes += s.bytes;
  }
  return { concerns: batch, bytes, keys: batch.map((s) => s.key), pending: pending.length };
}

// ── A REGISTER GROUP TOO LARGE FOR ONE BATCH, IN PARTS ────────────────────────────────────────────────────────────────
//
// A group in (b) can hold more filings than one session can hold the goods of. It then comes in parts, its owed filings
// in the group's order, each part filled to the batch size with the group's block. In each part but the last the decision
// splits out what would change the advice on its own, decides it there, and names the filing of the part that stays in
// the group nearest the offer, its term quoted; the group is answered in its last part, where each earlier part's named
// filing is served again whole, from its record (design's rule). A return answers in the last part, and is also served
// every filing the review's question cites.

/** Whether a concern goes in parts: a register group whose block and owed goods are larger than one batch. PURE. */
export const goesInParts = (c, served, budget = INLINE_RECORD_BYTES) => String(c?.concernKey ?? "").startsWith("group:") && served.bytes > budget && served.served.length > 1;
/**
 * Whether a concern is a register group whose parts are under way. Only a group comes in parts. A filing split out of a
 * group is a concern of its own and is decided as one, in a batch, with its own filings' goods. A record saved by an
 * earlier build can hold a split concern that kept its group's parts, and those parts are never read as its own. PURE.
 */
export const isInParts = (c) => String(c?.concernKey ?? "").startsWith("group:") && Array.isArray(c?.parts?.slices) && c.parts.slices.length > 0;

/** The slices of a group's owed filings, in order, each filled to `budget` with the group's block. PURE. */
export function groupSlices(served, budget = INLINE_RECORD_BYTES) {
  const head = Buffer.byteLength(served.block ?? "") + 256;
  const slices = [];
  let cur = [], bytes = head;
  for (const g of served.served) {
    const b = Buffer.byteLength(g.text) + 64;
    if (cur.length && bytes + b > budget) { slices.push(cur); cur = []; bytes = head; }
    cur.push(g.uri); bytes += b;
  }
  if (cur.length) slices.push(cur);
  return slices;
}

/**
 * THE LAST PART, MADE UP ONCE THE EARLIER PARTS HAVE RUN: its own slice and the filings served again beside it (each earlier
 * part's named filing, and on a return those its question cites), together within `budget`. Its slice keeps the filings
 * from its end that fit in the batch size less the size of those served again; the rest goes into one more part before it,
 * which names its own nearest filing in the usual way (design's rule). Returns the slices, unchanged where the last part
 * fits, and whether what is served again alone fills the batch. PURE given `sizeOf` (a filing's served size, in bytes).
 */
export function lastPartSlices(slices, { head = 0, again = 0, sizeOf, budget = INLINE_RECORD_BYTES }) {
  const last = slices.at(-1) ?? [];
  const sum = (xs) => xs.reduce((n, u) => n + sizeOf(u), 0);
  const room = budget - head - again;
  if (!last.length || head + again + sum(last) <= budget) return { slices, over: room < 0 };
  // The longest tail of the slice that fits the room left, with room kept for the filing the part before it will name
  // (at most its largest); the rest goes into that part. Where no filing fits, the whole slice goes before it, and the last
  // part holds what it serves again alone.
  const largest = (xs) => xs.reduce((n, u) => Math.max(n, sizeOf(u)), 0);
  let at = last.length;
  while (at > 0 && sum(last.slice(at - 1)) + largest(last.slice(0, at - 1)) <= room) at--;
  if (at === 0) return { slices, over: room < 0 };
  return { slices: [...slices.slice(0, -1), last.slice(0, at), last.slice(at)], over: room < 0, added: true };
}

/** The part a group in parts is at: the first whose nearest filing is not named, else its last. PURE. */
export function groupPartAt(c) {
  const of = isInParts(c) ? c.parts.slices.length : 0;
  for (let k = 1; k < of; k++) if (!c.parts.named?.[k]) return { k, of };
  return { k: of, of };
}

/**
 * ONE PART OF A GROUP AS ITS SESSION IS SERVED IT: the group's block; the goods of this part's filings that are still in
 * the group; in the last part, each earlier part's named filing served again whole from its record; and on a return, each
 * filing of the group the review's question cites. IMPURE (reads the run's files).
 */
export function groupPartAsServed(runDir, record, c, classes, { k, of }) {
  const inGroup = new Set((c.evidence?.groups ?? []).flatMap((g) => g.recordIds ?? []).map(uriKey));
  const slice = (c.parts?.slices?.[k - 1] ?? []).filter((u) => inGroup.has(uriKey(u)));
  const goods = slice.map((uri) => ({ id: (c.evidence.groups.find((g) => (g.recordIds ?? []).some((x) => uriKey(x) === uriKey(uri))) ?? c.evidence.groups[0])?.id, uri, ...servedGoods(runDir, uri, classes) }));
  const again = [];
  if (k >= of) {
    for (let j = 1; j < of; j++) for (const t of c.parts?.named?.[j] ?? []) if (t?.record && !again.some((x) => uriKey(x.uri) === uriKey(t.record))) again.push({ uri: t.record, part: j });
    // The filings the review's question cites: those its evidence names, and those its question names by address (a return
    // for goods now held names the record in its question alone).
    const question = String(c.review?.question ?? "").toLowerCase();
    const members = (c.evidence?.groups ?? []).flatMap((g) => g.recordIds ?? []);
    const named = new Set((c.review?.evidence ?? []).map(uriKey));
    const cited = members.filter((u) => (named.has(uriKey(u)) || question.includes(String(u).toLowerCase()) || question.includes(uriKey(u).toLowerCase()))
      && !slice.some((x) => uriKey(x) === uriKey(u)) && !again.some((x) => uriKey(x.uri) === uriKey(u)));
    for (const u of cited) again.push({ uri: u, cited: true });
  }
  const againGoods = again.map((a) => ({ ...a, id: c.evidence.groups[0]?.id, ...servedGoods(runDir, a.uri, classes) }));
  const block = renderConcern({ ...c, readOwed: { records: [], groups: Object.fromEntries((c.evidence?.groups ?? []).map((g) => [g.id, []])) } }, record);
  const L = [block];
  const served = goods.filter((g) => g.served), missed = goods.filter((g) => !g.served);
  if (served.length) L.push(`  the goods of the filings of this part, each under its own id:`);
  for (const g of served) L.push(`  ${g.uri}:`, g.text);
  const againServed = againGoods.filter((g) => g.served);
  for (const g of againServed) L.push(`  ${g.uri}${g.part ? ` (named nearest in part ${g.part})` : " (cited by the review's question)"}:`, g.text);
  if (missed.length) L.push(notHeldLine(missed.map((m) => ({ id: m.uri, uri: m.uri }))));
  const text = L.join("\n");
  return { key: c.concernKey, block, text, bytes: Buffer.byteLength(text), served: [...served, ...againServed], missed };
}

/**
 * Every batch the record would take, packed now, as code alone: the count the decision would be dispatched in if no
 * decision joined or split anything. PURE given `serve`.
 */
export function packAllBatches(record, keys, serve, budget = INLINE_RECORD_BYTES) {
  const want = new Set(keys ?? (record?.concerns ?? []).map((c) => c.concernKey));
  const batches = [];
  let cur = [], bytes = 0;
  for (const c of (record?.concerns ?? []).filter((x) => want.has(x.concernKey))) {
    const s = serve(c);
    if (cur.length && bytes + s.bytes > budget) { batches.push({ keys: cur, bytes }); cur = []; bytes = 0; }
    cur.push(s.key); bytes += s.bytes;
  }
  if (cur.length) batches.push({ keys: cur, bytes });
  return batches;
}

/**
 * The run's other concerns, as the batch's session is shown them: one line each, its key with its owner line. PURE.
 */
export function otherConcernsView(record, batchKeys) {
  const keys = new Set(batchKeys);
  // By key with its owner line, the first line of its block (design's condition): a page's key alone does not say whose it is.
  return (record?.concerns ?? []).filter((c) => !keys.has(c.concernKey)).map((c) => renderConcern(c, record).split("\n")[0]).join("\n");
}

/**
 * The highest session number the decision has used under `base` in this run's reading log, 0 when none. A pass on returned
 * concerns, or a resumed run, numbers its sessions after it, so no two sessions of one run share a key, and a read is
 * credited to the session that made it (concern-record-run.mjs `decisionReading`). A session that logged nothing has
 * no read to credit, so its number can be used again. IMPURE (reads the reading log).
 */
export function lastDecisionSessionNumber(runDir, base) {
  let text = "";
  try { text = readFileSync(paths(runDir).readingLog, "utf8"); } catch { return 0; }
  const prefix = `${base}-batch-`;
  let n = 0;
  for (const ln of text.split("\n")) {
    if (!ln.includes(prefix)) continue;
    let r; try { r = JSON.parse(ln); } catch { continue; }
    const s = String(r?.session ?? "");
    if (s.startsWith(prefix) && /^\d+$/.test(s.slice(prefix.length))) n = Math.max(n, Number(s.slice(prefix.length)));
  }
  return n;
}

/** A batch's session logs what it was served as read, in the rows the run already counts. IMPURE (appends to the reading log). */
export function logServedAsRead(runDir, session, batch, classes = []) {
  const log = paths(runDir).readingLog;
  const ts = new Date().toISOString();
  const rows = [];
  for (const s of batch.concerns ?? []) {
    for (const g of s.served) rows.push({ ts, tool: "band_record", args: { record_id: g.uri, goods: true }, ok: true, bytes: g.bytes,
      goods_view: g.state, classes: classes.length ? classes : "all", served_with: SERVED_WITH_BATCH, concern: s.key, ...(g.via && g.via !== "exact" ? { via: g.via } : {}), session });
    for (const m of s.missed) rows.push({ ts, tool: "band_record", args: { record_id: m.uri }, ok: false, reason: m.reason, served_with: SERVED_WITH_BATCH, concern: s.key, session });
  }
  if (!rows.length) return 0;
  try { mkdirSync(dirname(log), { recursive: true }); appendFileSync(log, rows.map((r) => JSON.stringify(r)).join("\n") + "\n"); } catch { return 0; }
  return rows.length;
}

// ── The batch the session decides, beside the record ─────────────────────────────────────────────────────────────────

const batchFile = (runDir) => driverDir(runDir, DECISION_BATCH_FILE);
const writeAtomic = (f, text) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(`${f}.tmp`, text); renameSync(`${f}.tmp`, f); };
/** Keep the scope of the session about to be dispatched: `keys` it decides, `run` whether it sends the run's own decisions. IMPURE. */
export function keepBatchScope(runDir, scope) { writeAtomic(batchFile(runDir), JSON.stringify(scope, null, 2) + "\n"); }
/** The scope of the session dispatched, or null when none was kept (a record decided whole, as before). IMPURE. */
export function readBatchScope(runDir) {
  try { return existsSync(batchFile(runDir)) ? JSON.parse(readFileSync(batchFile(runDir), "utf8")) : null; } catch { return null; }
}
/** The decision is done: no session's scope is left beside the record. IMPURE. */
export function clearBatchScope(runDir) { try { rmSync(batchFile(runDir), { force: true }); } catch { /* nothing kept */ } }
/** The batch scope beside a record file the stage's check reads, by the record's own path. IMPURE. */
export function batchScopeBeside(recordPath) {
  try {
    const f = driverDir(dirname(String(recordPath ?? "")), DECISION_BATCH_FILE);
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
  } catch { return null; }
}

/** The order's classes, as the batch serves the goods in. IMPURE. */
export const batchClasses = (runDir) => orderedClassesOf(runDir);

// ── THE SESSION FOR THE RUN'S OWN DECISIONS ─────────────────────────────────────────────────────────────────────────────
//
// The run's own decisions rest on the decided findings and the gaps, on the coverage and on the client's forms, never on a
// filing's goods: each concern was decided with those in view in its batch, and this session decides none of them. So it
// holds, whole, each finding's decision as recorded, each set-aside's reason and monitor, every concern's coverage and the
// client's forms; for a slice whose exact subset the crowd context enumerated, how many of its records no decision answers;
// and on a return, every concern the review's question names, whole, with its goods (design's rule). Where that is over the
// batch size, a finding that does not change the advice gives no reasons; where it is still over, it is served whole all the
// same, in the session's opening message, as one session's input that cannot be divided, and the run says so.

const flat = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
/** One concern as the session for the run's own decisions is shown it. PURE. */
function concernForRun(c, record, { reasons = true } = {}) {
  const L = [renderConcern(c, record).split("\n")[0]];
  const d = c.decision;
  if (!d) L.push("  undecided");
  else if (d.outcome === "joined") L.push(`  joined into ${d.into}: ${flat(d.reason)}`);
  else if (d.outcome === "finding") {
    L.push(`  decision: finding, ${flat(d.band)}; changes the advice: ${d.changesAdvice?.value ? "yes" : "no"} — ${flat(d.changesAdvice?.why)}`);
    L.push(...groundsLines(d));
    if (reasons && flat(d.reasons)) L.push(`    reasons: ${flat(d.reasons)}`);
    for (const o of [].concat(d.open ?? [])) if (o) L.push(`    open: ${flat(typeof o === "string" ? o : JSON.stringify(o))}`);
  } else {
    L.push(`  decision: set-aside; changes the advice: ${d.changesAdvice?.value ? "yes" : "no"} — ${flat(d.changesAdvice?.why)}`);
    if (flat(d.monitor)) L.push(`    monitor: ${flat(d.monitor)}`);
  }
  for (const k of c.coverage ?? []) L.push(`  ${k.id} coverage, ${k.kind}: ${k.status}${k.why ? ` — ${flat(k.why)}` : ""}`);
  return L.join("\n");
}

/** For each slice whose exact subset the crowd context enumerated, how many of its records no decided concern holds. PURE. */
export function enumeratedUnanswered(record, crowd) {
  const held = new Set();
  for (const c of record?.concerns ?? []) {
    if (!c.decision) continue;
    for (const r of c.evidence?.records ?? []) held.add(uriKey(r.uri));
    for (const g of c.evidence?.groups ?? []) for (const u of g.recordIds ?? []) held.add(uriKey(u));
  }
  return (crowd?.slices ?? []).map((s, i) => ({ s, i })).filter(({ s }) => s?.exact_subset?.enumerated === true).map(({ s, i }) => {
    const ids = (s.exact_subset.records ?? []).map((r) => r?.record_id ?? r?.uri).filter(Boolean);
    return { slice: i + 1, unit: s.unit ?? s.axis ?? null, records: ids.length, unanswered: ids.filter((u) => !held.has(uriKey(u))).length };
  });
}

/**
 * THE VIEW THE SESSION FOR THE RUN'S OWN DECISIONS IS HANDED, and its size. `question` is the review's question on a
 * return of the run's decisions; `crowd` the run's crowd context. IMPURE only through `serve` (a concern served whole with
 * its goods, for those the question names).
 */
export function runDecisionsView(record, { question = null, crowd = null, serve = null, budget = INLINE_RECORD_BYTES } = {}) {
  const forms = renderConcernRecord({ ...record, concerns: [] }).text.trim();
  const counts = enumeratedUnanswered(record, crowd);
  const countLines = counts.length ? ["THE CROWD CONTEXT'S ENUMERATED SUBSETS, and how many of each subset's records no decision answers:",
    ...counts.map((x) => `- slice ${x.slice}${x.unit ? ` (${x.unit})` : ""}: ${x.unanswered} of its ${x.records} enumerated records are answered by no decision`)] : [];
  const q = String(question ?? "").toLowerCase();
  const named = q ? (record?.concerns ?? []).filter((c) => q.includes(String(c.concernKey).toLowerCase())
    || (c.evidence?.records ?? []).some((r) => r?.uri && q.includes(String(r.uri).toLowerCase()))
    || (c.evidence?.pages ?? []).some((p) => p?.url && q.includes(String(p.url).toLowerCase()))) : [];
  const namedLines = named.length && serve ? ["THE CONCERNS THE REVIEW'S QUESTION NAMES, each whole, with the goods of the records it holds:", ...named.map((c) => serve(c).text)] : [];
  const compose = (reasonsFor) => [forms, "", ...(record?.concerns ?? []).map((c) => concernForRun(c, record, { reasons: reasonsFor(c) })).join("\n\n").split("\n"),
    ...(countLines.length ? ["", ...countLines] : []), ...(namedLines.length ? ["", ...namedLines] : [])].join("\n");
  let text = compose(() => true), shortened = false;
  if (Buffer.byteLength(text) > budget) { text = compose((c) => !(c.decision?.outcome === "finding" && c.decision?.changesAdvice?.value === false)); shortened = true; }
  const bytes = Buffer.byteLength(text);
  return { text, bytes, shortened, over: bytes > budget, named: named.map((c) => c.concernKey), counts };
}
