#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// band-server.mjs — the READ-ONLY reading layer for the register band (PR-8, Thread D2).
//
// Judgment stages (placement / digest / synthesis / refutation) no longer slice the multi-megabyte
// merged band with improvised shell — they read the deterministic band-shape whole and LOOK UP the
// records they choose through these three tools. Every lookup is APPENDED to the run's
// _driver/reading-log.jsonl: the reading layer becomes auditable the same way the frozen plan made
// the query layer auditable (the log renders as audit.md's "# Reading audit").
//
// PROVIDER-NEUTRAL: the tools serve the band artifacts the driver merged — no vendor call is ever
// made from here (read-only by construction), and the served record projection strips the
// provider-shaped noise fields (raw / highlight / score / poca_scores / onomaticsAggression) while
// keeping `screen` WHOLE (screening facts are decision content — the HK 碎冰 lesson).
//
// Env (from gather-config serverEnv): CLEAROTRON_BAND_RUN_DIR (the run dir — required),
// CLEAROTRON_GATHER_SESSION_KEY / CLEAROTRON_GATHER_AGENT (attribution for the reading log).
import { readFileSync, readdirSync, appendFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { paths, readJson } from "../../run-record.mjs";   //
import { serve } from "./stdio-server.mjs";
import { answerBudget, quotedBytes } from "../../../shared/answer-parts.mjs";
import { classifyRecord, prepareExactTargets, prepareTargets, SHAPE_TIERS, isLiveRecord, niceClassKey, withoutPlacementOrders } from "../../band-shape.mjs";
import { recordQids } from "../../named-band.mjs";
import { normalizeRecordUri } from "../../registry-fidelity.mjs";
import { recordBodyFromLog } from "../../../providers/_shared/ledger.mjs";   // the run record log's own index, which the fetches write through
import { bandGoodsIndex, goodsFor, goodsWordCounter, goodsWordsMatched, recordAsServed, untaggedIsEnglish, rowGoods, recordGoodsView, recordGoodsViewText } from "../../record-goods.mjs";
import { recordGoodsEvidence, heldRecordProvenance, recordFetchOutcomes, readRunCallRows, goodsFromLabel, registerPageLabel, BATCH_LEFT_OUT_REASONS } from "../../goods-evidence.mjs";
import { savedStatusPages } from "../../saved-register-pages.mjs";
import { resolveRecordFile, headOf } from "../../held-records.mjs";
import { DEFAULT_LEDGER_PATH } from "../../provider-usage.mjs";

const RUN_DIR = process.env.CLEAROTRON_BAND_RUN_DIR || "";
const SESSION = process.env.CLEAROTRON_GATHER_SESSION_KEY || "";
const AGENT = process.env.CLEAROTRON_GATHER_AGENT || "";

const bandPath = () => join(RUN_DIR, "register-named-band.json");
const shapeJsonPath = () => paths(RUN_DIR).bandShape;
const shapeMdPath = () => join(RUN_DIR, "band-shape.md");
const readingLogPath = () => paths(RUN_DIR).readingLog;
// — THE RUN'S OWN RECORD LEDGER, which this tool did not know about.
//
// A fetch writes here; `_records/` is populated from it by a union that does not run until the END of
// the run. So all run long this tool answered from a directory the fetches do not write to, and
// rendered the gap as a fact about the RUN — "No official record fetched for this record this run" —
// when the record was in hand. Measured on a delivered round: the seat asked for the single most
// obstructive right on the file four times over three hours and was refused every time, seventeen
// minutes after that record was fetched and logged here.
//
// Run-scoped by construction, so no prefix filter is needed: this file lives in the run dir and every
// line in it belongs to this run.
const recordLedgerPath = () => paths(RUN_DIR).registerRecordBodies;

/**
 * The record body this run has already fetched, or null.
 *
 * Asked only on a `_records/` miss, and every record a stage reads before the end-of-run union is one.
 * This read and parsed the whole log on each: a median 0.80 s, up to 147 s, measured on production's 0.4.x
 * clearances, inside serial stages whose model waited for each answer. The answer now comes from the run
 * record log's own index (`recordBodyFromLog`), which reads only what was appended since the last look.
 *
 * LAST WRITE WINS, matching `assembleRunRecords`: the ledger leg overrides the run-dir leg there, so a
 * later body is the current one here too. Two readers of one ledger must not disagree about which row
 * is authoritative, which is why there is one index and not a second one here.
 */
function recordFromLedger(uri) {
  return recordBodyFromLog(recordLedgerPath(), uri);
}

// ── the reading log: EVERY lookup lands here, success or failure — the audit is the point ──────────
/** The multi-record parameter's description, for the decision that reads them (design's text). */
export const RECORD_IDS_DESCRIPTION = "Several held records' ids, read together. Each is answered as a record_id call naming it alone would answer it. A record that would come in parts, or that does not fit in this answer, is listed as not read: open it alone with record_id.";
/** The goods parameter's description, for the decision that reads a held record's goods (design's text). */
export const GOODS_VIEW_DESCRIPTION = "true: instead of the whole record, its goods in the ordered classes, each statement whole. A statement is shown in English where the record holds English, saying whether that is as registered or the provider's translation; otherwise as registered, with its language. Other language versions of a statement shown in English are left out. The view also gives what the record says beside its goods that bears on them, the ordered classes it lists nothing in, and its other classes by name. With record_id or record_ids. A long view comes in named parts, and a view in parts is read alone, every part.";
// A batch of records holds each record's lines here until it knows the record arrived whole (`bandRecords`).
let readsHeld = null;
function logRead(tool, args, result) {
  if (readsHeld) { readsHeld.push([tool, args, result]); return; }
  if (!RUN_DIR) return;
  try {
    mkdirSync(dirname(readingLogPath()), { recursive: true });
    appendFileSync(readingLogPath(), JSON.stringify({
      ts: new Date().toISOString(), tool, args, ...result,
      ...(SESSION ? { session: SESSION } : {}), ...(AGENT ? { agent: AGENT } : {}),
    }) + "\n");
  } catch { /* best-effort — a log failure must never break a lookup */ }
}

const loadJson = (p) => readJson(p);

// ── bounded serving: the transport cap is TOKENS, not the 256KB Read cap ─────────────────────────────────
// The engine carries a tool result over MCP, and claude -p caps one tool output at
// MAX_MCP_OUTPUT_TOKENS (default 25,000 tokens ≈ 100KB; verified against the live 2.1.x binary) —
// NOT the 256KB Read bound the shape's size was designed to. Floors are unconditional by design, so
// a crowded-dominant-element matter can push the md past that cap (measured: 2,500 floors →
// ~204KB ≈ 55k tokens), and the tool call would ERROR in the engine — killing the primary reading
// path exactly on the runs where the floors matter most. So band_shape serves BOUNDED PARTS:
// ≤ SHAPE_PART_CHARS per call (~17k tokens at a conservative 4 chars/token — well under the 25k
// default), split at LINE boundaries only. Every floor row is one line, so no row is ever cut, and
// the concatenation of all parts is byte-identical to the artifact on disk. The continuation
// contract is honest and explicit: an over-size shape announces "part N/M" and names the next call;
// the common single-part case is served verbatim with no banner. The part size was a test seam with a
// floor under it so a misconfiguration could never shred the shape into confetti; step 3 deleted
// the knob, and a constant cannot be misconfigured. A smaller answer size still lowers it
// (SHAPE_PART_SERVED, below), never under the answer size's own floor.
const SHAPE_PART_CHARS = 70000;   // step 3 — was a knob; no environment ever set it

// PR-11 — the SAME transport cap bounds the other two tools (they were shipped unbounded): a
// band_lookup of 100 fat records or a pathological official record could exceed the engine's
// per-tool-output token cap and error the call — killing the reading path exactly where the record
// volume is highest. band_lookup TRIMS records (the full match count always survives, with an
// honest note); band_record serves PARTS like band_shape (a record is a document — never trimmed of anything it
// says; a goods list it says twice is served once, at `recordAsServed`).
// Given an answer size and no band size of its own, the band answers in five sixths of it: the rest is room
// for the quotes and line breaks a printout adds (up to 13% on band answers) and for a banner, so a band
// answer is never split a second time (shared/answer-parts.mjs). 37,500 on Claude, 30,000 on codex.
const RESPONSE_CHARS = Math.max(4096, Number(process.env.CLEAROTRON_BAND_RESPONSE_CHARS)
  || (answerBudget() ? Math.floor(answerBudget() / 1.2) : SHAPE_PART_CHARS));

// The shape is split at the smaller of its own part size and the answer size, because codex cuts the
// middle out of a read over about 39,000 bytes and is given a smaller answer size for that
// (engine/mcp/codex-config.mjs, CODEX_BAND_ANSWER_CHARS). Measured in testing, 2026-10-11: a GPT model that
// printed a 70,269-character shape part to read it named 11 of its 24 marker rows, and in one attempt of a
// real run four of five shape reads were that long. Never larger than the constant,
// so a larger answer size cannot push a part past Claude's limit; with no size set, nothing changes.
const SHAPE_PART_SERVED = Math.min(SHAPE_PART_CHARS, RESPONSE_CHARS);

// The answer size is in bytes, counted as a quoted string (shared/answer-parts.mjs), and characters are not
// bytes: a page of marks and owners in a script of three bytes a character, trimmed to the character size,
// came to about three times the answer size and was split a second time. So every answer and every part is
// held to the bytes as well, with room in a part for its banner. Latin text meets the character size first,
// so it is served as before.
const RESPONSE_BYTES = answerBudget();
const PART_ROOM = 512;
const fits = (text) => text.length <= RESPONSE_CHARS && (!RESPONSE_BYTES || quotedBytes(text) <= RESPONSE_BYTES);

/** Split text into parts of ≤ budget chars and, given an answer size, ≤ its bytes less a banner's room,
 *  cutting only at line boundaries (an over-budget single line still ships whole — never cut mid-line).
 *  Concatenating the parts with "\n" restores the input byte-for-byte. */
function splitAtLines(text, budget) {
  const bytes = RESPONSE_BYTES ? RESPONSE_BYTES - PART_ROOM : Infinity;
  const parts = [];
  let cur = null, curBytes = 0;
  for (const line of String(text).split("\n")) {
    const lineBytes = RESPONSE_BYTES ? quotedBytes(line) : 0;
    if (cur !== null && (cur.length + 1 + line.length > budget || curBytes + 2 + lineBytes > bytes)) { parts.push(cur); cur = line; curBytes = lineBytes; }
    else if (cur === null) { cur = line; curBytes = lineBytes; }
    else { cur += "\n" + line; curBytes += 2 + lineBytes; }
  }
  parts.push(cur ?? "");
  return parts;
}

// Provider-shaped noise dropped from every SERVED record; `screen` stays whole (decision content).
const NOISE_KEYS = new Set(["raw", "highlight", "score", "poca_scores", "onomaticsAggression", "onomaticsOppositions"]);
// P2-B — the stamp union rides the band, but it is only SERVED when it says something the first-seen
// `_qid`/`_query` does not. Measured on a real 2,596-record band: serving both arrays unconditionally
// cost ~10% of a limit:100 lookup's returned rows (48 → 43), because band_lookup drops trailing
// records to fit the transport cap — a quiet reduction in the reading layer's throughput on exactly
// the crowded bands where it matters. Single-slice records (the large majority) now serialise
// byte-identically to before, and a multi-slice record carries the arrays, which is precisely where
// the extra provenance is the answer ("which owner slice found this?"). The FILTER always reads the
// band file itself, never this projection, so matching is unaffected either way.
const singleton = (v, first) => !Array.isArray(v) || v.length <= 1 || (v.length === 1 && v[0] === first);
// A record's set-aside is served as its classes and reason. The shape's recorded answer for that wording (`test`) is
// read into `goods_words`, and is not served on its own.
const project = (r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => {
  if (NOISE_KEYS.has(k)) return false;
  if (k === "_qids") return !singleton(v, r?._qid);
  if (k === "_queries") return !singleton(v, r?._query);
  return true;
}).map(([k, v]) => (k === "goods_set_aside" && v && typeof v === "object" ? [k, { classes: v.classes, reason: v.reason }] : [k, v])));

