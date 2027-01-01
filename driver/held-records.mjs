// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// held-records.mjs — a register record this run holds, found by the uri a step cites, and what it says it is. The band
// tools serve it to a reading step, and the driver serves the decision the goods of the records each concern holds, from
// the same document, so the two cannot disagree about which record a cite names.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { paths, readJson } from "./run-record.mjs";
import { normalizeRecordUri } from "./registry-fidelity.mjs";
import { recordBodyFromLog } from "../providers/_shared/ledger.mjs";
import { recordGoodsAsRegistered, recordGoodsView, untaggedIsEnglish } from "./record-goods.mjs";

// A3 (addendum 2026-07-30): the READER lowercases the incoming uri — reader-side ONLY. The archived
// store is lowercase by construction (writeRecordArtifacts receives the run's canonical lowercase uris,
// and readRecordArtifacts lowercases on the way back), but the uri arriving HERE is MODEL-CITED text —
// findings/band prose quotes "/mark/US/…" in whatever case the narrative used — and the case-preserving
// read turned every such cite into a false MISS: a record sitting in _records/ the whole time reported
// as an honest coverage gap. Do NOT "re-converge" this expression with the writer's in
// registry-fidelity.mjs (they look identical apart from the fold, which is exactly how the defect
// shipped): the writer keeps the store's canonical case, the reader folds what the model typed. The
// uppercase-uri regression test in test/band-server.test.mjs pins this asymmetry.
const recordUriFile = (uri) => String(uri ?? "").toLowerCase().replace(/^\/mark\//, "").replace(/[^a-z0-9]+/g, "-") + ".json";

// ── resolving a MODEL-CITED reference to the archived document ───────────────────────────────────────
// The filename above is a lossy squash of ONE exact uri string, and the digest does not type exact uri
// strings: it quotes what the band prose, the findings table or a provider page gave it. Every form
// below is the same document and only the first one resolved before this ladder:
//   /mark/ae/900001                       the bare uri (the only form that resolved) → ae-900001.json
//   https://register.example/mark/ae/900001   a provider URL
//   `/mark/ae/900001`, "…/mark/ae/900001."    a cite carrying markdown/punctuation
//   /mark/ch/90001  vs  ch-90001-2014.json    the store holds the registration-INSTANCE uri while
//                                             judgment cites the record (`findScreenGateViolations` in screen-gate.mjs — a
//                                             false hard-halt, the same fact at a different
//                                             granularity)
// So: canonicalise the CITE through normalizeRecordUri (registry-fidelity.mjs) — the canonical form
// pipeline, recall-reconciliation and presence-reconciliation already join on, and the
// same idea screen-gate.mjs re-implements as its own `toGateUri` fold — then resolve it against the
// directory. A fifth copy of that idea is the last thing this defect class needs. The FILENAME
// transform stays local and stays asymmetric to the writer's (the A3 note above); what is shared is the
// uri canonicaliser, which is a pure string function — no vendor call and no vendor-shaped path enters
// the reading layer through it, so the server stays provider-neutral by construction.
//
// An instance expansion is only ever accepted when the artifact's own embedded `_uri` canonicalises to
// the cite: the squash conflates "-" and "/", so a filename-prefix match alone would serve
// /mark/cn/37554073-42 to a cite of /mark/cn/37554073 — a WRONG document, which is worse than the miss
// it replaces. A legacy artifact carrying no `_uri` therefore resolves on its exact name only.
// Two instance documents under one cite is an ANSWERED ambiguity (both named), never a silent pick.
const listRecordFiles = (dir) => { try { return readdirSync(dir).filter((f) => f.endsWith(".json")).sort(); } catch { return []; } };

/** Resolve `uri` (as the model typed it) to an archived record file.
 *  → {file, via, resolved?} | {ambiguous: [uri…], files} | {miss: <reason>, files}. Never throws. */
export function resolveRecordFile(dir, uri) {
  const files = listRecordFiles(dir);
  const names = [recordUriFile(uri)];
  // "" when the cite names no /mark/ record at all; the second form recovers a leading slash the model
  // dropped ("record mark/us/90000001"), which the canonicaliser requires.
  const canon = normalizeRecordUri(uri) || normalizeRecordUri(`/${uri.replace(/^\/+/, "")}`);
  if (canon && recordUriFile(canon) !== names[0]) names.push(recordUriFile(canon));
  for (const [i, name] of names.entries()) {
    const via = i === 0 ? "exact" : "canonical";
    if (existsSync(join(dir, name))) return { file: join(dir, name), via, files };
    // …and the same name in another CASE: the writer (registry-fidelity.mjs) keeps the store's case
    // while this reader folds, so an upper-case-keyed archive would be invisible to a folded read.
    const ci = files.filter((f) => f.toLowerCase() === name);
    if (ci.length === 1) return { file: join(dir, ci[0]), via: `${via}-case`, files };
  }
  if (!canon) return { miss: "unparsable-uri", files };
  const base = recordUriFile(canon).slice(0, -".json".length);
  const confirmed = [];
  for (const f of files) {
    if (!f.toLowerCase().startsWith(base + "-")) continue;   // an instance suffix, or an unrelated id
    let body;
    try { body = readJson(join(dir, f)); } catch { continue; }
    if (typeof body?._uri === "string" && normalizeRecordUri(body._uri) === canon)
      confirmed.push({ file: join(dir, f), uri: body._uri });
  }
  if (confirmed.length === 1) return { file: confirmed[0].file, via: "instance", resolved: confirmed[0].uri, files };
  if (confirmed.length > 1) return { ambiguous: confirmed.map((c) => c.uri), files };
  return { miss: "not-fetched", files };
}

/** What a record body says it is: its mark, owner and status, where it names them. PURE. */
export const headOf = (b) => {
  const one = (v) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : typeof v?.name === "string" ? v.name : null);
  return { mark: one(b?.markText ?? b?.trademark ?? b?.mark_text), owner: one(b?.owner ?? b?.owner_name), status: one(b?.statusText ?? b?.status) };
};

