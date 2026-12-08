// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// title-position-block.mjs — THE PLACED REGISTRATIONS' POSITIONS IN THE TITLE, as a block in the writer's and the reviewer's
// messages (design, 2026-12-08).
//
// The writer and the reviewer read the rows they rate from placement's files, and open only some records with the band
// tools (measured in testing, 2026-12-08: four synthesis sessions opened 2 to 11 records each, three review sessions 0 to
// 6). A position carried on the band tools would reach only those; a block in the message reaches every placed row. The
// shared band tools, and so what placement and the digest read, are unchanged.
//
// What the block lists: every registration in a placement row whose position in some form is whole, begins, part, later or
// unknown. A placed registration it does not list is a computed `none`, which the heading says. Where the run holds no
// computed positions (no file, or an order with no title) every placed registration is listed as unknown, so no absence
// reads as `none`. A registration in no placement row is not listed at all: the manual has the writer work it out.
//
// The heading is ruled wording, character for character. Each line is data: the form, the position, the record id, the mark
// where the run holds it, and the placement row the registration sits in.
import { readFileSync } from "node:fs";
import { POSITIONS, positionOf, titlePositions } from "./title-position.mjs";

export const TITLE_POSITION_HEADING = "WHERE EACH PLACED REGISTRATION SITS IN THE TITLE, computed from the order's title as typed and the record's mark, for each form of the title: `whole`, `begins`, `part` or `later`, as the manual defines them. A registration in a placement row that is not listed here is `none`. `unknown` means the position was not computed: the record carries no mark, the order no title, or the mark has text in another script.";

const recordIdOf = (x) => String((typeof x === "string" ? x : x?.record_id ?? x?.id ?? x?.uri) ?? "").trim();
const quoted = (s) => `"${String(s ?? "").replace(/\s+/g, " ").trim()}"`;

/**
 * The block's lines. doc: the position document (title-position.json), or null; rows: placement's rows ({ mark, owner,
 * records }). Returns "" where no placement row holds a registration. PURE.
 *
 * ONE LINE PER ROW WHERE THE ROW AGREES. A placement row usually gathers one mark's registrations, and they share a position,
 * so a row whose registrations all hold the same position in a form is one line naming the row and its count; a row whose
 * registrations differ lists each. Measured in testing, 2026-12-08: one line per registration came to 363 lines and 48 KB
 * on a saved order whose writer's message was 35 KB.
 */
export function titlePositionBlock(doc, rows) {
  const placed = [];
  const seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    const ids = [];
    for (const x of Array.isArray(row?.records) ? row.records : []) {
      const id = recordIdOf(x);
      if (!id || seen.has(id.toLowerCase())) continue;
      seen.add(id.toLowerCase());
      ids.push(id);
    }
    if (ids.length) placed.push({ row, ids });
  }
  if (!placed.length) return "";
  const computed = doc?.state === "computed" && Array.isArray(doc?.forms) && doc.forms.length > 0;
  const rowOf = (row) => `the placement row ${quoted(row?.mark)}${row?.owner ? ` (${String(row.owner).replace(/\s+/g, " ").trim()})` : ""}`;
  // Only a computed document holds the record's mark; where it says none, the record carries none. With no computed
  // document the mark is not known here, so a line names the record and its row and says nothing of its mark.
  const markOf = (id) => {
    const m = doc?.records?.[id.toLowerCase()]?.mark;
    return String(m ?? "").trim() ? quoted(m) : "(no mark text)";
  };
  const count = (n) => (n === 1 ? "its 1 registration" : `all ${n} of its registrations`);
  const lines = [];
  if (!computed) {
    for (const { row, ids } of placed) lines.push(`- unknown — ${rowOf(row)}, ${count(ids.length)}`);
  } else {
    for (const f of doc.forms) {
      for (const { row, ids } of placed) {
        const at = ids.map((id) => [id, positionOf(doc, id, f.form)]);
        const shown = at.filter(([, p]) => p !== "none");
        if (!shown.length) continue;
        const one = new Set(at.map(([, p]) => p));
        if (one.size === 1) { lines.push(`- ${quoted(f.form)}: ${shown[0][1]} — ${rowOf(row)}, ${count(ids.length)}`); continue; }
        for (const pos of POSITIONS.filter((p) => p !== "none")) {
          for (const [id, p] of shown) if (p === pos) lines.push(`- ${quoted(f.form)}: ${pos} — ${id} ${markOf(id)}, in ${rowOf(row)}`);
        }
      }
    }
  }
  return [TITLE_POSITION_HEADING, ...lines].join("\n");
}

const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** The block for a stage's message, read from the run: its position file and placement's rows. */
export function titlePositionExtra(ctx) {
  const P = ctx.paths;
  const rows = readJsonOr(P.placementModel)?.placements ?? [];
  return titlePositionBlock(readJsonOr(P.titlePosition), rows);
}

// ── KNOCKOUT: each name of the order is its own title (design, 2026-12-08) ────────────────────────────────────────────────
//
// Knockout has no placement: a name's rating reads the filings the run fetched for it, and the earlier rights the order's
// other searches tie to it (ko-earlier-rights.mjs). Every such filing is positioned against that name, by the same helper.
// The heading is ruled wording, character for character.
export const KNOCKOUT_TITLE_POSITION_HEADING = "WHERE EACH FILING HANDED TO YOU SITS IN THE NAME IT IS FOR, computed from the name as ordered and the record's mark, for each form of the name: `whole`, `begins`, `part` or `later`, as the manual defines them for a title. A filing in the register file or the earlier rights above that is not listed here is `none`. `unknown` means the position was not computed: the record carries no mark, or the mark has text in another script.";

const nameKey = (s) => String(s ?? "").trim().toLowerCase();

/**
 * The Knockout block for one group of names. recordsDoc: the order's held register records ({ marks: [{ name, records:
 * [{ recordId, mark }] }] }); rightsDoc: the earlier rights ({ names: [{ name, rights: [{ recordId, mark }] }] }) or null.
 * Returns "" where no name of the group holds a filing. PURE.
 */
export function knockoutTitlePositionBlock(recordsDoc, rightsDoc, names) {
  const lines = [];
  let filings = 0;
  for (const name of Array.isArray(names) ? names : []) {
    const held = (recordsDoc?.marks ?? []).filter((m) => nameKey(m?.name) === nameKey(name)).flatMap((m) => m?.records ?? []);
    const rights = (rightsDoc?.names ?? []).filter((n) => nameKey(n?.name) === nameKey(name)).flatMap((n) => n?.rights ?? []);
    const byId = new Map();
    for (const r of [...held, ...rights]) {
      const id = String(r?.recordId ?? "").trim();
      if (id && !byId.has(id.toLowerCase())) byId.set(id.toLowerCase(), { record_id: id, mark_text: r?.mark ?? null });
    }
    if (!byId.size) continue;
    filings += byId.size;
    const doc = titlePositions([...byId.values()], [name]);
    for (const f of doc.forms) {
      for (const pos of POSITIONS.filter((p) => p !== "none")) {
        for (const r of byId.values()) {
          if (positionOf(doc, r.record_id, f.form) !== pos) continue;
          const mark = String(r.mark_text ?? "").trim() ? quoted(r.mark_text) : "(no mark text)";
          lines.push(`- ${quoted(f.form)}: ${pos} — ${r.record_id} ${mark}`);
        }
      }
    }
  }
  if (!filings) return "";
  return [KNOCKOUT_TITLE_POSITION_HEADING, ...lines].join("\n");
}