const norm = (s) => String(s ?? "").trim().toLowerCase();
// The archived record a cite names is resolved by `resolveRecordFile` (held-records.mjs), shared with the driver, which
// serves the decision the same goods view this tool serves.

// WHAT A PART OF THE SHAPE HOLDS. A group's row is checked against the lines the step READ, so each md part
// served logs the listed lines printed in it, found through the md line the shape's data records for each
// (`md_lines`), and which parts hold each group, so a refusal can name the parts left unread. The json form
// is the machine shape: reading it serves no line. A shape with no recorded lines logs none.
function linesByPart(parts) {
  let shape = null;
  try { shape = loadJson(shapeJsonPath()); } catch { shape = null; }
  const at = shape?.md_lines && typeof shape.md_lines === "object" ? shape.md_lines : {};
  const ends = [];
  let line = 0;
  for (const p of parts) { line += p.split("\n").length; ends.push(line - 1); }
  const partOf = (n) => ends.findIndex((end) => n <= end);
  const keys = parts.map(() => []);
  for (const [key, n] of Object.entries(at)) { const i = partOf(n); if (i >= 0) keys[i].push(key); }
  const groupParts = {};
  for (const g of ["a", "b", "c", "d", "rest", "no_goods"]) {
    const ps = new Set((shape?.groups?.[g]?.list ?? []).map((l) => at[l.key]).filter((n) => n != null).map((n) => partOf(n) + 1));
    if (ps.size) groupParts[g] = [...ps].sort((x, y) => x - y);
  }
  return { keys, groupParts };
}

