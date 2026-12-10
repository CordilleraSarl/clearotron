// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// name-forms.mjs — WHICH REGISTRATIONS ARE THE NAME IN ANOTHER FORM, computed from their mark text, beside the position
// fact (design, 2026-12-09).
//
// The lawyer looks for the same name first: the exact name, and the forms a buyer would take as the same name, in any
// class. The position fact (title-position.mjs) calls a plural `none`, as it calls a near spelling, and leaves a mark in
// another script `unknown`. This module labels the forms that are the name itself, from the two strings and the run's
// variants manifest, and nothing else:
//   same         — equal once case, spacing, punctuation and accents are folded (the position fact's `whole`);
//   plural       — one word in the singular where the name has the plural, or the reverse, by three regular endings and
//                  no others, whatever the word's language (design, 2026-12-09): +s where the singular has three letters or
//                  more and does not end in s, x, z, ch or sh; +es where it does; y to ies after a consonant. Another
//                  language's other plurals only where the variants manifest lists that exact form as a plural, the entry
//                  its source. A manifest's plural root labels nothing by itself: a root plus a short ending makes other
//                  words in every language. A word plus s can still be another word; the label names the ending it matched;
//   reversed     — the same words in another order;
//   conjunction  — one conjunction from the closed list below swapped for another, between two words: a one-letter word
//                  first or last is a near spelling, never a conjunction;
//   script       — the name's form in another script, where the variants manifest lists that form with its romanisation
//                  and the romanisation is the name;
//   translation  — only where the variants manifest lists the mark as a translation of the name: an entry of a whole-name
//                  category, or any entry where the name is one word. The manifest writes its translations element by
//                  element (measured on a saved run, 2026-12-09: every translation entry rendered one or two words of a
//                  three-word name), and a word's translation is not the name in another form.
// NEVER LABELLED: a near spelling, phonetic or visual, which is the comparison the manual leaves to judgment; and a mark with
// any further word, whose position the position fact already gives. Each label names its source: the rule, or the
// manifest entry. A label decides nothing: no code reads it to set a band, keep a row or gate a stage.
//
// PURE: strings and the manifest in, labels out.
import { positionIn, prepareForm, titleForms } from "./title-position.mjs";

export const FORM_LABELS = Object.freeze(["same", "plural", "reversed", "conjunction", "script", "translation"]);
// The conjunctions a name may swap, by word: English, and the languages whose word for "and" is a whole word. Closed on purpose:
// a word outside it is a different word, and the comparison of two names is the writer's.
export const CONJUNCTIONS = Object.freeze(["and", "&", "+", "und", "et", "y", "e", "en", "och", "og", "и"]);
// The manifest categories whose entry is the whole name rather than one of its elements.
const WHOLE_NAME_CATEGORIES = new Set(["core", "exact-phrase"]);
// The symbols a name writes "and" with. Folding drops them, so a word list keeps them as they are.
const SYMBOLS = new Set(["&", "+"]);
/** A string's words, folded by `key`, the conjunction symbols kept. */
const wordsOf = (s, key) => String(s ?? "").replace(/[:|()[\]]/g, " ").split(/\s+/)
  .map((w) => (SYMBOLS.has(w) ? w : key(w))).filter(Boolean);

const isConsonant = (c) => /[b-df-hj-np-tv-z]/.test(c);
const SIBILANT = /(?:s|x|z|ch|sh)$/;
/** The regular ending by which `a` is the plural of `b`, or null. Folded words. */
function regularPluralOf(a, b) {
  if (!a || !b || a === b) return null;
  if (a === `${b}s`) return b.length >= 3 && !SIBILANT.test(b) ? "+s" : null;
  if (a === `${b}es`) return SIBILANT.test(b) ? "+es" : null;
  if (b.length > 1 && b.endsWith("y") && isConsonant(b[b.length - 2]) && a === `${b.slice(0, -1)}ies`) return "y to ies";
  return null;
}
// A reason that says an entry is NOT a plural, or not a translation, is not read as one.
const says = (word, text) => new RegExp(`\\b${word}`, "i").test(text) && !new RegExp(`\\bnot (?:a |an )?(?:literal )?${word}`, "i").test(text);