/**
 * The body this run holds for `uri`: its archived record (`_records/`), else the run's own record ledger, which the
 * fetches write through. { body, via } where held, { ambiguous: [uri…] } where the cite names several instances, else
 * { miss: <reason> }, the same reasons band_record logs. IMPURE (reads the run's files). Never throws.
 */
export function heldRecordBody(runDir, uri) {
  const hit = resolveRecordFile(join(runDir, "_records"), String(uri ?? "").trim());
  if (hit.ambiguous) return { ambiguous: hit.ambiguous };
  let text = null, via = null;
  if (hit.file) { try { text = readFileSync(hit.file, "utf8"); via = hit.via; } catch { return { miss: "unreadable" }; } }
  else {
    let fromLedger = null;
    try { fromLedger = recordBodyFromLog(paths(runDir).registerRecordBodies, uri); } catch { fromLedger = null; }
    if (fromLedger) { text = JSON.stringify(fromLedger); via = "ledger"; }
  }
  if (text == null) return { miss: hit.miss ?? "not-fetched" };
  try { return { body: JSON.parse(text), via }; } catch { return { miss: "unreadable" }; }
}

/** The order's classes as the band shape names them, [] when it names none. IMPURE (reads the shape). */
export function orderedClassesOf(runDir) {
  try {
    const shape = readJson(paths(runDir).bandShape);
    return Array.isArray(shape?.in_scope_classes) ? shape.in_scope_classes.map((c) => String(c)) : [];
  } catch { return []; }
}

