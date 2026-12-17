// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// grid-pages.mjs — which of a web grid's candidates were handed to the reviewer, and which were not.
//
// ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────────
//
// A large grid's candidates reach the reviewer in parts (perplexity-server.mjs, judgeBlock). The half was
// accepted when its notes had the right sections and its ledger accounted for every dictated cell: the
// ledger says what was COLLECTED, and nothing said what was SUPPLIED. Measured in testing, 2026-12-16 and
// 2026-12-17, with invented records on both engines' part sizes: a reviewer that read parts 1 and 2 of 12
// (28 of 160 cells) and wrote negative rows for those cells alone passed on its first attempt, through the
// merge, with no coverage gap and no repair.
//
// So the research server records each page at the moment it returns it, and the validator asks one
// question of that record: was every cell with candidates on a page this grid's reviewer was served?
//
// ── WHAT COUNTS AS SERVED ──────────────────────────────────────────────────────────────────────────
//
// A page the research tool returned, recorded by the tool, cell by cell. Nothing else. A shell print or a
// file open of the ledger is not credited: no record shows what of it reached the model.
//
// CREDIT BELONGS TO THE CONVERSATION THAT WAS SHOWN THE PAGE, AND TO THE CELL'S CONTENT. A served cell is recorded
// with a digest of its candidates and the conversation it was served to. It counts while a served row carries the same
// term, platform and digest, served to the conversation now writing the notes:
//   - a resumed turn (a warm patch, a resume after the wall) is the same conversation, and keeps its credit;
//   - a fresh attempt is a new conversation, and starts from nothing: it never received the pages an earlier one did,
//     and a fresh session that prints the saved ledger and writes rows is exactly the route this closes;
//   - a follow-up's new conversation carries the credit of the conversation whose work it follows (its notes stand),
//     so a closure follow-up is owed the pages of its own new cells, not the whole grid again.
// A cell whose candidates change is owed again whichever conversation saw it.
//
// ── WHEN THE REVIEWER IS NEVER SHOWN THEM ──────────────────────────────────────────────────────────
//
// After the stage's own attempts, the sweep accepts the work as it stands and records the cells that were
// never shown (recordUnreviewed). They are not ledger gaps: a gap is a cell never searched, and the
// coverage closure buys gaps again. These were searched, and nothing is bought for them.
//
// THE GATE IS ARMED BY THE SPEC'S OWN STAMP (`pages_required`), which every fresh spec carries. A spec
// written before it lacks the stamp, so a verdict on an archived run never flips.
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { driverDir } from "./run-record.mjs";

/** The folder the records live in, one below `_driver/`, where no reader takes a `.jsonl` for a stage's journal. */
export const GRID_PAGES_DIR = "grid-pages";

const SERVED_SUFFIX = ".served.jsonl";
const UNREVIEWED_SUFFIX = ".unreviewed.json";
const RECEIVED_SUFFIX = ".received.jsonl";

const stem = (ledgerPath) => basename(String(ledgerPath)).replace(/\.json$/, "");
const pagesDir = (runDir) => driverDir(runDir, GRID_PAGES_DIR);

/** Where the pages served for one ledger are recorded. The ledger sits in the run folder. */
export const servedPagesPath = (ledgerPath) => join(pagesDir(dirname(String(ledgerPath))), `${stem(ledgerPath)}${SERVED_SUFFIX}`);

/** Where the cells a sweep accepted unreviewed are recorded, for one ledger. */
export const unreviewedPath = (ledgerPath) => join(pagesDir(dirname(String(ledgerPath))), `${stem(ledgerPath)}${UNREVIEWED_SUFFIX}`);

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** One cell's identity: its term and platform, as the ledger joins them. PURE. */
export const pageCellKey = (term, platform) => `${norm(term)}|${norm(platform)}`;

/** The digest of one cell's candidates: a changed candidate list is a different cell to review. PURE. */
export const candidatesDigest = (candidates) =>
  createHash("sha256").update(JSON.stringify(Array.isArray(candidates) ? candidates : [])).digest("hex").slice(0, 16);

/** A cell as the record keeps it: key and digest, never its candidates. PURE. */
export const servedCell = (cell) => ({ key: pageCellKey(cell?.term, cell?.platform), digest: candidatesDigest(cell?.candidates) });

const credit = (c) => `${c.key}#${c.digest}`;

