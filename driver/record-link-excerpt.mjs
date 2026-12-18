// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE RECORD-LINK SECTION, NOT THE WRITER'S MANUAL. The overview restates settled findings; it never rates and never writes
// the narrative, so it does not read the writer's manual whole. One section of that manual does govern what it writes: an
// owner or mark it names, or a record it links in a check, resolves to the one composed record URL the finding carries. So
// the overview is handed that section, framed as an excerpt, where it was handed the whole manual before. The section runs
// from its heading to the next heading; it stays in the writer's manual, and no other stage's input changes.
//
// THE FRAME NAMES THE MANUAL BY ITS FILE NAME, NOT ITS PATH. Each engine rewrites a `skills/…md` reference in a message to the
// file's absolute path, so a framed path would point the overview at the whole manual, and at the tools it orders that the
// overview does not hold.
//
// A manual without the heading has no such section, and the overview then reads the whole manual, so the duty is never
// dropped. A manual that cannot be read gives none, and the overview is told to read the manual itself.
//
// A FOLLOW-UP OF THE OVERVIEW IS A FRESH SESSION TOO. The delivery check's repair, and a carried draft, are composed
// without the opening message, and they rewrite the checks, which may link a record. So a follow-up is handed the same
// section, after the manuals it is held to, or, where none is found, is held to the whole writer's manual, as before.
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DRIVER = dirname(fileURLToPath(import.meta.url));

/** The writer's manual, which holds the section. */
export const WRITER_MANUAL = "skills/clearance-search/synthesis-rules.md";
export const RECORD_LINK_HEADING = "### Consistency contract — one record, one composed URL, everywhere";

/** The section, whole, framed for the overview's opening message. null where the heading is missing. PURE. */
export function recordLinkExcerptOf(text, ref = WRITER_MANUAL) {
  const L = String(text ?? "").split("\n");
  const start = L.findIndex((l) => l.trimEnd() === RECORD_LINK_HEADING);
  if (start < 0) return null;
  let end = L.findIndex((l, i) => i > start && /^#{1,3} /.test(l));
  if (end < 0) end = L.length;
  return `=== MANUAL EXCERPT: ${basename(ref)}, the section "${RECORD_LINK_HEADING.replace(/^#+ /, "")}" ===\n`
    + `${L.slice(start, end).join("\n").replace(/\s+$/, "")}\n=== END MANUAL EXCERPT ===`;
}

/**
 * The section as `resolve` finds the writer's manual: the dispatch passes the engine's resolver, company overrides included.
 * With no resolver, the manual this engine ships. null where it cannot be read.
 */
export function recordLinkExcerptFor(resolve = (ref) => join(DRIVER, ref)) {
  let text = null;
  try { text = readFileSync(resolve(WRITER_MANUAL), "utf8"); } catch { text = null; }
  return text == null ? null : recordLinkExcerptOf(text);
}

/** The section a follow-up of the overview is handed: the one its dispatch found (null where none), or, with none handed, the shipped one. */
const followupSectionOf = (ctx) => (ctx?.recordLinkExcerpt === undefined ? recordLinkExcerptFor() : ctx.recordLinkExcerpt);
/** The manual a follow-up of the overview is held to beside its own reading list: the writer's, only where no section was found. */
export const overviewFollowupReads = (ctx) => (followupSectionOf(ctx) ? [] : [WRITER_MANUAL]);
/** The section itself, for the follow-up's text; "" where none was found. */
export const overviewFollowupExcerpt = (ctx) => followupSectionOf(ctx) ?? "";