/** The manifest's own entries a label may rest on: forms in another script, translations, and plural forms it lists. */
export function manifestForms(manifest) {
  const variants = Array.isArray(manifest?.variants) ? manifest.variants : [];
  const scripts = [], translations = [], plurals = [];
  for (const v of variants) {
    const value = String(v?.value ?? "").trim();
    if (!value) continue;
    const reason = String(v?.rationale ?? "");
    // A plural form the manifest lists word for word; a plural-root entry is a root, and labels nothing by itself.
    if (v?.category !== "plural-root" && says("plural", reason)) plurals.push({ value, category: v?.category ?? null });
    const translation = says("translat", reason);
    if (translation) translations.push({ value, romanization: v?.romanization ?? null, category: v?.category ?? null });
    else if (v?.category === "transliteration" && v?.romanization) scripts.push({ value, romanization: String(v.romanization) });
  }
  return { scripts, translations, plurals };
}

/** Each word pair differing between two word lists of one length, folded, with its position. */
const differing = (a, b) => a.map((w, i) => [w, b[i], i]).filter(([x, y]) => x !== y);

/**
 * The label of one registered mark against one form of the name, or null. `prepared` is prepareForm(form); `fromManifest`
 * is manifestForms(manifest). PURE.
 */
export function formLabelOf(mark, prepared, fromManifest = { scripts: [], translations: [], plurals: [] }) {
  const m = String(mark ?? "").trim();
  if (!m) return null;
  const key = prepared.key;
  // The manifest's own word for the mark comes first: a listed translation or form in another script is what it says it is.
  const oneWord = wordsOf(prepared.form, prepared.key).length === 1;
  for (const t of fromManifest.translations) {
    if (prepareForm(t.value).key(m) !== prepareForm(t.value).key(t.value)) continue;
    // A translation of one word of a longer name is not the name: the comparison of a word is the writer's.
    if (!oneWord && !WHOLE_NAME_CATEGORIES.has(t.category)) continue;
    return { label: "translation", source: `the variants manifest lists "${t.value}"${t.romanization ? ` (romanised "${t.romanization}")` : ""} as a translation of the ${oneWord ? "name" : "whole name"}` };
  }
  for (const s of fromManifest.scripts) {
    if (prepareForm(s.value).key(m) !== prepareForm(s.value).key(s.value)) continue;
    if (positionIn(s.romanization, prepared) !== "whole") continue;
    return { label: "script", source: `the variants manifest lists "${s.value}" as the name in another script, romanised "${s.romanization}"` };
  }
  const position = positionIn(m, prepared);
  if (position === "whole") return { label: "same", source: "equal once case, spacing, punctuation and accents are folded" };
  if (position === "unknown") return null;
  const name = wordsOf(prepared.form, key);
  const words = wordsOf(m, key);
  if (words.length !== name.length) return null;   // a further word, or a word fewer: the position fact's to give
  if (name.length > 1 && [...words].sort().join(" ") === [...name].sort().join(" ")) {
    return { label: "reversed", source: "the same words in another order" };
  }
  const diff = differing(words, name);
  if (diff.length !== 1) return null;
  const [[mw, nw, at]] = diff;
  const between = at > 0 && at < name.length - 1;
  if (between && CONJUNCTIONS.includes(mw) && CONJUNCTIONS.includes(nw)) return { label: "conjunction", source: `"${nw}" swapped for "${mw}", from the closed list of conjunctions` };
  const ending = regularPluralOf(mw, nw) ?? regularPluralOf(nw, mw);
  if (ending) return { label: "plural", source: `regular plural ending ${ending}: "${nw}" and "${mw}"` };
  // Another language's plural: only the exact form the manifest lists, the word or the whole mark, character for character
  // once folded.
  for (const p of fromManifest.plurals ?? []) {
    const k = key(p.value);
    if (k && (k === mw || k === key(m))) return { label: "plural", source: `the variants manifest lists "${p.value}" as a plural form` };
  }
  return null;
}

/**
 * Every record's label against every form of the title. records: [{ record_id, mark_text }]; names: the order's names as
 * typed; manifest: the run's variants manifest or null. Lists only records with a label in some form. PURE.
 */
export function nameForms(records, names, manifest = null) {
  const forms = titleForms(names).map(prepareForm);
  if (!forms.length) return { state: "unknown", why: "the order names no title", forms: [], records: {} };
  const fromManifest = manifestForms(manifest);
  const out = {};
  for (const r of Array.isArray(records) ? records : []) {
    const id = String(r?.record_id ?? r?.recordId ?? "").trim();
    if (!id) continue;
    const labels = {};
    for (const f of forms) { const l = formLabelOf(r?.mark_text ?? r?.mark, f, fromManifest); if (l) labels[f.form] = l; }
    if (Object.keys(labels).length) out[id.toLowerCase()] = { record_id: id, mark: r?.mark_text ?? r?.mark ?? null, forms: labels };
  }
  return { state: "computed", manifest: manifest ? "read" : "absent", forms: forms.map((f) => f.form), records: out };
}