// ── THE CONVERSATION A SEAT'S NOTES ARE BEING WRITTEN IN ─────────────────────────────────────────
//
// The research server's session key is not a conversation: a stage's key is the same string on a fresh rerun as on the
// attempt before it. So the driver records, at each dispatch of a common-law seat, which conversation the turn is:
// `{ current, carried }`, beside the seat's other records. The tool stamps each page with `current`; the validator
// credits pages served to `current` or to one in `carried`.

const SEAT_FINDINGS_RE = /^common-law-findings(\.half-[a-z0-9]+)?\.md$/;

/** Where a seat's conversation is recorded, by its findings file. */
export const conversationPath = (findingsPath) =>
  join(pagesDir(dirname(String(findingsPath))), basename(String(findingsPath)).replace(/\.md$/, ".conversation.json"));

/** The findings file of the seat a grid ledger belongs to (a half's ledger and its closure ledgers alike), or null. PURE. */
export function seatFindingsOfLedger(ledgerPath) {
  const m = basename(String(ledgerPath)).match(/^common-law-grid(\.half-[a-z0-9]+)?(?:\.supp-[a-z0-9-]+)?\.json$/);
  return m ? join(dirname(String(ledgerPath)), `common-law-findings${m[1] ?? ""}.md`) : null;
}

/** The seat's recorded conversation, or null when none is recorded. */
export function readConversation(findingsPath) {
  if (!findingsPath) return null;
  try {
    const c = JSON.parse(readFileSync(conversationPath(findingsPath), "utf8"));
    return typeof c?.current === "string" ? { current: c.current, carried: Array.isArray(c.carried) ? c.carried.filter((x) => typeof x === "string") : [] } : null;
  } catch { return null; }
}

/**
 * Record, at a dispatch, which conversation the turn is, for a common-law seat; any other stage is left alone. `files`
 * are the stage's expected outputs. A resumed turn keeps the conversation it resumes. A fresh turn starts a new one,
 * carrying nothing, except a follow-up's: its first attempt carries the credit of the conversation it follows (and what
 * that one carried), and its later attempts carry the same, never their failed predecessor's. Returns what was recorded.
 * When the record cannot be written it is removed, so a fresh turn can never read as its predecessor.
 */
export function beginConversation(files, { resumed = false, followup = false, attempt = 1, key = null, now = () => new Date().toISOString() } = {}) {
  const findings = (Array.isArray(files) ? files : [files]).find((f) => SEAT_FINDINGS_RE.test(basename(String(f ?? ""))));
  if (!findings) return null;
  const prior = readConversation(findings);
  if (resumed && prior) return prior;
  const carried = !followup || !prior ? []
    : attempt === 1 ? [...new Set([...prior.carried, prior.current])]
    : prior.carried;
  const next = { current: `${key ?? "seat"}#${attempt}#${randomUUID().slice(0, 8)}`, carried };
  const p = conversationPath(findings);
  try {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(`${p}.tmp`, JSON.stringify({ ts: now(), ...next, resumed: false, followup: Boolean(followup), attempt }, null, 2) + "\n");
    renameSync(`${p}.tmp`, p);
    return next;
  } catch {
    try { rmSync(p, { force: true }); } catch { /* nothing more can be done; the next read finds no record or this one */ }
    return null;
  }
}

/**
 * Record one page the research tool is returning. `layout` is every part's cells under the split this
 * reply belongs to, so a validator can name the parts still unread by number. Best-effort: a failed write
 * never fails the lookup, and leaves the page uncredited, which errs toward asking for it again.
 */
export function recordServedPage({ ledgerPath, part, total, cells, layout = null, session = null, agent = null, bytes = null, cut = null,
  conversation = readConversation(seatFindingsOfLedger(ledgerPath))?.current ?? null, now = () => new Date().toISOString() }) {
  try {
    const p = servedPagesPath(ledgerPath);
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, JSON.stringify({
      id: randomUUID().slice(0, 12), ts: now(), part, total,
      ...(Number.isFinite(bytes) ? { bytes } : {}), ...(Number.isFinite(cut) ? { cut } : {}),
      // A REPLY PAST THE ENGINE'S CUT IS NOT CREDITED: the engine shows the model only its start and end, or serves it in
      // pieces the model may not all fetch. Its cells are recorded, so the record says what was sent, and earn nothing.
      ...(Number.isFinite(bytes) && Number.isFinite(cut) && bytes > cut ? { overCut: true } : {}),
      cells: (cells ?? []).map(servedCell),
      ...(layout ? { layout: layout.map((page) => page.map((c) => pageCellKey(c.term, c.platform))) } : {}),
      ...(session ? { session } : {}), ...(agent ? { agent } : {}), conversation,
    }) + "\n");
  } catch { /* best-effort — see the doc block */ }
}