function bandShape(params) {
  const format = params?.format === "json" ? "json" : "md";
  const p = format === "json" ? shapeJsonPath() : shapeMdPath();
  if (!RUN_DIR) { logRead("band_shape", { format }, { ok: false }); return { isError: true, text: "ERROR: CLEAROTRON_BAND_RUN_DIR not set — band tools are wired per run by the driver." }; }
  if (!existsSync(p)) { logRead("band_shape", { format }, { ok: false }); return { isError: true, text: `ERROR: ${p} not found — the driver derives it after the register fan-in; if the band exists but the shape does not, report this as a driver defect (do NOT slice the raw band instead).` }; }
  const text = format === "md" && !PLACEMENT_ORDERS ? withoutPlacementOrders(readFileSync(p, "utf8")) : readFileSync(p, "utf8");
  const parts = splitAtLines(text, SHAPE_PART_SERVED);
  const total = parts.length;
  const read = format === "md" ? linesByPart(parts) : null;
  if (total === 1) {                                    // the common case — served verbatim, no banner
    logRead("band_shape", { format }, { ok: true, bytes: text.length, ...(read ? { part: 1, parts: 1, served_lines: read.keys[0], group_parts: read.groupParts } : {}) });
    return text;
  }
  const part = Math.min(Math.max(1, Math.floor(Number(params?.part)) || 1), total);
  logRead("band_shape", { format, part, parts: total }, { ok: true, bytes: parts[part - 1].length, total_bytes: text.length,
    ...(read ? { served_lines: read.keys[part - 1], group_parts: read.groupParts } : {}) });
  const head = format === "json"
    ? `[band_shape part ${part}/${total} of the json; concatenate the parts before parsing it.]`
    : `[band_shape part ${part}/${total}. ${PLACEMENT_ORDERS ? "Read each group by the size sentence at its head; the next part continues the groups." : "The next part continues the groups."}]`;
  const tail = part < total
    ? `\n[end of part ${part}/${total} — part ${part + 1} is available with {"part": ${part + 1}}]`
    : `\n[end of the shape]`;
  return head + "\n" + parts[part - 1] + tail;
}

// THE GOODS ON THE ROW, AS THE SHAPE TESTS THEM. Each record served carries the goods words its goods
// hold, "k of N: the words", tested on the same words and stems the shape grouped on (its `goods_test`),
// from the records the register already logged to this run (record-goods.mjs). The goods text is one
// `band_record` away; a row never carries it. A record whose goods cannot be read says so with null.
let goodsCache = null;
const goodsIndex = () => (goodsCache ??= bandGoodsIndex(RUN_DIR));
let testCache = null;
const shapeGoodsTest = () => {
  if (testCache) return testCache;
  let words = [];
  try { words = loadJson(shapeJsonPath()).groups?.goods_test?.words ?? []; } catch { words = []; }
  testCache = { words, matched: goodsWordsMatched(words, { stems: true, setAsideTest: true }) };
  return testCache;
};
// THE REGISTER'S OWN PAGES THE RUN'S RESEARCH SAVED (saved-register-pages.mjs), read again at the start of each lookup
// and each record call, never once per server as the held bodies are: a stage's own research question can save a
// record's page after the stage's first lookup, and the stage reads it from its next one.
const statusPages = savedStatusPages(RUN_DIR);
let pagesNow = new Map();
// The record's body first; where the run holds none, the statements the row carries, as the shape reads them
// (`rowGoods`, a statement the register cut marked so, or continued from a saved page); a row that carries its goods as
// one string stands in last.
const goodsOfRow = (r) => goodsFor(goodsIndex(), r) ?? rowGoods(r, pagesNow)
  ?? (typeof r?.goods === "string" && r.goods.trim() ? [{ classes: [], text: r.goods.trim(), ...(untaggedIsEnglish(r?.record_id) ? {} : { en: false }) }] : null);
// WHAT A RECORD'S GOODS REST ON, from the run's own files and its fetches, by the shared reader's one rule
// (goods-evidence.mjs `recordGoodsEvidence`): the supporting evidence the record holds, never the last call made
// for it. A fetch counts as failed only where the register's call ledger records it so; missing telemetry is not a
// recorded failure. Read once per server, as the band and the goods index are.
let evidenceCache = null;
const runEvidence = () => evidenceCache ??= (() => {
  let prefix = null;
  try { const st = loadJson(join(RUN_DIR, "status.json")); if (st?.slug && st?.codename) prefix = `clearance-${st.slug}-${st.codename}-`; } catch { prefix = null; }
  const calls = prefix ? readRunCallRows(DEFAULT_LEDGER_PATH, prefix) : { rows: [], error: "no run prefix" };
  return { held: heldRecordProvenance(RUN_DIR), fetches: calls.error ? null : recordFetchOutcomes(calls.rows, { runPrefix: prefix }) };
})();
const evidenceOfRow = (r) => {
  const { held, fetches } = runEvidence();
  return recordGoodsEvidence(r, { goods: { of: goodsOfRow, held: (x) => goodsFor(goodsIndex(), x) != null }, held, fetches });
};
const withGoods = (r) => {
  const { words, matched } = shapeGoodsTest();
  const m = words.length ? matched(goodsOfRow(r)) : null;
  const { goods: _text, ...row } = project(r);   // a row's own goods text stands in for the test, and is not served
  return { ...row, goods_words: m == null ? null : `${m.length} of ${words.length}${m.length ? `: ${m.join(", ")}` : ""}`,
    goods_from: goodsFromLabel(evidenceOfRow(r)) };
};

// A GROUP, PAGED AS THE SHAPE LISTS IT. The shape lists a group of a thousand records or more by its first
// page; the rest of its lines are served here, one compact line per mark of an owner, in the group's own
// order. A group's row is refused until every line was read (placement-union.mjs), so the step can always
// reach every line it is asked to answer for. Each answer logs the lines it served.
const GROUP_LINE_LIMIT = 200;
function groupLookup(params) {
  const g = String(params.group ?? "").trim().toLowerCase();
  let groups;
  try { groups = loadJson(shapeJsonPath()).groups; } catch { groups = null; }
  if (!groups?.[g]?.list) { logRead("band_lookup", params, { ok: false, reason: "no-group" }); return { isError: true, text: `ERROR: the band shape lists no group "${g}" — one of a, b, c, d, rest, no_goods.` }; }
  const lines = groups[g].list;
  const total = groups.goods_words_total || 0;
  const limit = Math.max(1, Math.min(Number(params.limit) || GROUP_LINE_LIMIT, GROUP_LINE_LIMIT));
  const offset = Math.max(0, Math.floor(Number(params.offset) || 0));
  const page = lines.slice(offset, offset + limit).map((l) => ({
    mark: l.mark, owner: l.owner_name, classes: l.classes, live: `${l.live} of ${l.records}`, territories: l.territories,
    goods_words: l.goods_words == null ? null : `${l.goods_words.length} of ${total}${l.goods_words.length ? `: ${l.goods_words.join(", ")}` : ""}`,
    ...(l.goods_words == null && l.goods_on_file != null ? { goods_on_file: l.goods_on_file } : {}),
    floor: l.floors > 0, record: l.record_id, _key: l.key,
  }));
  const body = () => JSON.stringify({
    group: g, lines_total: lines.length, returned: page.length, ...(offset ? { offset } : {}),
    ...(lines.length > offset + page.length ? { next_offset: offset + page.length,
      note: `the next lines of group ${g} are available with offset: ${offset + page.length}` } : {}),
    lines: page.map(({ _key, ...l }) => l),
  }, null, 2);
  let out = body();
  while (!fits(out) && page.length > 1) { page.pop(); out = body(); }
  logRead("band_lookup", params, { ok: true, group: g, returned: page.length, served_lines: page.map((l) => l._key) });
  return out;
}