// ── WHAT KIND OF FILING A RECORD IS, from the record itself ──────────────────────────────────────────────────────────
//
// The ruled read is written for a live registration (ruled-text.md, weighing.md): a page, an application and a record
// that is not live are weighed under the ordinary rules. The record's own status says which it is, read in this order
// (design's read, for the ruled read's scope only; liveness everywhere else is read as before):
//   1. a registration word (registered, granted, protected or renewed, in any form) under negation (not, never, no longer,
//      or non or un, joined, hyphenated or spaced) is not a live registration;
//   2. a word that ends a right means not live, unless it is qualified as pending, partial, requested, or under or subject
//      to proceedings, the qualifier before it or after it ("cancellation pending", "pending cancellation", "partial
//      refusal", "partially refused", "request for cancellation", "invalidity action filed"): such a phrase is set aside
//      whole, its qualifier included, and the rest of the status decides;
//   3. a registration word is a registration;
//   4. filed, pending, published, under examination, opposed or application is an application;
//   5. anything else, a status left empty by step 2 included, is unknown, and is read as a live registration.
const REGISTRATION_STEM = "(?:regist\\w*|grant\\w*|protect\\w*|renew\\w*)";
const NEGATED_REGISTRATION = [
  new RegExp(`\\b(?:not|never|no\\s+longer)\\s+(?:(?:yet|been|be|a|an|the|any|or|nor)\\s+)*${REGISTRATION_STEM}`, "i"),
  new RegExp(`\\b(?:non|un)[\\s-]?${REGISTRATION_STEM}`, "i"),
];
const ENDING = "(?:expir\\w*|invalid\\w*|dead|abandon\\w*|cancel\\w*|withdraw\\w*|laps\\w*|remov\\w*|refus\\w*|reject\\w*|surrender\\w*|inactiv\\w*|ended)";
const ENDING_TAIL = "(?:\\s+(?:action|proceedings?|request|claim|application))?";
const QUALIFIED_ENDING = [
  // the qualifier first: "pending cancellation", "partial refusal", "partially refused", "request for cancellation",
  // "subject to cancellation proceedings", "pending invalidity action"
  new RegExp(`\\b(?:pending|partial(?:ly)?|requested|request(?:\\s+for)?|under|subject\\s+to)\\s+(?:(?:a|an|the)\\s+)?${ENDING}${ENDING_TAIL}(?:\\s+(?:filed|pending|requested))?\\b`, "gi"),
  // the qualifier after: "cancellation pending", "cancellation requested", "invalidity action filed", "refused in part",
  // "cancellation under proceedings"
  new RegExp(`\\b${ENDING}${ENDING_TAIL}\\s+(?:pending|requested|filed|in\\s+part|partially|under\\s+proceedings?|subject\\s+to\\s+proceedings?)\\b`, "gi"),
];
const NOT_LIVE_WORD = new RegExp(`\\b${ENDING}\\b`, "i");
// A registration in step 3 is the filing's own word for its state: an application "for registration" names none.
const REGISTRATION_WORD = /\b(registered|granted|protected|renewed)\b/i;
const APPLICATION_WORD = /\b(filed|pending|published|under examination|opposed|application)\b/i;
export const FILING_KINDS = Object.freeze(["registration", "application", "not-live", "unknown"]);
/** The kind of filing a status names, for the ruled read's scope: `registration`, `application`, `not-live` or `unknown`. PURE. */
export function filingKind(status) {
  const s = String(status ?? "").trim();
  if (!s) return "unknown";
  if (NEGATED_REGISTRATION.some((re) => re.test(s))) return "not-live";
  let rest = s;
  for (const re of QUALIFIED_ENDING) rest = rest.replace(re, " ");
  if (NOT_LIVE_WORD.test(rest)) return "not-live";
  if (REGISTRATION_WORD.test(rest)) return "registration";
  if (APPLICATION_WORD.test(rest)) return "application";
  return "unknown";
}
/** A filing the ruled read is written for: a registration, or one whose record does not say (design's read). PURE. */
export const isLiveRegistration = (kind) => kind === "registration" || kind === "unknown";
/** What the decision is served beside a filing whose record gives no status (design's text). */
export const STATUS_NOT_STATED = "not stated in the record this run holds";

