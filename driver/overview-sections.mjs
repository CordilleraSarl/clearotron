// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// TWO SECTIONS, NOT THE TWO RATING MANUALS. The overview restates settled findings; it never rates and never writes the
// narrative, so it reads neither the writer's manual nor the shared reasoning manual whole. Two sections of them do govern
// what it writes, and it is handed those, framed as excerpts, where it was handed both manuals before:
//   - the writer's record-link section: an owner or mark it names, or a record it links in a check, resolves to the one
//     composed record URL the finding carries;
//   - the shared manual's language section: no volume figure from web research, and the internal note that asks the staff
//     lawyer to check the firm's own history. Nothing else the overview reads states either.
// Each section runs from its heading to the next heading and stays in its manual; no other stage's input changes.
//
// THE FRAME NAMES THE MANUAL BY ITS FILE NAME, NOT ITS PATH. Each engine rewrites a `skills/…md` reference in a message to the
// file's absolute path, so a framed path would point the overview at the whole manual, and at the tools it orders that the
// overview does not hold.
//
// A SECTION STANDS IN FOR ITS MANUAL ONLY WHERE NOTHING ELSE IN IT IS AN INSTALLATION'S OWN. An installation can replace
// either manual with its own copy (CLEAROTRON_INSTRUCTIONS_DIR), and a rule it adds or changes anywhere in that copy still
// governs the overview. So a section is handed only where the copy the engine resolves holds the heading and reads exactly
// as the shipped manual everywhere outside the section: any difference is then inside the section, and the excerpt carries
// it. Anywhere else (a rule outside the section, a heading renamed or added, a manual replaced, a copy that cannot be read)
// the overview reads that manual whole, from the copy the engine resolves, as it did before the sections existed. An
// unchanged default keeps the saving. The comparison is on content, never on which folder answered: a store renders every
// manual, changed or not. The dispatch logs each manual read whole, and why (`overviewSectionsMissing`).
//
// A FOLLOW-UP OF THE OVERVIEW IS A FRESH SESSION TOO. The delivery check's repair, and a carried draft, are composed
// without the opening message, and they rewrite the checks. So a follow-up is handed the same sections, after the manuals
// it is held to, and is held to each manual read whole, as the opening message is.
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DRIVER = dirname(fileURLToPath(import.meta.url));

/** The writer's manual, which holds the record-link section. */
export const WRITER_MANUAL = "skills/clearance-search/synthesis-rules.md";
export const RECORD_LINK_HEADING = "### Consistency contract — one record, one composed URL, everywhere";
/** The shared reasoning manual, which holds the language section. */
export const BASE_MANUAL = "skills/clearance-search/firm-wide-reasoning.md";
export const LANGUAGE_HEADING = "### Language discipline";

/** A manual's section under `heading`, whole, framed for a message. null where the heading is missing. PURE. */
export function sectionExcerptOf(text, ref, heading) {
  const L = String(text ?? "").split("\n");
  const start = L.findIndex((l) => l.trimEnd() === heading);
  if (start < 0) return null;
  let end = L.findIndex((l, i) => i > start && /^#{1,3} /.test(l));
  if (end < 0) end = L.length;
  return `${frameOf(ref, heading)}\n${L.slice(start, end).join("\n").replace(/\s+$/, "")}\n=== END MANUAL EXCERPT ===`;
}
const frameOf = (ref, heading) => `=== MANUAL EXCERPT: ${basename(ref)}, the section "${heading.replace(/^#+ /, "")}" ===`;

/** A manual's text outside the section under `heading`; the whole text where it has no such heading. PURE. */
function outsideSection(text, heading) {
  const L = String(text ?? "").split("\n");
  const start = L.findIndex((l) => l.trimEnd() === heading);
  if (start < 0) return L.join("\n");
  let end = L.findIndex((l, i) => i > start && /^#{1,3} /.test(l));
  if (end < 0) end = L.length;
  return [...L.slice(0, start), ...L.slice(end)].join("\n");
}
const shippedPath = (ref) => join(DRIVER, ref);
/** What the overview is handed of one manual, as `resolve` finds it: the dispatch passes the engine's resolver, an
 * installation's own copies included; with no resolver, the manual this engine ships. `{ excerpt }` where the section may
 * stand in for the manual, else `{ excerpt: null, reason }` and the manual is read whole. */
export function sectionFor(ref, heading, resolve = shippedPath) {
  let path, text;
  try { path = resolve(ref); text = readFileSync(path, "utf8"); } catch { return { excerpt: null, reason: "cannot be read" }; }
  const excerpt = sectionExcerptOf(text, ref, heading);
  if (!excerpt) return { excerpt: null, reason: "no such section" };
  if (path !== shippedPath(ref)) {
    let shipped = null;
    try { shipped = readFileSync(shippedPath(ref), "utf8"); } catch { shipped = null; }
    if (shipped == null || outsideSection(text, heading) !== outsideSection(shipped, heading)) return { excerpt: null, reason: "differs outside the section" };
  }
  return { excerpt, reason: null };
}
const sectionExcerptFor = (ref, heading, resolve) => sectionFor(ref, heading, resolve).excerpt;

/** The record-link section. PURE. */
export const recordLinkExcerptOf = (text, ref = WRITER_MANUAL) => sectionExcerptOf(text, ref, RECORD_LINK_HEADING);
export const recordLinkExcerptFor = (resolve) => sectionExcerptFor(WRITER_MANUAL, RECORD_LINK_HEADING, resolve);
/** The language section. PURE. */
export const languageExcerptOf = (text, ref = BASE_MANUAL) => sectionExcerptOf(text, ref, LANGUAGE_HEADING);
export const languageExcerptFor = (resolve) => sectionExcerptFor(BASE_MANUAL, LANGUAGE_HEADING, resolve);

/** Both sections for one dispatch, as `resolve` finds the manuals. */
export const overviewSectionsFor = (resolve) => ({ recordLinkExcerpt: recordLinkExcerptFor(resolve), languageExcerpt: languageExcerptFor(resolve) });

// A context with no section handed to it (a message composed outside a dispatch) uses the manuals this engine ships.
const recordLinkOf = (ctx) => (ctx?.recordLinkExcerpt === undefined ? recordLinkExcerptFor() : ctx.recordLinkExcerpt);
const languageOf = (ctx) => (ctx?.languageExcerpt === undefined ? languageExcerptFor() : ctx.languageExcerpt);
/** The rating manuals the overview reads whole, first in its reading list as before the sections existed: each one whose
 * section cannot stand in for it. Its opening message and its follow-up both read the list. */
export const overviewWholeManuals = (ctx) => [...(recordLinkOf(ctx) ? [] : [WRITER_MANUAL]), ...(languageOf(ctx) ? [] : [BASE_MANUAL])];
/** The sections themselves, for the follow-up's text; "" where neither stands in for its manual. */
export const overviewFollowupExcerpt = (ctx) => [recordLinkOf(ctx), languageOf(ctx)].filter(Boolean).join("\n");

/** Each section the overview is not handed, as `resolve` finds the manuals, with what it reads instead and why, for the
 * dispatch's log: "cannot be read", "no such section" or "differs outside the section". */
export function overviewSectionsMissing(resolve) {
  return [[WRITER_MANUAL, RECORD_LINK_HEADING], [BASE_MANUAL, LANGUAGE_HEADING]]
    .map(([manual, section]) => ({ manual, section, reason: sectionFor(manual, section, resolve).reason }))
    .filter((s) => s.reason)
    .map((s) => ({ section: s.section.replace(/^#+ /, ""), manual: basename(s.manual), instead: "the whole manual", reason: s.reason }));
}