function bandLookup(params = {}) {
  if (!RUN_DIR) return { isError: true, text: "ERROR: CLEAROTRON_BAND_RUN_DIR not set — band tools are wired per run by the driver." };
  if (params.group != null && String(params.group).trim()) return groupLookup(params);
  if (!existsSync(bandPath())) { logRead("band_lookup", params, { ok: false }); return { isError: true, text: "ERROR: register-named-band.json not found in this run — the band has not been merged yet." }; }
  let band;
  try { band = loadJson(bandPath()); } catch (e) { logRead("band_lookup", params, { ok: false }); return { isError: true, text: `ERROR: band unreadable (${e.message}) — a driver-side defect; report it, never hand-repair the band.` }; }
  const { record_id, owner, nice_class, tier, qid, query, text, status, live_only = false, goods } = params;
  // Words, as a list or one string. A record whose goods the run does not hold passes: unknown is not a mismatch.
  const goodsWords = (Array.isArray(goods) ? goods : goods == null ? [] : [goods]).map((w) => String(w ?? "").trim()).filter(Boolean);
  const goodsCount = goodsWords.length ? goodsWordCounter(goodsWords, { stems: true }) : null;   // the shape's own matcher
  const limit = Math.max(1, Math.min(Number(params.limit) || 20, 100));
  // PAGING. A large band is read page by page from `offset`, in the band's own order, and a capped answer
  // names the next offset. Without it the only way to see every record was to slice the band by owner or
  // text fragments, and a seat told to judge the complete band read it many times over (1,423 records,
  // 2,287 lookups, 65.8 MB, until the engine's output cap stopped the turn).
  const offset = Math.max(0, Math.floor(Number(params.offset) || 0));
  if (tier && !SHAPE_TIERS.includes(tier)) return { isError: true, text: `ERROR: tier must be one of ${SHAPE_TIERS.join(" | ")}.` };

  // tier filtering classifies against the SHAPE's own frozen targets — same classifier, same result.
  let prepared = null, exact = [];
  if (tier) {
    try { const s = loadJson(shapeJsonPath()); prepared = prepareTargets(s.targets ?? []); exact = prepareExactTargets(s.exact_targets ?? [], prepared); }
    catch { return { isError: true, text: "ERROR: tier filter needs _driver/band-shape.json (not derived yet)." }; }
  }

  const all = Array.isArray(band?.enumerated) ? band.enumerated : [];
  pagesNow = statusPages();
  const hits = [];
  let matched = 0;
  for (const r of all) {
    if (record_id && norm(r?.record_id) !== norm(record_id)) continue;
    if (owner && !norm(r?.owner_name).includes(norm(owner))) continue;
    if (nice_class != null) {
      const cls = (Array.isArray(r?.classes) ? r.classes : [r?.classes]).map(niceClassKey);   // "09" is class 9
      if (!cls.includes(niceClassKey(nice_class))) continue;
    }
    if (status && !norm(r?.status ?? r?.screen?.status).includes(norm(status))) continue;
    if (live_only === true && !isLiveRecord(r)) continue;
    // P2-B - the qid join matches MEMBERSHIP of the stamp union, not just the first-seen stamp. A
    // record surfaced by four slices carries four qids (named-band.mjs mergeNamedBands); matching
    // only `_qid` answered 0 for slices that had really answered, which is how the owner screen
    // vanished from its own coverage instrument. Still an EXACT qid match, one qid at a time.
    if (qid && !recordQids(r).some((q) => norm(q) === norm(qid))) continue;
    if (query && ![...(Array.isArray(r?._queries) ? r._queries : []), r?._query].some((q) => norm(q).includes(norm(query)))) continue;
    if (text && !norm(r?.mark_text).includes(norm(text))) continue;
    if (prepared && classifyRecord(r?.mark_text, prepared, exact).tier !== tier) continue;
    if (goodsCount && goodsCount(goodsOfRow(r)) === 0) continue;
    matched++;
    if (matched > offset && hits.length < limit) hits.push(withGoods(r));
  }
  // matching crowd descriptors ride along (a lookup that lands in an un-enumerated zone must SEE that).
  const crowds = (Array.isArray(band?.crowds) ? band.crowds : []).filter((c) => {
    const q = norm(c?.query);
    return (query && q.includes(norm(query))) || (text && q.includes(norm(text))) || (owner && q.includes(norm(owner)));
    // — THE HONESTY LAYER HAS TO CARRY THE REFUSAL, or its own note asks for something the
    // reader cannot do. `crowd_note` below says "weigh the descriptor, never treat this result as
    // their clean" — and a descriptor reading `total_hits:0, fetched:0` IS a clean to anyone reading
    // it. The executor's 0 on a refused slice is a placeholder beside an `error` stamp, so a refusal
    // ships as a refusal here and never as a count of zero. This is the fourth projection in the same
    // chain and the one judgment actually calls.
  }).map((c) => ((c?.error === true || c?.deferred === true)
    ? { query: c.query, answered: false,
        refusal: c.deferred === true ? "capability-gap" : "provider-error",
        note: "NO COUNT WAS TAKEN for this slice — it is unsearched, not empty", reason: c.reason }
    : c.total_hits == null
      ? { query: c.query, size: "unknown", fetched: c.fetched,
          // — a bare `"total_hits": null` in a tool result is read by a model as "zero" or as a
          // missing key about as often as it is read as "unknown". The slice DID run here — `fetched`
          // is real — so what is absent is named, and named as a limit on what may be concluded.
          note: "the register would not state a total for this slice — its SIZE IS UNKNOWN, so no completeness claim can rest on it; whatever was fetched is real, the remainder is unmeasured rather than absent",
          reason: c.reason }
      : { query: c.query, total_hits: c.total_hits, fetched: c.fetched, reason: c.reason }));
  const refusedCrowds = crowds.filter((c) => c.answered === false).length;
  const unsizedCrowds = crowds.filter((c) => c.size === "unknown").length;

  // Byte-bound the response: drop trailing records (never crowds — the honesty layer) until it fits.
  // The full `matched` count always ships, and the note says exactly how many records were withheld.
  let byteCapped = 0;
  const body = () => JSON.stringify({
    matched, returned: hits.length, ...(offset ? { offset } : {}),
    ...(matched > offset + hits.length ? { next_offset: offset + hits.length } : {}),
    ...(matched > offset + hits.length ? { note: `capped at ${hits.length} — the next page is available with offset: ${offset + hits.length}; the count above is the full match` } : {}),
    ...(byteCapped ? { byte_cap_note: `${byteCapped} matched record(s) withheld to fit one tool response — the rest are available with offset: ${offset + hits.length}` } : {}),
    records: hits,
    ...(crowds.length ? { matching_crowds: crowds, crowd_note: "these matching slices were NOT enumerated — records under them may exist that no lookup can return; weigh the descriptor, never treat this result as their clean"
      + (refusedCrowds ? ` — and ${refusedCrowds} of them was/were NEVER ANSWERED at all (see "refusal"): no count exists for those, so they are unsearched rather than empty, and nothing about them can be read off a zero` : "")
      + (unsizedCrowds ? ` — and ${unsizedCrowds} of them has/have an UNKNOWN SIZE (see "size"): the register stated no total, so how much lies under those slices is unmeasured` : "") } : {}),
  }, null, 2);
  let out = body();
  while (!fits(out) && hits.length > 1) { hits.pop(); byteCapped++; out = body(); }
  logRead("band_lookup", params, { ok: true, matched, returned: hits.length, crowds: crowds.length, ...(byteCapped ? { byte_capped: byteCapped } : {}),
    served: hits.map((h) => h.record_id).filter(Boolean) });
  return out;
}