function readRows(file) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch { return []; }
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { /* a torn last line credits nothing */ }
  }
  return rows;
}

/**
 * Every cell this run's reviewers were served or the sweep accepted unreviewed, as `key#digest`, over
 * every ledger's record: a cell shown under a half's ledger is the same cell in the merged one.
 */
export function accountedCells(runDir) {
  // `shown`: each credit, with the conversations it was served to (null: served with no conversation on record).
  const out = { shown: new Map(), sentAny: new Set(), unreviewed: new Set(), layouts: [], status: new Map(), served: false };
  let names = [];
  try { names = readdirSync(pagesDir(runDir)); } catch { return out; }
  // What each turn's session record showed of the pages served in it (markReceivedPages): a page a readable record shows
  // was never received earns nothing.
  for (const name of names) if (name.endsWith(RECEIVED_SUFFIX)) for (const r of readRows(join(pagesDir(runDir), name))) if (r?.id && r?.status) out.status.set(r.id, r.status);
  for (const name of names.sort()) {
    const file = join(pagesDir(runDir), name);
    if (name.endsWith(SERVED_SUFFIX)) {
      for (const row of readRows(file)) {
        out.served = true;
        for (const c of Array.isArray(row?.cells) ? row.cells : []) if (c?.key && c?.digest) out.sentAny.add(credit(c));
        if (row?.overCut !== true && out.status.get(row?.id) !== "unreceived") for (const c of Array.isArray(row?.cells) ? row.cells : []) {
          if (!c?.key || !c?.digest) continue;
          if (!out.shown.has(credit(c))) out.shown.set(credit(c), new Set());
          out.shown.get(credit(c)).add(typeof row.conversation === "string" ? row.conversation : null);
        }
        if (Array.isArray(row?.layout)) out.layouts.push({ ledger: name.slice(0, -SERVED_SUFFIX.length), total: row.total, layout: row.layout });
      }
    } else if (name.endsWith(UNREVIEWED_SUFFIX)) {
      try {
        for (const c of JSON.parse(readFileSync(file, "utf8"))?.cells ?? []) if (c?.key && c?.digest) out.unreviewed.add(credit(c));
      } catch { /* an unreadable record accounts for nothing */ }
    }
  }
  return out;
}

/**
 * The cells this run's sweep accepted as never served to their review, by `term|platform` key, over every ledger, each with
 * how: never served to any conversation, or served only to an earlier one. The
 * downstream trace reads them as unexplained whatever row the notes give them: a row for a cell the review was never
 * served is not its ruling (commonlaw-carry.mjs).
 */
export function unreviewedCellKeys(runDir) {
  // key → how it went unreviewed: "never" (no conversation was served it) or "earlier-conversation". null when the run
  // holds no record of pages at all: whether anything went unreviewed is then unknown, never "none".
  const out = new Map();
  let names = [];
  try { names = readdirSync(pagesDir(runDir)); } catch { return null; }
  if (!names.some((n) => n.endsWith(SERVED_SUFFIX) || n.endsWith(UNREVIEWED_SUFFIX))) return null;
  for (const name of names) {
    if (!name.endsWith(UNREVIEWED_SUFFIX)) continue;
    try { for (const c of JSON.parse(readFileSync(join(pagesDir(runDir), name), "utf8"))?.cells ?? []) if (c?.key) out.set(c.key, ["earlier-conversation", "unreceived"].includes(c.seen) ? c.seen : "never"); }
    catch { /* an unreadable record names nothing */ }
  }
  return out;
}

/** The cells of a ledger the reviewer is owed: every cell with candidates, as the research tool pages them. PURE. */
export function cellsOwed(ledgerRaw) {
  const parsed = typeof ledgerRaw === "string" ? JSON.parse(ledgerRaw) : ledgerRaw;
  const batches = Array.isArray(parsed) ? parsed : [parsed];
  const out = [], seen = new Set();
  for (const b of batches) for (const c of Array.isArray(b?.cells) ? b.cells : []) {
    if (!c || !Array.isArray(c.candidates) || !c.candidates.length) continue;
    const cell = servedCell(c);
    if (seen.has(credit(cell))) continue;
    seen.add(credit(cell));
    out.push({ term: c.term, platform: c.platform, ...cell });
  }
  return out;
}