// ── A QUOTED TERM IS FOUND IN ITS OWN FILING ─────────────────────────────────────────────────────────────────────────
//
// A level that rests on a registration quotes, for each, the term of its goods nearest the client's offer. The driver
// checks only that the words are that filing's own. Letter case, spacing, punctuation, quotation marks and the goods
// view's own markers are ignored. A quote in pieces joined by an ellipsis is found when its pieces sit in order within one
// statement, in any language the record holds, with any later pieces in the fields the record holds beside its goods
// that limit them; or all within one such field. Never across two statements, which could tie a term to a limit that does
// not govern it, and never in another filing (design's rule). It never reads whether the offer falls within the term.
const VIEW_MARKERS = [/\[this statement continues in the next part\]/gi, /\[this statement continues from the previous part\]/gi];
const ELLIPSIS = /\s*(?:\u2026|\.{3,})\s*/;
/** A text as the quote check compares it. PURE. */
export function quoteForm(text) {
  let t = String(text ?? "");
  for (const re of VIEW_MARKERS) t = t.replace(re, " ");
  return t.toLowerCase().normalize("NFKC").replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
}
/** Where piece `p` sits in `t` from `at`, whole words only; -1 where it does not. PURE. */
const findFrom = (t, p, at) => { const i = ` ${t} `.indexOf(` ${p} `, at); return i < 0 ? -1 : i + p.length + 1; };
/** How many of `pieces`, from the first, sit in order in `t`. PURE. */
const leading = (t, pieces) => { let at = 0, n = 0; for (const p of pieces) { const next = findFrom(t, p, at); if (next < 0) break; at = next; n++; } return n; };
/** Whether `pieces` all sit in order across `fields`, each piece within one field, later pieces never in an earlier field. PURE. */
const inOrderAcross = (fields, pieces) => {
  let f = 0, at = 0;
  for (const p of pieces) {
    let found = false;
    for (; f < fields.length; f++, at = 0) { const next = findFrom(fields[f], p, at); if (next >= 0) { at = next; found = true; break; } }
    if (!found) return false;
  }
  return true;
};
/**
 * Whether `quote` is the filing's own: its ellipsis pieces in order within one of `statements`, any later pieces in
 * `limits`; or all within one of `limits`. A bare list of texts is read as statements with no limit fields. PURE.
 */
export function quoteFound(quote, filing = []) {
  const pieces = String(quote ?? "").split(ELLIPSIS).map(quoteForm).filter(Boolean);
  if (!pieces.length) return false;
  const statements = (Array.isArray(filing) ? filing : filing?.statements ?? []).map(quoteForm).filter(Boolean);
  const limits = (Array.isArray(filing) ? [] : filing?.limits ?? []).map(quoteForm).filter(Boolean);
  for (const t of statements) {
    const n = leading(t, pieces);
    if (n === pieces.length) return true;
    if (n > 0 && inOrderAcross(limits, pieces.slice(n))) return true;
  }
  return limits.some((l) => leading(l, pieces) === pieces.length);
}

/**
 * ONE FILING AS THE GROUNDS CHECK READS IT: what kind of filing its record says it is, whether the run holds its goods in
 * the ordered classes, and every text a quoted term may be found in (each statement in every language the record holds,
 * the goods view's statements, and the fields beside its goods). `fallbackStatus` is the status the concern record
 * carries, read only where the run holds no body. IMPURE (reads the run's files). Never throws.
 */
export function heldFiling(runDir, uri, { classes = [], fallbackStatus = null } = {}) {
  const held = heldRecordBody(runDir, uri);
  if (!held.body) return { uri, held: false, listed: false, status: fallbackStatus ?? null, kind: filingKind(fallbackStatus), statements: [], limits: [], texts: { statements: [], limits: [] } };
  const b = Array.isArray(held.body) ? held.body[0] : held.body;
  const status = headOf(b).status ?? null;
  const view = recordGoodsView(held.body, { classes, english: untaggedIsEnglish(normalizeRecordUri(uri) || String(uri)) });
  const statements = [];
  for (const g of recordGoodsAsRegistered(held.body)) { statements.push(g.text); if (g.translation?.text) statements.push(g.translation.text); }
  for (const s of view.shown) statements.push(s.text);
  const limits = view.beside.map((q) => q.value);
  return { uri, held: true, listed: view.state === "listed", status, kind: filingKind(status), statements, limits, texts: { statements, limits } };
}