// ── SEVERAL HELD RECORDS IN ONE CALL ─────────────────────────────────────────────────────────────────────────────────
//
// The decision opened records one call at a time: on three saved runs, 89 of its 345 turns did nothing but open records.
// `record_ids` asks for several at once. Each is served by the one-record path above, unchanged, so it resolves, misses
// and errs exactly as a call naming it alone would. A record goes into the answer only when it arrives WHOLE and the
// answer still fits the size a single answer is held to: only then does its reading-log line, the line a single call
// writes, reach the log, so a read is never recorded for a record that did not arrive in full. A record served in parts
// is never part of a batch: it is listed, with no read recorded, to be opened alone. A record that no longer fits is
// listed the same way. Nothing here fetches, and nothing is served that a single call would not serve.
export const BATCH_HEAD = (asked, whole, notRead) =>
  `[band_record: ${asked} record(s) asked; ${whole} served whole below${notRead ? `; ${notRead} not read in this answer, listed at the end` : ""}]`;
export const BATCH_RECORD = (i, n, uri) => `[record ${i} of ${n}: ${uri}]`;
export const BATCH_END = (uri) => `[end of ${uri}]`;
export const BATCH_NOT_READ = (list) => `[not read in this answer: ${list.join(", ")}. Open each with {"record_id": "<uri>"}; a record served in parts is read part by part that way]`;
// A batch of goods views points to the goods view of each record it left out, never to the whole record (design's text).
export const BATCH_GOODS_NOT_READ = (list) => `[not read in this answer: ${list.join(", ")}. Read the goods of each with band_record {"record_id": "<uri>", "goods": true}; goods that come in parts are read alone, every part]`;
function bandRecords(params = {}) {
  if (!RUN_DIR) return { isError: true, text: "ERROR: CLEAROTRON_BAND_RUN_DIR not set — band tools are wired per run by the driver." };
  const raw = params.record_ids;
  const ids = Array.isArray(raw) ? [...new Set(raw.map((x) => (typeof x === "string" ? x.trim() : "")))] : null;
  const bad = !ids ? "record_ids must be an array of record ids (/mark/... uris)"
    : !ids.length ? "record_ids names no record"
    : ids.includes("") ? "each entry of record_ids must be a record id (/mark/... uri); one entry is empty or not a string"
    : params.record_id !== undefined ? "send record_id or record_ids, not both"
    : params.part !== undefined ? "part is for one record: open a record served in parts with record_id" : null;
  if (bad) { logRead("band_record", { record_ids: Array.isArray(raw) ? raw.slice(0, 50) : raw }, { ok: false, reason: "bad-request" }); return { isError: true, text: `ERROR: ${bad}.` }; }
  const blocks = [], notRead = [], flush = [];
  let whole = 0;
  const notReadNote = params.goods === true ? BATCH_GOODS_NOT_READ : BATCH_NOT_READ;
  const compose = (bs, n, unread) => [BATCH_HEAD(ids.length, n, unread.length), ...bs, ...(unread.length ? [notReadNote(unread)] : [])].join("\n");
  for (const [i, uri] of ids.entries()) {
    readsHeld = [];
    let served;
    let held;
    try { served = params.goods === true ? bandRecordGoods({ record_id: uri }) : bandRecord({ record_id: uri }); } finally { held = readsHeld; readsHeld = null; }
    const isError = Boolean(served && typeof served === "object" && served.isError);
    const text = typeof served === "string" ? served : String(served?.text ?? "");
    const inParts = held.some(([, a, r]) => Number(a?.parts ?? r?.parts ?? 1) > 1);
    const block = [BATCH_RECORD(i + 1, ids.length, uri), text, BATCH_END(uri)].join("\n");
    // The answer as it would stand with this record in it and every record after it still to come: it must fit.
    if (inParts || !fits(compose([...blocks, block], whole + (isError ? 0 : 1), [...notRead, ...ids.slice(i + 1)]))) {
      notRead.push(uri);
      // Not tried alone, so neither read nor missing: these reasons are none of those that mean the run cannot serve a record (goods-evidence.mjs `RECORD_NOT_SERVED_REASONS`).
      flush.push(["band_record", { record_id: uri }, { ok: false, reason: inParts ? BATCH_LEFT_OUT_REASONS.inParts : BATCH_LEFT_OUT_REASONS.noRoom }]);
      continue;
    }
    blocks.push(block);
    if (!isError) whole++;
    flush.push(...held);
  }
  for (const [tool, a, r] of flush) logRead(tool, a, r);
  return compose(blocks, whole, notRead);
}

