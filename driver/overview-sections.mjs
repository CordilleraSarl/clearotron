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
// WHERE A SECTION IS NOT FOUND (a manual without the heading, or one that cannot be read) the two differ. Without the
// record-link section the overview reads the whole writer's manual, so that duty is never dropped. Without the language
// section it is handed nothing in its place: a company whose own copy of the shared manual leaves the section out chose to,
// and the whole manual would bring back the reading this removes. The dispatch logs either case (`overviewSectionsMissing`).
//
// A FOLLOW-UP OF THE OVERVIEW IS A FRESH SESSION TOO. The delivery check's repair, and a carried draft, are composed
// without the opening message, and they rewrite the checks. So a follow-up is handed the same sections, after the manuals
// it is held to, and without the record-link section is held to the whole writer's manual, as the opening message is.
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

/** The section as `resolve` finds its manual: the dispatch passes the engine's resolver, company copies included. With no
 * resolver, the manual this engine ships. null where it cannot be read or holds no such section. */
function sectionExcerptFor(ref, heading, resolve = (r) => join(DRIVER, r)) {
  let text = null;
  try { text = readFileSync(resolve(ref), "utf8"); } catch { text = null; }
  return text == null ? null : sectionExcerptOf(text, ref, heading);
}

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
/** The manual a follow-up of the overview is held to beside its own reading list: the writer's, only where no record-link
 * section was found. The language section has no such substitute. */
export const overviewFollowupReads = (ctx) => (recordLinkOf(ctx) ? [] : [WRITER_MANUAL]);
/** The sections themselves, for the follow-up's text; "" where neither was found. */
export const overviewFollowupExcerpt = (ctx) => [recordLinkOf(ctx), languageOf(ctx)].filter(Boolean).join("\n");

/** The sections a composed overview message lacks, each with what it was given instead, for the dispatch's log. PURE. */
export function overviewSectionsMissing(message) {
  const m = String(message ?? "");
  return [
    { section: RECORD_LINK_HEADING, manual: WRITER_MANUAL, instead: "the whole manual" },
    { section: LANGUAGE_HEADING, manual: BASE_MANUAL, instead: "nothing" },
  ].filter((s) => !m.includes(frameOf(s.manual, s.section)))
    .map((s) => ({ section: s.section.replace(/^#+ /, ""), manual: basename(s.manual), instead: s.instead }));
}
