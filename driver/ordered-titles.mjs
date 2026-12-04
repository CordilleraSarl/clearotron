// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// ordered-titles.mjs — the titles the client ordered, and a form of one that the client did not order.
//
// A run searches many forms of a name: singulars and plurals, respellings, the words in another order. Those are
// search terms. They supply evidence about the name the client commissioned, and none of them is a second name. A
// delivered headline once rated a singular form nobody had ordered beside the plural that was ordered, because a store
// search had used the singular and the writer carried it into the verdict as a title of its own.
//
// So the writer and the overview are handed the ordered titles as data, and the overview's caption is read for a near
// form of one that is neither ordered nor a conflicting mark in the record.
//
// WHERE THE ORDERED TITLES COME FROM. The matter frame's ratified forms, when it froze more than one that the request
// supports: the client ordered the name in two forms, and the frame recorded them as typed data rather than prose. A
// form counts only where its words stand, whole and in order, in the order's names or in the request as it arrived; a
// form the frame derived on its own is not commissioned. Otherwise the order's own names: each entry of `job.marks`, else
// `job.markName`, else `job.name`. A name is never split on its own
// punctuation: a slash or colon inside an order's name is the client's own text, and only the frame says it is two forms.
//
// WHAT COUNTS AS A NEAR FORM. A phrase of the text whose letters and digits, lower-cased, are one edit away from an
// ordered title's (a letter added, dropped or changed), or whose words are an ordered title's words in another order.
// A phrase that is itself an ordered title, or a conflicting mark the record names (or a run of words inside one), is
// not one. A title of fewer than MIN_COMPACT letters and digits is not read for near forms: one edit from a short name
// is too often another word. This is a backstop on one surface; it fixes the instance it can see, and the dictation
// carries the class.
//
// PURE.

/** Fewer letters and digits than this and a title is not read for near forms. */
export const MIN_COMPACT = 6;

const clean = (s) => String(s ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
/** A name's letters and digits, lower-cased, accents kept: the form two spellings of one name share. */
export const compactOf = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The words of a text, each with its trailing possessive taken off ("Name's" reads as "Name"). */
export function wordsOf(text) {
  return [...clean(text).matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’&.\-]*/gu)]
    .map((m) => m[0].replace(/[.\-]+$/u, "").replace(/['’]s$/iu, "").replace(/['’]$/u, ""))
    .filter((w) => compactOf(w));
}

/**
 * The titles the client ordered, in the order's own spelling, one per distinct name (case and spacing ignored).
 * `ratifiedForms` is the matter frame's typed list (matter-frame-record.mjs frameRatifiedForms); it decides only when it
 * holds more than one form.
 */
export function orderedTitles({ job = null, ratifiedForms = [] } = {}) {
  const orderNames = Array.isArray(job?.marks) && job.marks.some((m) => clean(typeof m === "string" ? m : m?.name))
    ? job.marks.map((m) => clean(typeof m === "string" ? m : m?.name)).filter(Boolean)
    : [clean(job?.markName), clean(job?.name)].filter(Boolean).slice(0, 1);
  // A form the frame ratified is a title only where the request supports it: its words stand, in order and whole, in the
  // order's own names or in the request as it arrived. A form the frame derived and the request does not carry is not
  // commissioned, and a singular is not carried by its plural.
  const asked = wordsOf([...orderNames, job?.markName, job?.name, job?.rawRequest].filter(Boolean).join(" \n ")).map(compactOf);
  const carried = (f) => {
    const w = wordsOf(f).map(compactOf);
    return w.length > 0 && asked.some((_, i) => w.every((x, j) => asked[i + j] === x));
  };
  const forms = (Array.isArray(ratifiedForms) ? ratifiedForms : []).map(clean).filter((f) => f && carried(f));
  const names = forms.length > 1 ? forms : orderNames;
  const seen = new Set();
  return names.filter((n) => { const k = compactOf(n); if (!k || seen.has(k)) return false; seen.add(k); return true; });
}

/** Whether two strings are exactly one insertion, deletion or substitution apart. */
export function oneEditApart(a, b) {
  if (a === b) return false;
  const [s, t] = a.length <= b.length ? [a, b] : [b, a];
  if (t.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === t[i]) i++;
  return s.length === t.length ? s.slice(i + 1) === t.slice(i + 1) : s.slice(i) === t.slice(i + 1);
}

/** Every run of consecutive words in a mark, compacted: a conflicting mark named in part is still that mark. */
function markRuns(marks) {
  const out = new Set();
  for (const m of marks ?? []) {
    const w = wordsOf(m).map(compactOf);
    for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= w.length; j++) out.add(w.slice(i, j).join(""));
  }
  return out;
}

/**
 * The phrases of `text` that are a near form of an ordered title and are neither ordered nor a conflicting mark, in
 * the text's own spelling, each once. `titles` is `orderedTitles(...)`; `marks` the conflicting marks the record names.
 */
export function unorderedTitleForms(text, { titles = [], marks = [] } = {}) {
  // A phrase never runs across the end of a sentence or a clause: "… the plural. Harbors Quillfern …" is not a reordered title.
  // A colon is left alone, because a title can carry one.
  const segments = clean(text).split(/[.;,!?]+(?=\s|$)|[()[\]{}"“”«»—–]/u).map(wordsOf).filter((w) => w.length);
  const ordered = new Set(titles.map(compactOf).filter(Boolean));
  const conflicts = markRuns(marks);
  const found = new Map();
  for (const title of titles) {
    const tWords = wordsOf(title).map(compactOf);
    const tCompact = tWords.join("");
    if (tCompact.length < MIN_COMPACT) continue;
    const tSorted = [...tWords].sort().join(" ");
    for (const k of [tWords.length - 1, tWords.length, tWords.length + 1]) {
      if (k < 1) continue;
      for (const words of segments) for (let i = 0; i + k <= words.length; i++) {
        const span = words.slice(i, i + k);
        const parts = span.map(compactOf);
        const compact = parts.join("");
        if (ordered.has(compact) || conflicts.has(compact)) continue;
        const reordered = k === tWords.length && k > 1 && parts.join(" ") !== tWords.join(" ") && [...parts].sort().join(" ") === tSorted;
        if (!reordered && !oneEditApart(compact, tCompact)) continue;
        if (!found.has(compact)) found.set(compact, span.join(" "));
      }
    }
  }
  return [...found.values()];
}