// ── A HELD RECORD'S GOODS IN THE ORDER'S CLASSES ─────────────────────────────────────────────────────────────────────
//
// The goods view (record-goods.mjs `recordGoodsView`) of the record a record_id call names, from the same document that
// call serves. A record the run cannot serve, for whatever reason, is answered by the record_id call itself, exactly as
// it answers alone, and logged by it: the view never says anything of a record it does not hold. A view is logged with
// `goods: true` in its args, its state and the classes it read, and its part where it comes in parts.
let shapeClasses = null;
function orderedClasses() {
  try {
    const path = shapeJsonPath(), at = statSync(path).mtimeMs;
    if (shapeClasses?.path === path && shapeClasses.at === at) return shapeClasses.classes;
    const shape = loadJson(path);
    const classes = Array.isArray(shape?.in_scope_classes) ? shape.in_scope_classes.map((c) => String(c)) : [];
    shapeClasses = { path, at, classes };
    return classes;
  } catch { return []; }
}
// A goods view breaks between statements, never inside one: a statement's limit often comes at its end. Only a statement
// longer than a part is cut, between words where it has them, and says at the break that it continues (design's text).
export const STATEMENT_CONTINUES = "[this statement continues in the next part]";
export const STATEMENT_CONTINUED = "[this statement continues from the previous part]";
function splitGoodsView(text, budget) {
  const room = STATEMENT_CONTINUES.length + STATEMENT_CONTINUED.length + 2;
  const maxChars = Math.max(64, budget - room), maxBytes = RESPONSE_BYTES ? Math.max(64, RESPONSE_BYTES - PART_ROOM - 2 * room) : Infinity;
  const fitsPiece = (t) => t.length <= maxChars && (!RESPONSE_BYTES || quotedBytes(t) <= maxBytes);
  const lines = [];
  for (const line of String(text).split("\n")) {
    if (fitsPiece(line)) { lines.push(line); continue; }
    const pieces = [];
    let cur = "";
    for (const token of line.split(/(\s+)/)) {
      for (const bit of fitsPiece(token) ? [token] : Array.from(token)) {
        if (cur && !fitsPiece(cur + bit)) { pieces.push(cur); cur = ""; }
        cur += bit;
      }
    }
    if (cur) pieces.push(cur);
    pieces.forEach((piece, i) => lines.push(`${i ? `${STATEMENT_CONTINUED} ` : ""}${piece}${i < pieces.length - 1 ? ` ${STATEMENT_CONTINUES}` : ""}`));
  }
  return splitAtLines(lines.join("\n"), budget);
}
function bandRecordGoods(params = {}) {
  if (!RUN_DIR) return { isError: true, text: "ERROR: CLEAROTRON_BAND_RUN_DIR not set — band tools are wired per run by the driver." };
  const uri = String(params.record_id ?? "").trim();
  const alone = () => bandRecord({ record_id: params.record_id, ...(params.part !== undefined ? { part: params.part } : {}) });
  if (!uri) return alone();
  const hit = resolveRecordFile(join(RUN_DIR, "_records"), uri);
  let text = null, via = null;
  if (hit.file && !hit.ambiguous) { try { text = readFileSync(hit.file, "utf8"); } catch { text = null; } }
  else if (!hit.ambiguous) { const fromLedger = recordFromLedger(uri); if (fromLedger) { text = JSON.stringify(fromLedger); via = "ledger"; } }
  if (text == null) return alone();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  const classes = orderedClasses();
  const view = recordGoodsView(body, { classes, english: untaggedIsEnglish(normalizeRecordUri(uri) || uri) });
  const full = recordGoodsViewText(uri, view, { classes, head: headOf(Array.isArray(body) ? body[0] : body) });
  const parts = splitGoodsView(full, RESPONSE_CHARS);
  const total = parts.length;
  const part = Math.min(Math.max(1, Math.floor(Number(params.part)) || 1), total);
  const resolution = via ? { via } : hit.via && hit.via !== "exact" ? { via: hit.via, ...(hit.resolved ? { resolved: hit.resolved } : {}) } : {};
  logRead("band_record", { record_id: uri, goods: true, ...(total > 1 ? { part, parts: total } : {}) },
    { ok: true, bytes: parts[part - 1].length, goods_view: view.state, classes: classes.length ? classes : "all", ...resolution });
  if (total === 1) return full;
  return `[band_record goods part ${part}/${total}. These goods are served in ${total} parts; the next part continues them.]\n${parts[part - 1]}`
    + (part < total ? `\n[end of goods part ${part}/${total} — part ${part + 1} is available with band_record {"record_id": "${uri}", "goods": true, "part": ${part + 1}}]` : "\n[end of the goods]");
}