/**
 * The cells of this ledger no reviewer was shown and the sweep has not accepted as unreviewed, and the
 * parts that hold them under the last split recorded for this ledger. `parts` is null when no split is on
 * record for these cells: then the reviewer is told to read the grid from its first part.
 */
export function unshownCells(runDir, ledgerPath, ledgerRaw) {
  const owed = cellsOwed(ledgerRaw);
  if (!owed.length) return { unshown: [], parts: null, total: null };
  const acc = accountedCells(runDir);
  // The conversations whose pages count for the seat writing these notes; with none on record, pages served with none.
  const conv = readConversation(seatFindingsOfLedger(ledgerPath));
  const counts = conv ? new Set([conv.current, ...conv.carried]) : new Set([null]);
  const shownHere = (c) => [...(acc.shown.get(credit(c)) ?? [])].some((x) => counts.has(x));
  const unshown = owed.filter((c) => !shownHere(c) && !acc.unreviewed.has(credit(c)))
    // A cell another conversation was served is still unread here: the review writing these notes never received it.
    // …and one sent but never received (its session record shows no result) is told apart from one never sent at all.
    .map((c) => ({ ...c, seen: acc.shown.has(credit(c)) ? "earlier-conversation" : acc.sentAny.has(credit(c)) ? "unreceived" : "never" }));
  if (!unshown.length) return { unshown, parts: null, total: null };
  const keys = new Set(unshown.map((c) => c.key));
  const own = acc.layouts.filter((l) => l.ledger === stem(ledgerPath)).at(-1);
  if (!own) return { unshown, parts: null, total: null };
  const parts = own.layout.map((page, i) => (page.some((k) => keys.has(k)) ? i + 1 : null)).filter(Boolean);
  // A cell on no part of that split was never paged under it (the ledger changed since): start from part 1.
  const onLayout = new Set(own.layout.flat());
  if (unshown.some((c) => !onLayout.has(c.key))) return { unshown, parts: null, total: own.total };
  return { unshown, parts, total: own.total };
}

/**
 * The validator's arm: null when every owed cell is accounted, else the failure reason. The token names the
 * unread parts by number, `grid_pages_unread:3,4,5/12`, or `grid_pages_unread:all` when no split of this
 * ledger's cells is on record, followed by how many cells were not shown.
 */
export function pagesUnreadReason(runDir, ledgerPath, ledgerRaw) {
  const { unshown, parts, total } = unshownCells(runDir, ledgerPath, ledgerRaw);
  if (!unshown.length) return null;
  const where = parts && parts.length ? `${parts.join(",")}/${total}` : "all";
  const earlier = unshown.filter((c) => c.seen === "earlier-conversation").length;
  return `grid_pages_unread:${where} (${unshown.length} of ${cellsOwed(ledgerRaw).length} cells with candidates not served to this review`
    + `${earlier ? `; ${earlier} of them were served to an earlier conversation, which this one is not` : ""})`;
}

/**
 * The ledgers a seat is owed pages for: its main ledger, and each coverage-closure ledger beside it whose own spec
 * carries the stamp (a closure follow-up searches new cells, and its review is owed them like any other). `main` is the
 * main ledger's path; a closure ledger is `<main stem>.supp-<tag>.json`, its spec `_driver/<spec stem>.supp-<tag>.json`.
 */
