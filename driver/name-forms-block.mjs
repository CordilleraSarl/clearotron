// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// name-forms-block.mjs — THE REGISTRATIONS THAT ARE THE NAME IN ANOTHER FORM, as one block in the messages of the stages
// that compare names: the writer and the reviewer of a clearance, the rating and the review of a Knockout (design,
// 2026-12-09).
//
// The labels are computed once (name-forms.mjs) and written with the band, beside the position fact; this module words
// them. It lists the registrations in placement rows, as the position block does: a registration in no placement row is
// the writer's to find. Each line is data: the form of the name, the label, the record and its mark, the placement row,
// and the label's source. The heading is design's wording, character for character.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { driverDir } from "../shared/driver-dir.mjs";
import { FORM_LABELS, nameForms } from "./name-forms.mjs";
import { titleNamesOf } from "./title-position.mjs";
import { atomicWrite } from "./run-record.mjs";
import { note, runLog } from "./log.mjs";

export const NAME_FORMS_HEADING = "Registrations that are the name in another form, computed from their mark text. A near spelling is not listed here: comparing it is yours.";

const recordIdOf = (x) => String((typeof x === "string" ? x : x?.record_id ?? x?.id ?? x?.uri) ?? "").trim();
const quoted = (s) => `"${String(s ?? "").replace(/\s+/g, " ").trim()}"`;
const rowOf = (row) => `the placement row ${quoted(row?.mark)}${row?.owner ? ` (${String(row.owner).replace(/\s+/g, " ").trim()})` : ""}`;

/**
 * The block's lines for the placed registrations a label covers. doc: the labels document (name-forms.json), or null;
 * rows: placement's rows ({ mark, owner, records }). "" where no placed registration is labelled; `not computed` where
 * the run holds no labels at all, so no absence reads as "none is the name". PURE.
 */
export function nameFormsBlock(doc, rows) {
  const placed = [];
  const seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) for (const x of Array.isArray(row?.records) ? row.records : []) {
    const id = recordIdOf(x);
    if (!id || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    placed.push({ id, row });
  }
  if (!placed.length) return "";
  if (!doc || doc.state !== "computed") return [NAME_FORMS_HEADING, `- not computed: ${doc?.why ?? "the run holds no labels of the name's forms"}`].join("\n");
  const lines = [];
  for (const form of doc.forms ?? []) {
    for (const label of FORM_LABELS) {
      for (const { id, row } of placed) {
        const hit = doc.records?.[id.toLowerCase()];
        const l = hit?.forms?.[form];
        if (l?.label !== label) continue;
        lines.push(`- ${quoted(form)}: ${label} — ${id} ${quoted(hit.mark)}, in ${rowOf(row)}; ${l.source}`);
      }
    }
  }
  return lines.length ? [NAME_FORMS_HEADING, ...lines].join("\n") : "";
}

const readJsonOr = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** The block for a clearance stage's message, read from the run: the labels and placement's rows. */
export function nameFormsExtra(ctx) {
  const P = ctx.paths;
  return nameFormsBlock(readJsonOr(P.nameForms), readJsonOr(P.placementModel)?.placements ?? []);
}

/**
 * Write `_driver/name-forms.json`: each enumerated record's label against each form of the title, from its mark text and
 * the run's variants manifest. Written with the band, as the position fact is. Best-effort: a failure removes the file,
 * and the block then reads `not computed`.
 */
export function deriveNameForms(ctx, band) {
  const P = ctx.paths;
  try {
    const doc = nameForms(band?.enumerated ?? [], titleNamesOf(ctx.job), readJsonOr(P.variantManifestModel));
    atomicWrite(P.nameForms, `${JSON.stringify(doc, null, 2)}\n`);
    // counts only — never a mark, never a client identity (telemetry contract)
    const counts = Object.fromEntries(FORM_LABELS.map((l) => [l, 0]));
    for (const r of Object.values(doc.records)) for (const l of Object.values(r.forms)) if (l.label in counts) counts[l.label] += 1;
    runLog(P.runDir, { event: "name-forms-derived", state: doc.state, manifest: doc.manifest, records: (band?.enumerated ?? []).length, ...counts });
    return doc;
  } catch (e) {
    try { rmSync(P.nameForms, { force: true }); } catch { /* the reader takes an absent file as not computed */ }
    runLog(P.runDir, { event: "name-forms-failed", fail: String(e?.message ?? e).slice(0, 160) });
    note(`name-forms derivation failed (non-fatal — the block reads not computed): ${String(e?.message ?? e).slice(0, 100)}`);
    return null;
  }
}

const nameKey = (s) => String(s ?? "").trim().toLowerCase();

/**
 * The labels for a saved run folder, read offline with no network call: the band's enumerated records (the merged band, else
 * every enumerated block under register-units/, as a Knockout keeps them), the order's title (the kept order, else
 * status.json, which a run from before the kept order rebuilds it from), and the run's variants manifest.
 */
export function nameFormsFromRun(runDir) {
  const band = readJsonOr(join(runDir, "register-named-band.json"));
  let records = Array.isArray(band?.enumerated) ? band.enumerated : null;
  if (!records) {
    records = [];
    let files = [];
    try { files = readdirSync(join(runDir, "register-units")).filter((f) => f.endsWith("-band.json")).sort(); } catch { /* none */ }
    for (const f of files) {
      const doc = readJsonOr(join(runDir, "register-units", f));
      for (const b of Array.isArray(doc) ? doc : doc?.blocks ?? []) if (b?.state === "enumerated") for (const r of b.records ?? []) if (r && typeof r === "object") records.push(r);
    }
  }
  const order = readJsonOr(driverDir(runDir, "accepted-order.json"))?.order ?? readJsonOr(join(runDir, "status.json"));
  return nameForms(records, titleNamesOf(order), readJsonOr(join(runDir, "variant-manifest.json")));
}

/**
 * The Knockout block for one group of names: the filings handed to each name (its held filings and the earlier rights), each
 * labelled against that name as its own title. recordsDoc and rightsDoc as knockoutTitlePositionBlock reads them; the
 * manifest is the run's, where it has one. "" where no filing is labelled. PURE.
 */
export function knockoutNameFormsBlock(recordsDoc, rightsDoc, names, manifest = null) {
  const lines = [];
  for (const name of Array.isArray(names) ? names : []) {
    const held = (recordsDoc?.marks ?? []).filter((m) => nameKey(m?.name) === nameKey(name)).flatMap((m) => m?.records ?? []);
    const rights = (rightsDoc?.names ?? []).filter((n) => nameKey(n?.name) === nameKey(name)).flatMap((n) => n?.rights ?? []);
    const byId = new Map();
    for (const r of [...held, ...rights]) {
      const id = String(r?.recordId ?? "").trim();
      if (id && !byId.has(id.toLowerCase())) byId.set(id.toLowerCase(), { record_id: id, mark_text: r?.mark ?? null });
    }
    if (!byId.size) continue;
    const doc = nameForms([...byId.values()], [name], manifest);
    for (const form of doc.forms) for (const label of FORM_LABELS) for (const r of Object.values(doc.records)) {
      const l = r.forms[form];
      if (l?.label === label) lines.push(`- ${quoted(form)}: ${label} — ${r.record_id} ${quoted(r.mark)}; ${l.source}`);
    }
  }
  return lines.length ? [NAME_FORMS_HEADING, ...lines].join("\n") : "";
}