function bandRecord(params = {}) {
  if (params.record_ids !== undefined) return bandRecords(params);
  if (params.goods === true) return bandRecordGoods(params);
  if (!RUN_DIR) return { isError: true, text: "ERROR: CLEAROTRON_BAND_RUN_DIR not set — band tools are wired per run by the driver." };
  const uri = String(params.record_id ?? "").trim();
  if (!uri) { logRead("band_record", { record_id: uri }, { ok: false, reason: "no-record-id" }); return { isError: true, text: "ERROR: record_id is required (the /mark/... uri from the band or the findings)." }; }
  const dir = join(RUN_DIR, "_records");
  const hit = resolveRecordFile(dir, uri);
  const available = hit.files ?? [];
  // A cite that resolved to more than one instance document: the model is told WHICH uris, so its next
  // call is exact. Never a silent pick between two documents, never a miss the reader cannot act on.
  if (hit.ambiguous) {
    logRead("band_record", { record_id: uri }, { ok: false, reason: "ambiguous", candidates: hit.ambiguous });
    return { isError: true, text: `"${uri}" names ${hit.ambiguous.length} fetched records in this run — the store holds them at registration-instance granularity: ${hit.ambiguous.join(", ")}. Call band_record again with the exact uri of the one you mean (read them all if the point turns on more than one). This is an ambiguity, NOT an absence: the documents are on file.` };
  }
  if (hit.file) {
    let text;
    // The document is on file and could NOT be read (permissions, a torn write, a directory in its
    // place). That is a real unopenable document, and it must land in the reading audit as one: before
    // this, the throw travelled to the model as an isError and left NO row in the log, so the run's
    // record of what it failed to read was silently short.
    try { text = readFileSync(hit.file, "utf8"); }
    catch (e) {
      logRead("band_record", { record_id: uri }, { ok: false, reason: "unreadable", fail: String(e?.message ?? e).slice(0, 120) });
      return { isError: true, text: `The record for "${uri}" IS on file for this run but could not be read (${String(e?.message ?? e).slice(0, 120)}). This is an unopened document, not a record without one: state it as an open Coverage-ledger row naming the record, never as an absent record and never as a clean.` };
    }
    // How the cite resolved rides the log: an `exact` hit is the model quoting the store's own key; any
    // other value is this ladder doing work, and the reading audit says which and to what.
    const resolution = hit.via === "exact" ? {} : { via: hit.via, ...(hit.resolved ? { resolved: hit.resolved } : {}) };
    const served = recordAsServed(text);
    text = served.text;
    const parts = splitAtLines(text, RESPONSE_CHARS);
    const total = parts.length;
    if (total === 1) {                                  // the common case — one part, no banner
      logRead("band_record", { record_id: uri }, { ok: true, bytes: text.length, ...resolution, ...served.audit });
      return text;
    }
    // An oversize official record serves in PARTS, as band_shape does: line-boundary splits, byte-identical
    // concatenation, and a banner that says the next part continues it.
    const part = Math.min(Math.max(1, Math.floor(Number(params.part)) || 1), total);
    logRead("band_record", { record_id: uri, part, parts: total }, { ok: true, bytes: parts[part - 1].length, total_bytes: text.length, ...resolution, ...served.audit });
    const head = `[band_record part ${part}/${total}. This record is served in ${total} parts; the next part continues it.]`;
    const tail = part < total
      ? `\n[end of part ${part}/${total} — part ${part + 1} is available with {"record_id": "${uri}", "part": ${part + 1}}]`
      : `\n[end of the record]`;
    return head + "\n" + parts[part - 1] + tail;
  }
  // ── BEFORE CALLING IT A MISS, ASK THE LEDGER — ─────────────────────────────────
  //
  // `_records/` is not where a fetch lands; it is where the end-of-run union puts what was fetched. So
  // an absence here means "not materialised yet", and this tool used to report it as "nothing was
  // fetched this run", which is a different claim and was false four times on a delivered round.
  const fromLedger = recordFromLedger(uri);
  if (fromLedger) {
    const served = recordAsServed(JSON.stringify(fromLedger, null, 2));
    const text = served.text;
    const parts = splitAtLines(text, RESPONSE_CHARS);
    if (parts.length === 1) {
      logRead("band_record", { record_id: uri }, { ok: true, bytes: text.length, via: "ledger", ...served.audit });
      return { type: "text", text };
    }
    const wanted = Number(params.part ?? 1);
    const part = Number.isInteger(wanted) && wanted >= 1 && wanted <= parts.length ? wanted : 1;
    logRead("band_record", { record_id: uri }, { ok: true, bytes: text.length, via: "ledger", part, parts: parts.length, ...served.audit });
    return { type: "text", text: `[record ${uri} — part ${part}/${parts.length}]\n` + parts[part - 1]
      + (part < parts.length ? `\n[end of part ${part}/${parts.length} — part ${part + 1} is available with {"record_id": "${uri}", "part": ${part + 1}}]` : "") };
  }

  // A GENUINE miss — neither materialised NOR in this run's ledger. Now the sentence below is true.
  // It stays an error, it stays in the reading audit with the reason that made it one, and it still says
  // what IS on file: the deferral this tool reports must stay visible for the real failures, or a dead
  // document reads back as a record that never had one.
  // The uri grammar is the same one screen-gate reads, and it does not cover every segment shape (a
  // 7+ character office segment parses nowhere). So this message never tells the model its uri is
  // wrong: it says what the resolver could not do, and what to do about it either way.
  //
  // WHAT IS ON FILE INSTEAD. Where the register's search answer listed goods for the record, they are served here
  // with the miss, each statement with its source and completeness, in parts as an official record's text is: a
  // whole statement on the search answer can decide a line's group, and no other tool serves its text. A fetch
  // that the register's call ledger records as failed is said to have failed; nothing else is.
  // A cite without its leading slash resolves on a hit; the miss reads it the same way, or it would lose the failed
  // fetch and the search answer's goods that the cite's record has.
  const parsed = hit.miss !== "unparsable-uri";
  const key = normalizeRecordUri(uri) || normalizeRecordUri(`/${String(uri ?? "").trim().replace(/^\/+/, "")}`);
  const bandRow = parsed && key ? bandRowFor(key) : null;
  if (bandRow) pagesNow = statusPages();
  const statements = bandRow ? rowGoods(bandRow, pagesNow) : null;
  const fetched = parsed ? runEvidence().fetches : null;
  const fetch = fetched && key ? (fetched.get(key) ?? fetched.get(key.split("/").pop())) : null;
  const failed = Boolean(fetch?.failed && !fetch.ok);
  const why = !parsed
    ? `"${uri}" did not parse as a record reference (expected /mark/<cc>/<id> — a full provider URL carrying one is fine) and no archived record matches it exactly. If the uri IS right, its shape is outside this tool's grammar: state the gap, never read it as a clean.`
    : statements
      ? `${failed ? `No official record is on file for "${uri}": a fetch of it failed this run.` : `No official record is on file for "${uri}".`} The register's search answer listed these goods. Their source and completeness are shown with each statement.`
      : failed ? `No official record is on file for "${uri}": a fetch of it failed this run.` : `No official record fetched for "${uri}" this run.`;
  const rest = `${available.length ? `Records on file (${available.length}): ${available.slice(0, 40).join(", ")}${available.length > 40 ? ", …" : ""}.` : "No records fetched yet."} This tool is read-only — it never fetches; a record you need but do not have is an honest gap to state, not a reason to guess.`;
  if (!statements) {
    logRead("band_record", { record_id: uri }, { ok: false, reason: hit.miss, ...(failed ? { fetch_failed: true } : {}) });
    return { isError: true, text: `${why} ${rest}` };
  }
  // A class whose goods text the merged band set aside is said as set aside, with no text: never an empty statement.
  const goodsLines = statements.map((g) => JSON.stringify(g.setAside ? { class: g.classes.join(",") || null, text: null, goods_from: SET_ASIDE_FROM }
    : { class: g.classes.join(",") || null, text: g.text,
      goods_from: g.cut ? "search answer, cut by the register" : g.unknown ? "search answer, completeness not established"
        : g.page ? registerPageLabel(g.page.question) : "search answer" }));
  const text = [why, ...goodsLines, rest].join("\n");
  const parts = splitAtLines(text, RESPONSE_CHARS);
  const wanted = Number(params.part ?? 1);
  const part = Number.isInteger(wanted) && wanted >= 1 && wanted <= parts.length ? wanted : 1;
  logRead("band_record", { record_id: uri }, { ok: false, reason: hit.miss, served: "search-answer-goods", bytes: text.length,
    ...(parts.length > 1 ? { part, parts: parts.length } : {}), ...(failed ? { fetch_failed: true } : {}) });
  if (parts.length === 1) return { isError: true, text };
  return { isError: true, text: `[record ${uri} — part ${part}/${parts.length}]\n` + parts[part - 1]
    + (part < parts.length ? `\n[end of part ${part}/${parts.length} — part ${part + 1} is available with {"record_id": "${uri}", "part": ${part + 1}}]` : "") };
}

// What `band_record` says of a class whose goods text the merged band set aside (named-band.mjs `rowAsHanded`).
const SET_ASIDE_FROM = "set aside from this run's band, outside the order's classes: not shown, and not the register listing no goods";