export function closureLedgersOf(main, mainSpecPath) {
  const dir = dirname(String(main)), base = stem(main), specBase = basename(String(mainSpecPath)).replace(/\.json$/, "");
  let names = [];
  try { names = readdirSync(dir); } catch { return []; }
  const out = [];
  for (const n of names.sort()) {
    const m = n.match(new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.supp-([a-z0-9-]+)\\.json$`));
    if (!m) continue;
    let spec = null;
    try { spec = JSON.parse(readFileSync(join(dirname(String(mainSpecPath)), `${specBase}.supp-${m[1]}.json`), "utf8")); } catch { /* no spec: not armed */ }
    if (spec?.pages_required === true) out.push(join(dir, n));
  }
  return out;
}

/** The validator's arm over a seat's main ledger and its armed closure ledgers: the first reason found, or null. */
export function seatPagesUnreadReason(runDir, mainLedgerPath, mainLedgerRaw, mainSpecPath) {
  const first = pagesUnreadReason(runDir, mainLedgerPath, mainLedgerRaw);
  if (first) return first;
  for (const supp of closureLedgersOf(mainLedgerPath, mainSpecPath)) {
    let raw;
    try { raw = readFileSync(supp, "utf8"); } catch { continue; }   // a closure ledger not written yet owes nothing
    let reason = null;
    try { reason = pagesUnreadReason(runDir, supp, raw); } catch { continue; }   // its own gates judge a torn ledger
    if (reason) return reason;
  }
  return null;
}

/**
 * The sweep's last resort: record the cells still unshown as accepted unreviewed, so the work as it stands
 * is kept and delivered. Returns the cells it recorded. Written whole, by rename.
 */
export function recordUnreviewed(runDir, ledgerPath, ledgerRaw, { reason = "not reviewed", now = () => new Date().toISOString() } = {}) {
  const { unshown } = unshownCells(runDir, ledgerPath, ledgerRaw);
  if (!unshown.length) return [];
  const p = unreviewedPath(ledgerPath);
  let prior = [];
  try { prior = JSON.parse(readFileSync(p, "utf8"))?.cells ?? []; } catch { /* none yet */ }
  // `seen` keeps apart a cell no review was ever sent ("never"), one sent whose session record shows it never arrived
  // ("unreceived"), and one an earlier conversation received while the conversation whose notes were kept did not
  // ("earlier-conversation"): unseen results, and a review that is unknown.
  const cells = [...prior, ...unshown.map(({ term, platform, key, digest, seen }) => ({ term, platform, key, digest, seen }))];
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, JSON.stringify({ ts: now(), reason, cells }, null, 2) + "\n");
  renameSync(`${p}.tmp`, p);
  return unshown;
}

// ── WHAT THE TURN'S OWN SESSION RECORD SHOWS IT RECEIVED ────────────────────────────────────────────
//
// The served record says what the tool returned. Right after each turn of a common-law seat, and before the turn is judged,
// the pages served to that seat during the turn are looked for in the turn's saved session record by their closing line:
//   received    the record carries the page's result;
//   unreceived  the record is readable and does not (a call killed mid-reply): the page earns no credit, and the page
//               ids are kept so every later check subtracts them;
//   unverified  no readable record (none kept, under the disk floor, or cut short): credited, and counted apart.
// A page served twice is matched to the results by order: the first k of n are received where the record shows k.

const endMarker = (row) => (row.total > 1 ? `end of part ${row.part}/${row.total}` : "the whole result:");

/** The rows served to `findingsPath`'s seat (its main and closure ledgers) since `since` (ISO), oldest first. */
function servedToSeatSince(findingsPath, since) {
  const seat = basename(String(findingsPath ?? "")).match(SEAT_FINDINGS_RE);
  if (!seat) return null;
  const ledgerStem = `common-law-grid${seat[1] ?? ""}`;
  const dir = pagesDir(dirname(String(findingsPath)));
  let names = [];
  try { names = readdirSync(dir); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!n.endsWith(SERVED_SUFFIX)) continue;
    const ledger = n.slice(0, -SERVED_SUFFIX.length);
    if (ledger !== ledgerStem && !ledger.startsWith(`${ledgerStem}.supp-`)) continue;
    for (const row of readRows(join(dir, n))) if (row?.id && String(row?.ts ?? "") >= since) out.push(row);
  }
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

/**
 * Mark the pages served to a seat's turn from that turn's session record, and keep the marks beside the seat's records.
 * `files` are the stage's outputs (a non-common-law stage is left alone), `stream` the turn's `{ file, present, reason }`,
 * `since` the turn's dispatch (ISO), `lines` the record reader (engine/session-record.mjs streamLines). Returns
 * `{ received, unreceived, unverified, unreceivedIds }`, or null when nothing was served to the seat in the turn. Never throws.
 */
export function markReceivedPages(files, stream, { since, lines, now = () => new Date().toISOString() }) {
  try {
    const findings = (Array.isArray(files) ? files : [files]).find((f) => SEAT_FINDINGS_RE.test(basename(String(f ?? ""))));
    if (!findings) return null;
    const served = servedToSeatSince(findings, since);
    if (!served?.length) return null;
    const readable = Boolean(stream?.file) && stream.present === true && !stream.reason;
    const found = new Map();
    if (readable) {
      const markers = new Set(served.map(endMarker));
      for (const k of markers) found.set(k, 0);
      for (const line of lines(stream.file)) {
        const text = line.toString("utf8");
        for (const k of markers) for (let at = text.indexOf(k); at >= 0; at = text.indexOf(k, at + k.length)) found.set(k, found.get(k) + 1);
      }
    }
    const used = new Map();
    const marks = served.map((row) => {
      if (!readable) return { id: row.id, status: "unverified" };
      const k = endMarker(row), n = used.get(k) ?? 0;
      used.set(k, n + 1);
      return { id: row.id, status: n < found.get(k) ? "received" : "unreceived" };
    });
    const p = join(pagesDir(dirname(String(findings))), basename(String(findings)).replace(/\.md$/, RECEIVED_SUFFIX));
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, marks.map((m) => JSON.stringify({ ts: now(), ...m })).join("\n") + "\n");
    const count = (st) => marks.filter((m) => m.status === st).length;
    return { received: count("received"), unreceived: count("unreceived"), unverified: count("unverified"),
      unreceivedIds: marks.filter((m) => m.status === "unreceived").map((m) => m.id) };
  } catch { return null; }
}

/**
 * The run's web-review counts by cell, over a ledger (the merged one, for the trace): each cell with candidates is
 * `received` (a served page its session record shows), `unverified` (served, no readable record), `knownUnseen` (served,
 * the record shows it never arrived), `neverServed` or `notReviewedHere` (kept as not reviewed after the attempts), or
 * `unaccounted`. null when the run holds no served record at all (a spec without the stamp, an archived run): unknown,
 * never a count of none.
 */
export function seatPageCounts(runDir, ledgerRaw) {
  const acc = accountedCells(runDir);
  if (!acc.served) return null;
  const byCredit = new Map();
  let names = [];
  try { names = readdirSync(pagesDir(runDir)); } catch { return null; }
  for (const n of names) if (n.endsWith(SERVED_SUFFIX)) for (const row of readRows(join(pagesDir(runDir), n))) {
    const st = row?.overCut === true ? "unreceived" : (acc.status.get(row?.id) ?? "unverified");
    for (const c of Array.isArray(row?.cells) ? row.cells : []) {
      const k = credit(c), had = byCredit.get(k);
      if (had !== "received") byCredit.set(k, st === "received" ? "received" : had === "unverified" || st === "unverified" ? "unverified" : "unreceived");
    }
  }
  const unrev = unreviewedCellKeys(runDir);
  const out = { cells: 0, received: 0, unverified: 0, knownUnseen: 0, neverServed: 0, notReviewedHere: 0, unaccounted: 0 };
  for (const c of cellsOwed(ledgerRaw)) {
    out.cells++;
    const how = unrev?.get(c.key);
    if (how === "never") out.neverServed++;
    else if (how === "earlier-conversation") out.notReviewedHere++;
    else if (how === "unreceived") out.knownUnseen++;
    else { const st = byCredit.get(credit(c)); if (st === "received") out.received++; else if (st === "unverified") out.unverified++; else if (st === "unreceived") out.knownUnseen++; else out.unaccounted++; }
  }
  return out;
}

/**
 * THE COUNTS THE WEB REVIEW'S COVERAGE ROW STATES, from the run's own record, over a ledger (the merged one): `withResults`,
 * the searches (cells) that returned results, and `notReviewed`, those of them the sweep recorded as not reviewed (never
 * served, never received, or served only to an earlier conversation). A search that did not run has no results, so it is
 * never counted here; it keeps its own line. null when nothing can be proved: neither a record of pages served nor a
 * not-reviewed record (a run from before the record, or one whose spec did not ask for it), or a not-reviewed record that
 * cannot be read. PURE but for reads.
 */
export function webReviewCounts(runDir, ledgerRaw) {
  let names = [];
  try { names = readdirSync(pagesDir(runDir)); } catch { return null; }
  // A record is a served-pages file OR a not-reviewed one: a review served nothing at all has only the second, and it is
  // the case this row exists for.
  if (!names.some((n) => n.endsWith(SERVED_SUFFIX) || n.endsWith(UNREVIEWED_SUFFIX))) return null;
  for (const n of names) if (n.endsWith(UNREVIEWED_SUFFIX)) {
    try { if (!Array.isArray(JSON.parse(readFileSync(join(pagesDir(runDir), n), "utf8"))?.cells)) return null; } catch { return null; }
  }
  const unrev = unreviewedCellKeys(runDir) ?? new Map();
  // One search is one cell (term × platform), however many times its results were written: counted once.
  const searches = [...new Set(cellsOwed(ledgerRaw).map((c) => c.key))];
  return { withResults: searches.length, notReviewed: searches.filter((k) => unrev.has(k)).length };
}
