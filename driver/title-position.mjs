// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// title-position.mjs — WHERE A REGISTERED MARK SITS IN THE TITLE THE CLIENT PROPOSES, computed, never read.
//
// The rules for a registration that reproduces the title or its leading word turn on one fact: is the registered mark
// the whole title, the words that open it, a whole later part, or a word inside it? Left to the writer, that fact was
// read from the manuals' wording, and the same registration answered differently from one run to the next. It is
// mechanical, so it is computed here, per registration and per form of the title, and handed to the stages that apply
// the rules (design, 2026-12-08).
//
// THE FORMS. The order names the title as the client typed it. A slash with spaces around it separates forms the client
// proposes (`A: B / B: A`), and each form is read on its own.
//
// THE PARTS. Within a form, a part is set apart by a colon, a dash with spaces around it (-, – or —), a vertical bar,
// or a tail in brackets. With no such mark the form is one part.
//
// THE POSITION, for one registered mark against one form:
//   whole   — the mark is the whole form;
//   begins  — the mark is the form's opening word, or any run of words from its start short of the whole;
//   part    — the mark is a whole part after the first, where the form sets parts apart;
//   later   — the mark is a word or words inside the form that neither open it nor make a whole part;
//   none    — anything else: a near spelling, or a mark with any further word;
//   unknown — not computed: the record carries no mark text, the order no title, or the mark has text in a script the
//             form does not use, or in a script this module does not name. Code cannot tell the word written in another script from other words in that script;
//             the writer can, so such a mark is left to it rather than called `none`.
// The first that holds wins, in that order. A position is a fact about two strings; it assigns no level.
//
// EQUALITY ignores case, spacing, punctuation, styling and accents. Where mark and form are in Latin letters both are
// lowercased and folded as the band folds a letter (form-neighbourhood.mjs foldDiacritics), after compatibility folding,
// so a mark held as one word, as two words, stylised or in full-width letters is the word. Unlike the band's own fold,
// a letter the fold cannot map is kept, not dropped: dropping it made a different mark equal (a mark with `đ` read as
// the word without it), and lowercasing after the fold left a capital sharp s unfolded (design review, 2026-12-08). Where the form uses another script, both are
// compared as written, less case, spacing and punctuation. It is narrower than the band's `identical` tier on purpose:
// a record whose mark lists several names (`A & B`, `A, B`) is not split into them; it is one longer mark, and none.
// Only the title's own words and parts are compared, never the variants the search ran.
//
// UNKNOWN IS NOT NONE. A run with no position file at all (an older build, a saved run from before this input) reads
// `unknown` for every registration through `positionOf`, never `none`.
//
// PURE: strings in, positions out.
import { foldDiacritics } from "./form-neighbourhood.mjs";

/** The title as the order names it: every mark name it holds, else its one mark name. PURE. */
export function titleNamesOf(job) {
  if (Array.isArray(job?.marks) && job.marks.length) return job.marks.map((m) => (typeof m === "string" ? m : m?.name)).filter(Boolean);
  return [job?.markName ?? job?.name].filter(Boolean);
}

/** The computed positions, strongest first, then the one that says nothing was compared. */
export const POSITIONS = Object.freeze(["whole", "begins", "part", "later", "none", "unknown"]);
/** What a record whose position is not listed holds, where the file exists and the order names a title. */
export const UNLISTED = "none";

const FORM_SEPARATOR = /\s+\/\s+/;
const PART_SEPARATOR = /\s*:\s*|\s+[-–—]\s+|\s*\|\s*/;
const BRACKETED_TAIL = /^(.*\S)\s*\(([^()]*)\)\s*$/;

/** The forms of the title, as the order names them: each mark name, split on a slash with spaces around it. */
export function titleForms(names) {
  const list = (Array.isArray(names) ? names : [names]).map((n) => String(n ?? "").trim()).filter(Boolean);
  const forms = [];
  for (const n of list) for (const f of n.split(FORM_SEPARATOR)) { const t = f.trim(); if (t && !forms.includes(t)) forms.push(t); }
  return forms;
}

/** One form's parts: split on the marks that set a part apart. A form with none is one part. */
export function formParts(form) {
  let head = String(form ?? "").trim();
  let tail = null;
  const b = BRACKETED_TAIL.exec(head);
  if (b) { head = b[1].trim(); tail = b[2].trim(); }
  const parts = head.split(PART_SEPARATOR).map((p) => p.trim()).filter(Boolean);
  if (tail) parts.push(tail);
  return parts.length ? parts : [String(form ?? "").trim()].filter(Boolean);
}