// The band row a record id names, from the band file, read once per server. null where the band holds none.
let bandRowsCache = null;
function bandRowFor(uri) {
  if (!bandRowsCache) {
    bandRowsCache = new Map();
    try {
      for (const r of loadJson(bandPath())?.enumerated ?? []) {
        const k = normalizeRecordUri(r?.record_id);
        if (k && !bandRowsCache.has(k)) bandRowsCache.set(k, r);
      }
    } catch { /* no band on file: nothing to serve beside the miss */ }
  }
  return bandRowsCache.get(normalizeRecordUri(uri)) ?? null;
}

// THE SHAPE'S GROUP PAGES ARE PLACEMENT'S. Placement owes every line a group lists a fate, so it is offered the
// group filter and told that a group is read page by page. No other stage owes the band a read, and a synthesis
// offered the same paged an exhausted group 2,498 times (measured on a test run, 2026-10-13). The driver sets
// CLEAROTRON_BAND_GROUPS for placement alone (stages.mjs GROUP_READING_STAGES); every other stage is offered
// the lookup without `group`, in the words every stage had before group pages existed. A group argument that
// arrives anyway is served as before: the offer changes, not what the tool answers.
const GROUP_PAGES = process.env.CLEAROTRON_BAND_GROUPS === "1";
// The same holds for the shape's own orders under the groups: placement reads them, and every other stage is
// served the shape without them (the owner's ruling, 2026-10-14). The one decision per concern is offered the group
// pages too, since it answers each group once, and is still served the shape without placement's orders: its session
// names it (stage-dispatch.mjs `stageSessionKey`). Each is removed with the space before it, inside
// its line, so no line moves and the line each listed mark is printed on, which `linesByPart` reads, still holds.
// (band-shape.mjs `withoutPlacementOrders` removes them, with the shape's other placement-only orders and its group-page commands.)
const PLACEMENT_ORDERS = GROUP_PAGES && !/-concern-decision(?:$|[-_.])/.test(SESSION);
const LOOKUP_DESCRIPTION = "Look up enumerated records in this run's frozen register band (read-only; logged to the reading audit). Filters AND together: record_id (exact uri), owner (substring), nice_class, tier (identical|near-identical|same-family|other|unclassifiable — classified against the shape's frozen targets), qid (exact plan-entry id — the plan-execution ledger join; a record surfaced by several slices matches under EVERY one of them), query (the _query slice that surfaced the record), text (substring of mark_text), status (substring), live_only, goods (words: records whose goods contain any of them, as whole words, singular or plural; a record with no goods on file matches too, and so does one with a class's goods text set aside where the rest holds none of the words), group (a, b, c, d, rest or no_goods: that list's lines in the shape's order, one per mark of an owner), limit (default 20, max 100), offset (default 0: where in the matching records or lines to start — a capped answer names the offset where the next page starts). On each record served, `goods_words` gives the client's goods words its goods hold, as the shape tests them (k of N: the words), or null where its goods cannot be read; `goods_from` says what those goods rest on: official record; official record, cut by the register; official record, completeness not established; official record, no goods listed; search answer; search answer, cut by the register; search answer, completeness not established; the register's own page, saved by research question <N>; fetch failed; or nothing held. The band row names omitted classes in `goods_set_aside`. When the goods served come from the trimmed search answer, `goods_from` names those omissions; a separately fetched official record may supply their wording. A saved goods-word result records the outcome of the shape's stated word test on the wording available when the band was merged. It supports grouping and order. It does not establish that the omitted goods are legally unrelated. `band_record` shows what wording is available to read now. The goods text is in band_record, except a set-aside class's text where no official record was fetched. Matching un-enumerated crowd descriptors ride along so a lookup can never mistake a counted-only zone for a clean.";
const LOOKUP_GROUP_CLAUSE = "group (a, b, c, d, rest or no_goods: that list's lines in the shape's order, one per mark of an owner), ";
const LOOKUP_OFFSET_GROUPS = "offset (default 0: where in the matching records or lines to start — a capped answer names the offset where the next page starts)";
const LOOKUP_OFFSET_BAND = "offset (default 0: where in the matching records to start — a capped answer names the offset where the next page starts)";
/** The lookup's description as a stage is offered it: whole where it reads the groups, without them elsewhere. PURE. */
const lookupDescription = (groupPages) => (groupPages ? LOOKUP_DESCRIPTION
  : LOOKUP_DESCRIPTION.replace(LOOKUP_GROUP_CLAUSE, "").replace(LOOKUP_OFFSET_GROUPS, LOOKUP_OFFSET_BAND));

serve({
  name: "band", version: "0.1.0",
  tools: [
    {
      name: "band_shape",
      description: "The deterministic shape of this run's merged register band: totals, mechanical tiers, the floors (every live in-class identical/near-identical record), each marked on its line in the band in the lawyer's order, class/status/registry/recency census, owner concentrations, crowd descriptors (with crowd-context joins) and blind spots. What it names can be looked up with band_lookup and band_record. A large shape is served in parts, and the end of each part names the next one. Every call is logged to the run's reading audit.",
      inputSchema: { type: "object", properties: { format: { type: "string", enum: ["md", "json"], description: "md (default, readable) or json (machine shape)" }, part: { type: "number", description: "1-based part number when the shape is served in parts (default 1)" } } },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      handler: bandShape,
    },
    {
      name: "band_lookup",
      description: lookupDescription(GROUP_PAGES),
      inputSchema: { type: "object", properties: {
        record_id: { type: "string" }, owner: { type: "string" }, nice_class: { type: "string" },
        tier: { type: "string", enum: SHAPE_TIERS }, qid: { type: "string" }, query: { type: "string" }, text: { type: "string" },
        status: { type: "string" }, live_only: { type: "boolean" }, goods: { type: "array", items: { type: "string" } },
        ...(GROUP_PAGES ? { group: { type: "string", enum: ["a", "b", "c", "d", "rest", "no_goods"] } } : {}),
        limit: { type: "number" }, offset: { type: "number" },
      } },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      handler: bandLookup,
    },
    {
      name: "band_record",
      description: "The OFFICIAL registry record the driver fetched into this run's _records/ for a given record_id (/mark/... uri) — the fetched document itself, for detail the band row does not carry. Cite the uri in whatever form the band, the findings or the provider gave you: case, a wrapping provider URL and the registration-instance suffix are all resolved to the same document. Read-only: it never fetches. A fetched record is served whole, every class. An unfetched record returns an honest miss listing what is on file, with the goods the register's search answer listed for it where it listed any, except the text of a class outside the order's classes, which this run's band set aside and names as set aside; a record that IS on file but cannot be opened says so — both are gaps to state, never records without documents. Every call is logged to the reading audit.",
      inputSchema: { type: "object", properties: { record_id: { type: "string", description: "the /mark/<cc>/<id> uri" }, part: { type: "number", description: "1-based part number when an oversize record is served in parts (default 1)" },
        record_ids: { type: "array", items: { type: "string" }, description: RECORD_IDS_DESCRIPTION },
        goods: { type: "boolean", description: GOODS_VIEW_DESCRIPTION } } },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      handler: bandRecord,
    },
  ],
});