/** One form's words, in order. */
export function formWords(form) {
  return String(form ?? "").replace(/[:|()[\]]/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
}

/** A letter Unicode gives to no one script (a modifier apostrophe) says nothing about the script, and is styling. */
const NO_SCRIPT = /[\p{Script=Common}\p{Script=Inherited}]/u;

// The scripts a string's letters are written in. A letter in none of these counts as "other", and a mark with an "other"
// letter is never compared: two unnamed scripts are not known to be one (design review, 2026-12-08). A letter Unicode
// gives to no one script (a modifier apostrophe, a length mark shared by two scripts) says nothing about the script and
// is not counted.
const SCRIPTS = ["Latin", "Cyrillic", "Greek", "Armenian", "Georgian", "Hebrew", "Arabic", "Syriac", "Thaana", "Devanagari",
  "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Sinhala", "Thai", "Lao", "Tibetan",
  "Myanmar", "Khmer", "Mongolian", "Ethiopic", "Han", "Hiragana", "Katakana", "Bopomofo", "Hangul"];
const SCRIPT_TESTS = SCRIPTS.map((s) => [s, new RegExp(`\\p{Script=${s}}`, "u")]);
function scriptsOf(s) {
  const out = new Set();
  for (const ch of String(s ?? "").normalize("NFKC")) {
    if (!/\p{L}/u.test(ch) || NO_SCRIPT.test(ch)) continue;
    out.add(SCRIPT_TESTS.find(([, re]) => re.test(ch))?.[0] ?? "other");
  }
  return out;
}

/** The Latin comparison: compatibility-folded, lowercased, accents and special letters folded, every letter and digit kept. */
const fold = (s) => foldDiacritics(String(s ?? "").normalize("NFKC").toLowerCase()).toLowerCase()
  .replace(/[^\p{L}\p{N}]/gu, "").replace(/\p{L}/gu, (c) => (NO_SCRIPT.test(c) ? "" : c));
/** As written, less case, spacing, punctuation and symbols: the comparison for a form in another script. */
const asWritten = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

/** The targets of one form, prepared once: the whole form, the runs that open it, its later parts, and the runs inside it. */
export function prepareForm(form) {
  const parts = formParts(form);
  const words = formWords(form);
  const scripts = scriptsOf(form);
  const latin = [...scripts].every((s) => s === "Latin");
  const key = latin ? fold : asWritten;
  const run = (i, j) => words.slice(i, j).join(" ");
  const begins = [], later = [];
  for (let j = 1; j < words.length; j++) begins.push(run(0, j));
  for (let i = 1; i < words.length; i++) for (let j = i + 1; j <= words.length; j++) later.push(run(i, j));
  const keys = (list) => new Set(list.map(key).filter(Boolean));
  return { form, parts, words, scripts, key,
    whole: keys([form]), begins: keys(begins), part: keys(parts.length > 1 ? parts.slice(1) : []), later: keys(later) };
}

/** The position of one registered mark in one prepared form. */
export function positionIn(mark, prepared) {
  const m = String(mark ?? "").trim();
  if (!m) return "unknown";
  const ms = scriptsOf(m);
  if (ms.has("other") || ![...ms].every((s) => prepared.scripts.has(s))) return "unknown";
  const k = prepared.key(m);
  if (!k) return "unknown";
  for (const p of ["whole", "begins", "part", "later"]) if (prepared[p].has(k)) return p;
  return "none";
}

/**
 * Every record's position in every form of the title. records: [{ record_id, mark_text }]; names: the order's mark
 * names as typed. Returns { state, forms: [{ form, parts }], unlisted, records: { <record id, lowercased>: { mark,
 * positions: { <form>: position } } } }, listing only records whose position in some form is not `none`: a record with
 * no mark text, or with text in another script, is listed as `unknown`. An order with no title is `state: "unknown"`
 * and lists nothing.
 */
export function titlePositions(records, names) {
  const forms = titleForms(names).map(prepareForm);
  if (!forms.length) return { state: "unknown", why: "the order names no title", forms: [], unlisted: "unknown", records: {} };
  const out = {};
  for (const r of Array.isArray(records) ? records : []) {
    const id = String(r?.record_id ?? "").trim().toLowerCase();
    if (!id) continue;
    const positions = {};
    for (const f of forms) positions[f.form] = positionIn(r?.mark_text, f);
    if (Object.values(positions).some((p) => p !== "none")) out[id] = { mark: r?.mark_text ?? null, positions };
  }
  return { state: "computed", forms: forms.map((f) => ({ form: f.form, parts: f.parts })), unlisted: UNLISTED, records: out };
}

/**
 * One record's position in one form, read from a position document (`titlePositions`' result, or the file it is written
 * to). No document, a document that could not compute, or a form it does not hold: `unknown`. A record it does not list:
 * the document's `unlisted` value. PURE.
 */
export function positionOf(doc, recordId, form) {
  if (!doc || doc.state !== "computed" || !Array.isArray(doc.forms)) return "unknown";
  if (!doc.forms.some((f) => f?.form === form)) return "unknown";
  const id = String(recordId ?? "").trim().toLowerCase();
  if (!id) return "unknown";
  const listed = doc.records?.[id]?.positions?.[form];
  return POSITIONS.includes(listed) ? listed : (POSITIONS.includes(doc.unlisted) ? doc.unlisted : "unknown");
}
