// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// record-goods.mjs — the goods and services text of each band record, read from the official records the run
// already holds. No register call: the register logs every record body it returns to the run's record ledger
// (`_driver/register-record-bodies.jsonl`), and the digest copies the ones it opens into `_records/`.
//
// WHY. A lawyer reading a crowded field reads the identical marks for the client's particular goods first
// (the crowded-field rule, the owner's ruling of 2026-09-21). The band row the placement step reads carries
// mark, classes, status and owner, and no goods, so that test could only be made by opening records one by
// one. The goods are on file: measured 2026-10-12 on two saved Clarivate runs, a body with goods for 1,423 of
// 1,423 band records and 5,220 of 5,220, logged before placement starts. A provider that logs only the
// records it fetched (Signa, Corsearch) has goods for those alone; every other record reads as unknown.
//
// UNKNOWN IS NOT A MISMATCH. A record with no goods on file passes a goods filter, the way a record that
// names no class passes the class scope (band-shape.mjs `inScope`): a filter must never hide a record for
// what the run simply does not hold.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { normalizeRecordUri } from "./registry-fidelity.mjs";
import { foldDiacritics } from "./form-neighbourhood.mjs";
import { parseVariantManifestModel } from "./variant-manifest-model.mjs";
import { canonicalJurisdictionCode } from "./jurisdiction-codes.mjs";
import { savedStatusPages, savedPageStatement, usSerialOf } from "./saved-register-pages.mjs";
import { paths, readJson } from "./run-record.mjs";
import { readRecordLogText, recordLogForms } from "../providers/_shared/record-log-file.mjs";   // the record log, plain or archived as .gz

/**
 * The registers whose language is English (ruled 2026-10-12): there, a goods statement with no language tag
 * is read as English. Everywhere else an untagged statement is unknown to the goods test; Canada and Hong Kong,
 * with two languages each, are unknown too. The list is data, and grows with evidence.
 */
export const ENGLISH_REGISTERS = new Set(["US", "GB", "IE", "AU", "NZ", "SG", "IN", "ZA"]);
const registerOf = (uri) => canonicalJurisdictionCode(String(normalizeRecordUri(uri) ?? "").match(/^\/mark\/([a-z0-9]+)\//i)?.[1]?.toUpperCase() ?? "");
/** Is an untagged statement on this record read as English? Only on an English-language register. PURE. */
export const untaggedIsEnglish = (uri) => ENGLISH_REGISTERS.has(registerOf(uri));

/** A Nice class as the engine compares it: "09", 9 and " 9 " are all "9". Anything else is "". */
export const niceClass = (c) => {
  const n = Number.parseInt(String(c ?? "").trim(), 10);
  return Number.isInteger(n) && n >= 1 && n <= 45 ? String(n) : "";
};

const isEnglish = (lang) => /^en\b/i.test(String(lang ?? "").trim());
const textOf = (v) => (typeof v === "string" ? v
  : Array.isArray(v) ? v.map(textOf).filter(Boolean).join("; ")
  : v && typeof v === "object" ? textOf(v.text ?? v.terms ?? v.description ?? "") : "");

// A PROVIDER'S WORDS FOR NO GOODS ARE NOT GOODS. A record can carry a statement whose whole text is a provider's marker: "No
// goods available", or "No greek supported" in the Greek slot of an EU record beside the real statements. Read as goods, the
// first made a record with nothing listed read as complete, and its words were tested against the client's as a statement that
// missed them. Measured 2026-11-05 on 142,151 distinct saved records: 965 descriptions and 387 translations of the first, on
// offices across the world and in several languages; 20,848 of "No greek supported" on Greek-tagged statements and 18,894 of
// "No bulgarian supported" on Bulgarian-tagged ones, all EU records. So the first is matched whole wherever it stands, and the
// second only on the slot of the language it names. A shape seen a handful of times ("not listed", "-") or as a translation of
// held wording ("no list", "not specified") is not treated as a marker: this rule describes provider boilerplate, and does not
// decide what counts as plausible goods. The record itself stays as it is.
const LANGUAGE_SLOT_MARKERS = Object.freeze({ el: "no greek supported", bg: "no bulgarian supported" });
/** Is this whole statement a provider's marker for no goods? `language` is the statement's own tag. PURE. */
export function isNoGoodsMarker(text, language = null) {
  const t = String(text ?? "").trim().replace(/^[-–—\s]+/, "").replace(/[.\s]+$/, "").toLowerCase();
  return t === "no goods available" || (t !== "" && t === LANGUAGE_SLOT_MARKERS[String(language ?? "").trim().toLowerCase()]);
}

/**
 * The goods of one official record body: [{classes, text}], one entry per class statement, or [] when the body
 * carries none. PURE. Each provider's shape, as its own code writes it:
 *   · Clarivate: goodsServices[{classes, language, description, translation, translation_language}];
 *   · Signa: _raw.classifications[{nice_class, goods_services_text, goods_services_language}];
 *   · EUIPO and the free tier: goodsAndServices[{classNumber, description}], where description is a string or
 *     [{language, terms}];
 *   · USPTO local: goodsAndServices as one string, no class;
 *   · anything else carrying goodsAndServices: read generically, class where one is named.
 * English is preferred where a statement offers it; otherwise the statement's own text.
 */
export function recordGoods(body, { english = true } = {}) {
  const b = Array.isArray(body) ? body[0] : body;
  if (!b || typeof b !== "object") return [];
  const out = [];
  // `en: false` marks a statement with no English the engine can use: its words cannot be tested against the
  // client's English goods words, so it is unknown to the goods test, never a mismatch.
  const push = (classes, text, original = null, en = true, extra = null) => {
    const t = String(text ?? "").trim(), o = String(original ?? "").trim();
    if (t && !isNoGoodsMarker(t)) out.push({ classes: [...new Set((classes ?? []).map(niceClass).filter(Boolean))], text: t, ...(o && o !== t ? { alt: o } : {}), ...(en ? {} : { en: false }), ...extra });
  };
  const tagged = (lang) => String(lang ?? "").trim() !== "";
  if (Array.isArray(b.goodsServices)) {
    for (const g of b.goodsServices) {
      // English as written; untagged, English only on an English-language register; else the translation,
      // tagged English, or untagged on such a register; else the original, unread.
      // A marker where a statement or its translation should be is no wording. A translation that is one gives way to
      // the held original, which says what language it is in, because the engine cannot test it against English words.
      const description = isNoGoodsMarker(textOf(g?.description), g?.language) ? "" : textOf(g?.description);
      const translationMarked = isNoGoodsMarker(textOf(g?.translation), g?.translation_language);
      const translation = translationMarked ? null : g?.translation;
      if (isEnglish(g?.language)) push(g?.classes, description, null, true);
      else if (!tagged(g?.language) && !translation) push(g?.classes, description, null, english);
      else if (translation && (isEnglish(g?.translation_language) || (!tagged(g?.translation_language) && english))) push(g?.classes, textOf(translation), description, true);
      else push(g?.classes, description || textOf(translation), null, false, translationMarked && description && tagged(g?.language) ? { language: String(g.language).trim() } : null);
    }
  }
  if (out.length === 0 && Array.isArray(b?._raw?.classifications)) {
    for (const c of b._raw.classifications) {
      const at = out.length;
      push([c?.nice_class], c?.goods_services_text, null, isEnglish(c?.goods_services_language) || (!tagged(c?.goods_services_language) && english));
      // The register's own flag, on the full record it serves (Signa, Retrieve Trademark, the classification
      // object's `goods_services_text_truncated`): true is a cut, false is whole, and no flag establishes nothing.
      if (out.length > at) {
        if (c?.goods_services_text_truncated === true) out[at].cut = true;
        else if (c?.goods_services_text_truncated !== false) out[at].unknown = true;
      }
    }
  }
  if (out.length === 0 && b.goodsAndServices != null) {
    const gs = b.goodsAndServices;
    // One string is the register's own statement as this install's US index holds it, whole (uspto-local). A list
    // is a register whose full-record operation this tree documents nowhere (EUIPO and the free tier): its goods
    // are read, and their completeness is not established.
    if (typeof gs === "string") push([], gs, null, english);
    else if (Array.isArray(gs)) {
      const from = out.length;
      for (const g of gs) {
        if (typeof g === "string") { push([], g, null, english); continue; }
        const d = g?.description;
        const en = Array.isArray(d) ? d.find((x) => isEnglish(x?.language)) : null;
        const chosen = Array.isArray(d) ? (en ?? d[0]) : d;
        push([g?.classNumber ?? g?.class ?? g?.niceClass ?? g?.nice_class], textOf(chosen ?? g?.text ?? g?.goods), null,
          Boolean(en) || (Array.isArray(d) ? !tagged(d[0]?.language) && english : english));
      }
      for (let i = from; i < out.length; i++) out[i].unknown = true;
    }
  }
  return out;
}

/**
 * WHAT A HELD RECORD'S GOODS REST ON: the operation its body came from, and whether that body supplies the goods
 * field at all. PURE. `operation` is read off the body's shape, as `recordGoods` reads it:
 *   · `record-text` — Clarivate's record text, the full record (its statements are whole: the accepted provenance);
 *   · `retrieve` — Signa's Retrieve Trademark, the full record, each statement with the register's own flag;
 *   · `bulk-register` — the register's own statement as this install's US index holds it, whole;
 *   · `undocumented` — any other shape: its completeness is not established.
 * `field` is `listed` (the field is there with goods), `empty` (there, listing none) or `none` (not there at
 * all): a body whose goods field is missing, or that will not parse, is not one that lists no goods.
 */
export function recordGoodsProvenance(body) {
  const b = Array.isArray(body) ? body[0] : body;
  if (!b || typeof b !== "object") return { operation: "undocumented", field: "none" };
  const said = (v, language = null) => { const t = String(textOf(v) ?? "").trim(); return t !== "" && !isNoGoodsMarker(t, language); };
  if (Array.isArray(b.goodsServices))
    return { operation: "record-text", field: b.goodsServices.some((g) => said(g?.description, g?.language) || said(g?.translation, g?.translation_language)) ? "listed" : "empty" };
  if (Array.isArray(b?._raw?.classifications))
    return { operation: "retrieve", field: b._raw.classifications.some((c) => said(c?.goods_services_text)) ? "listed" : "empty" };
  if (typeof b.goodsAndServices === "string") return { operation: "bulk-register", field: said(b.goodsAndServices) ? "listed" : "empty" };
  if (b.goodsAndServices != null) return { operation: "undocumented", field: recordGoods(b).length ? "listed" : "empty" };
  return { operation: "undocumented", field: "none" };
}

// ── WHAT A DECISION READS OF A HELD RECORD'S GOODS ───────────────────────────────────────────────────────────────
//
// A held record is served whole, in parts where it is long, and a long one carries its goods in every language the
// register holds: measured in testing, 2026-12-28, a first part of one held record carried its goods in four other
// languages and none of the English. The goods view is what a decision needs of that record to read its goods in the
// order's classes, from the same reader the goods test uses (`recordGoods`), so the two cannot disagree.

const QUALIFYING_FIELD = /disclaim|limitation|restrict|exclu|refus/i;
const GOODS_FIELDS = new Set(["goodsServices", "classifications", "goodsAndServices", "intClassDescriptions"]);
const NOT_THE_RECORDS = new Set(["_receipt", "_provenance"]);

/**
 * A HELD RECORD'S GOODS IN THE ORDERED CLASSES. `classes` are the order's classes; none means every class. PURE.
 *   · `shown`: each statement in those classes, and each that names no class, whole, in English where the record holds
 *     English (`from`: `registered`, as the register wrote it, or `translation`, the provider's translation of the statement
 *     as registered, with that statement's `language` where the record names it), else as registered (`original`, with its
 *     language). The register's own flags ride each one: `cut`, a statement the register marked as cut; `unknown`, one
 *     whose wholeness is not established.
 *   · `others`: statements left out because the record holds the same classes in English (its other language versions).
 *   · `otherClasses`: the classes the record holds outside the order, named, not shown.
 *   · `unlisted`: ordered classes the record lists nothing in, said only where every statement names its classes.
 *   · `beside`: what the record says beside its goods that bears on them (a disclaimer, a limitation, a refusal), as held.
 *   · `state`: `listed`; `none-in-classes`, goods held only in other classes; `empty`, a goods field listing none;
 *     `no-field`, a body with no goods field at all; `unparsable`, a body that is not a record. The last two are neither
 *     a record that lists no goods nor a record the run lacks.
 */
export function recordGoodsView(body, { classes = [], english = true } = {}) {
  const b = Array.isArray(body) ? body[0] : body;
  if (!b || typeof b !== "object") return { state: "unparsable", shown: [], others: 0, otherClasses: [], unlisted: [], beside: [] };
  const ordered = new Set((classes ?? []).map(niceClass).filter(Boolean));
  const inOrder = (s) => !ordered.size || !s.classes.length || s.classes.some((c) => ordered.has(c));
  const all = recordGoods(b, { english });
  const languageOf = new Map();
  for (const g of Array.isArray(b.goodsServices) ? b.goodsServices : []) {
    const t = textOf(g?.description).trim();
    if (t && String(g?.language ?? "").trim()) languageOf.set(t, String(g.language).trim());
  }
  const held = all.filter(inOrder);
  const englishIn = new Set(held.filter((s) => s.en !== false).flatMap((s) => s.classes));
  const englishNoClass = held.some((s) => s.en !== false && !s.classes.length);
  // A statement in another language is shown only where the record holds no English for a class of the order it names.
  const coveredInEnglish = (s) => (s.classes.length ? s.classes.filter((c) => !ordered.size || ordered.has(c)).every((c) => englishIn.has(c)) : englishNoClass);
  const shown = [], seen = new Set();
  let others = 0;
  for (const s of held) {
    if (s.en === false && coveredInEnglish(s)) { others++; continue; }
    const once = `${s.classes.join(",")}\u0000${s.text}`;
    if (seen.has(once)) continue;
    seen.add(once);
    const from = s.en === false ? "original" : s.alt ? "translation" : "registered";
    const language = from === "original" ? (s.language ?? languageOf.get(s.text) ?? null) : from === "translation" ? (languageOf.get(s.alt) ?? null) : null;
    shown.push({ classes: s.classes, text: s.text, from, ...(language ? { language } : {}), ...(s.cut ? { cut: true } : {}), ...(s.unknown ? { unknown: true } : {}) });
  }
  const recordClasses = [...new Set(all.flatMap((s) => s.classes))];
  const otherClasses = ordered.size ? recordClasses.filter((c) => !ordered.has(c)).sort((x, y) => Number(x) - Number(y)) : [];
  const everyNamed = all.length > 0 && all.every((s) => s.classes.length);
  const unlisted = ordered.size && everyNamed ? [...ordered].filter((c) => !recordClasses.includes(c)).sort((x, y) => Number(x) - Number(y)) : [];
  const beside = [], said = new Set();
  const walk = (v, path) => {
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (GOODS_FIELDS.has(k) || NOT_THE_RECORDS.has(k)) continue;
      const empty = x == null || x === "" || (Array.isArray(x) && !x.length) || (typeof x === "object" && !Array.isArray(x) && !Object.keys(x).length);
      if (QUALIFYING_FIELD.test(k) && !empty) {
        const value = typeof x === "string" ? x : JSON.stringify(x);
        if (!said.has(value)) { said.add(value); beside.push({ field: `${path}${k}`, value }); }
        continue;
      }
      if (Array.isArray(x)) x.forEach((e, i) => walk(e, `${path}${k}[${i}].`));
      else if (x && typeof x === "object") walk(x, `${path}${k}.`);
    }
  };
  walk(b, "");
  const field = recordGoodsProvenance(b).field;
  const state = field === "none" ? "no-field" : field === "empty" && !all.length ? "empty" : shown.length ? "listed" : "none-in-classes";
  return { state, shown, others, otherClasses, unlisted, beside };
}

/**
 * The goods view as the decision is served it, one line a statement, so a long view is split between statements and
 * never inside one. `head` carries what the record says it is (its mark, owner and status, where it names them). PURE.
 */
export function recordGoodsViewText(uri, view, { classes = [], head = {} } = {}) {
  const ordered = [...new Set((classes ?? []).map(niceClass).filter(Boolean))].sort((x, y) => Number(x) - Number(y));
  const whole = `band_record {"record_id": "${uri}"}`;
  const L = [`[goods of ${uri} ${ordered.length ? `in the ordered classes ${ordered.join(", ")}` : "in every class (this run's band shape names no ordered classes)"}, from the record this run holds. The whole record, every language: ${whole}]`];
  const said = ["mark", "owner", "status"].map((k) => (typeof head?.[k] === "string" && head[k].trim() ? `${k}: ${head[k].trim()}` : null)).filter(Boolean);
  if (said.length) L.push(said.join(" · "));
  if (view.state === "unparsable") L.push(`The record this run holds could not be read as a record, so its goods are not shown here. Open it whole: ${whole}.`);
  else if (view.state === "no-field") L.push("This record carries no goods field, so its goods are not held here. That does not mean the register lists no goods.");
  else if (view.state === "empty") L.push("This record's goods field lists no goods.");
  else if (view.state === "none-in-classes") L.push(`This record lists no goods in the ordered classes${view.otherClasses.length ? `; it lists goods in class ${view.otherClasses.join(", ")}` : ""}.`);
  const fromText = (s) => s.from === "registered" ? "as registered, in English"
    : s.from === "translation" ? `the provider's English translation of the statement as registered${s.language ? ` (${s.language})` : ""}`
    : `as registered${s.language ? `, in ${s.language}` : ""}; the record holds no English for it`;
  for (const s of view.shown) {
    const flags = [s.cut ? "this statement is cut short in the record this run holds; its end is not held" : null, s.unknown ? "whether this statement is whole is not established" : null].filter(Boolean);
    L.push(`${s.classes.length ? `class ${s.classes.join(", ")}` : "no class named"} — ${fromText(s)}${flags.length ? ` (${flags.join("; ")})` : ""}: ${s.text.replace(/\s*\n\s*/g, " ")}`);
  }
  if (view.state === "listed" && view.unlisted.length) L.push(`It lists no goods in class ${view.unlisted.join(", ")}.`);
  if (view.state === "listed" && view.otherClasses.length) L.push(`Its other classes, not shown here: ${view.otherClasses.join(", ")}.`);
  if (view.others) L.push(`${view.others} other-language version(s) of the statements above are not shown here.`);
  for (const q of view.beside) L.push(`Beside its goods, ${q.field}: ${q.value.replace(/\s*\n\s*/g, " ")}`);
  L.push(`[end of the goods of ${uri}]`);
  return L.join("\n");
}

/**
 * The goods of one official record body AS THE REGISTER HOLDS THEM, for a reader who asks for the original wording:
 * [{classes, text, language, translation}], one entry per class statement. `text` is the statement in its own
 * language, copied; `language` is that language where the record names it, else null; `translation` is the
 * provider's machine translation with its language, or null. A provider's marker for no goods is no statement.
 * PURE, over the same shapes recordGoods reads; a statement the record holds in several languages gives one entry
 * per language.
 */
export function recordGoodsAsRegistered(body) {
  const b = Array.isArray(body) ? body[0] : body;
  if (!b || typeof b !== "object") return [];
  const out = [];
  const lang = (l) => String(l ?? "").trim() || null;
  const push = (classes, text, language, translation = null) => {
    const t = String(text ?? "").trim();
    if (!t || isNoGoodsMarker(t, language)) return;
    out.push({ classes: [...new Set((classes ?? []).map(niceClass).filter(Boolean))], text: t, language: lang(language), translation });
  };
  if (Array.isArray(b.goodsServices)) {
    for (const g of b.goodsServices) {
      const tr = String(textOf(g?.translation) ?? "").trim();
      push(g?.classes, textOf(g?.description), g?.language,
        tr && !isNoGoodsMarker(tr, g?.translation_language) ? { text: tr, language: lang(g?.translation_language) } : null);
    }
  }
  if (out.length === 0 && Array.isArray(b?._raw?.classifications))
    for (const c of b._raw.classifications) push([c?.nice_class], c?.goods_services_text, c?.goods_services_language);
  if (out.length === 0 && b.goodsAndServices != null) {
    const gs = b.goodsAndServices;
    if (typeof gs === "string") push([], gs, null);
    else if (Array.isArray(gs)) {
      for (const g of gs) {
        if (typeof g === "string") { push([], g, null); continue; }
        const classes = [g?.classNumber ?? g?.class ?? g?.niceClass ?? g?.nice_class];
        if (Array.isArray(g?.description)) for (const d of g.description) push(classes, textOf(d), d?.language);
        else push(classes, textOf(g?.description ?? g?.text ?? g?.goods), null);
      }
    }
  }
  return out;
}

// THE RAW GOODS LIST SAYS NOTHING THE NORMALISED ONE DOES NOT. A Clarivate record holds its goods twice: as the
// register wrote them (`_raw.goodsServices.intClassDescriptions`) and as the provider maps them, item for item,
// into `goodsServices` beside it (providers/clarivate/src/core.js `normalizeGoodsServices`). On a crowded test
// run, 2026-10-13, the raw goods were 22.7 of the 53.5 MB of record text, and all 1,348 records held both
// lists. Only the five fields that mapping reads are known here: a raw item carrying any other field, classes
// written other than as numbers between commas (one statement may cover several classes: "9,35,42"), or any
// value the normalised item does not repeat exactly means the raw list says something of its own. The rest of
// the raw goods block (a national class list, on six of those records) is not the normalised list's to carry.
const RAW_GOODS_FIELDS = new Set(["intClassNumber", "intGoodsLanguageCode", "intGoodsServicesDescription",
  "cmComputerTranslationIntGoodsLanguageCode", "cmComputerTranslationIntGoodsServicesDescription"]);

/** Does the record's `goodsServices` carry its raw international goods list item for item, so that list adds nothing? PURE. */
export function rawGoodsCarried(body) {
  const items = body?._raw?.goodsServices?.intClassDescriptions, norm = body?.goodsServices;
  if (!Array.isArray(items) || !items.length || !Array.isArray(norm) || norm.length !== items.length) return false;
  return items.every((d, i) => {
    const n = norm[i];
    if (!d || typeof d !== "object" || Array.isArray(d) || !n || typeof n !== "object") return false;
    if (Object.keys(d).some((k) => !RAW_GOODS_FIELDS.has(k))) return false;
    const cls = String(d.intClassNumber ?? "").trim();
    if (cls !== "" && !/^\d+(\s*,\s*\d+)*$/.test(cls)) return false;
    const classes = cls === "" ? [] : cls.split(",").map((c) => Number(c.trim()));
    const same = (a, b) => (a ?? null) === (b ?? null);
    return Array.isArray(n.classes) && n.classes.length === classes.length && n.classes.every((c, j) => c === classes[j])
      && same(d.intGoodsLanguageCode, n.language) && same(d.intGoodsServicesDescription, n.description)
      && same(d.cmComputerTranslationIntGoodsLanguageCode, n.translation_language)
      && same(d.cmComputerTranslationIntGoodsServicesDescription, n.translation);
  });
}

// A RECORD'S GOODS ARE SERVED ONCE. A Clarivate record carries the register's raw goods list beside the
// normalised goods the provider maps from it item for item (record-goods.mjs `rawGoodsCarried`), so every goods
// statement was read twice. On a crowded test run, 2026-10-13, one synthesis attempt read 10.79 MB of record
// text in 549 calls; served this way, the same records come to 6.04 MB in 398. Where the normalised goods carry
// the raw list, the record is served without that list, in the file's own layout and field order, and anything
// else in the raw goods block stays; where they do not, or the text is not a record, it is served as it
// stands. The file on disk is never touched, and the reading audit says how much was left out.
export function recordAsServed(text) {
  let body;
  try { body = JSON.parse(text); } catch { return { text, audit: {} }; }
  if (!rawGoodsCarried(body)) return { text, audit: {} };
  const goods = { ...body._raw.goodsServices };
  delete goods.intClassDescriptions;
  const raw = { ...body._raw, goodsServices: goods };
  if (!Object.keys(goods).length) delete raw.goodsServices;
  const indent = /^\{\n( +)"/.exec(text)?.[1]?.length ?? 0;
  const served = JSON.stringify({ ...body, _raw: raw }, null, indent) + (text.endsWith("\n") ? "\n" : "");
  return { text: served, audit: { raw_goods_left_out: text.length - served.length } };
}

/**
 * Every record's goods this run holds, by canonical record uri: Map(uri → [{classes, text}]). Read from the
 * record ledger, then from `_records/`, the later copy of a record winning, as `band_record` reads them. A
 * missing or unreadable file contributes nothing; the index is then simply smaller, never wrong.
 */
export function bandGoodsIndex(runDir) {
  const index = new Map();
  const take = (uri, body) => {
    const key = normalizeRecordUri(uri);
    if (!key) return;
    const goods = recordGoods(body, { english: untaggedIsEnglish(key) });
    if (goods.length) index.set(key, goods);
  };
  const ledger = paths(runDir).registerRecordBodies;
  const forms = recordLogForms(ledger);
  if (forms.plain || forms.gz) {
    let text = "";
    try { text = readRecordLogText(ledger); } catch { text = ""; }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      take(row?.target, row?.body);
    }
  }
  const dir = join(runDir, "_records");
  if (existsSync(dir)) {
    let names = [];
    try { names = readdirSync(dir).filter((n) => n.endsWith(".json")); } catch { names = []; }
    for (const n of names) {
      try { const body = readJson(join(dir, n)); take(body?._uri ?? body?.uri, body); } catch { /* unreadable: skip */ }
    }
  }
  return index;
}

/** The goods of one band row from an index, or null when the run holds none for it. PURE. */
export const goodsFor = (index, record) => index?.get(normalizeRecordUri(record?.record_id)) ?? null;

/**
 * The goods a band row holds itself, where the register's search answer carries them: Signa sends each record's
 * class statements on the search row (`raw.classifications`) and flags a statement it cut. Each statement is read as
 * a held body's is (`recordGoods`) and marked `cut: true` where the register cut it, so a statement that stops early
 * is never read as the whole of its class. null when the row holds none. PURE.
 *
 * WHOLE ONLY WHERE THE ANSWER SAYS SO. The search answer our request asks for is the register's default, which it
 * documents as "the first 280 characters" of each statement (docs.signa.so, Search Trademarks, "Response options",
 * `include`: "`full_goods_services` returns the full goods and services text instead of the first 280
 * characters"). A row from such an answer reads as before: a statement shorter than 280 characters is whole, a
 * flagged one is cut, and an unflagged one of 280 characters or more is marked `unknown: true`: its completeness is
 * not established, and missing words in it establish nothing.
 *
 * A SEARCH NOW ASKS FOR THE FULL TEXT (providers/signa/src/core.js, buildSearchRequest), and its rows say so
 * (`goods_whole: true`). On such a row an unflagged statement is whole at any length, and a flagged one is still cut.
 *
 * THE REGISTER'S OWN PAGE, WHERE THE RUN'S RESEARCH SAVED IT. `pages` are the status pages the run's research saved
 * (saved-register-pages.mjs `savedStatusPages`). A statement cut or not established whole on a US record's row is read
 * as the page's statement for its class, whole, where that statement begins with the row's own copy, and it carries the
 * question that saved the page (`page: {question}`). A statement whole on the row is left as it is, and so is one no
 * saved page continues.
 */
export const DEFAULT_ANSWER_CUT = 280;
export function rowGoods(row, pages = null) {
  const classes = Array.isArray(row?.raw?.classifications) ? row.raw.classifications : null;
  if (!classes) return null;
  const english = untaggedIsEnglish(normalizeRecordUri(row?.record_id));
  const serial = pages ? usSerialOf(row) : "";
  const out = [];
  for (const c of classes) {
    const [g] = recordGoods({ _raw: { classifications: [c] } }, { english });
    if (!g) continue;
    const { cut: _cut, unknown: _unknown, ...whole } = g;   // the row's own rule below, not the full record's
    const mark = c?.goods_services_text_truncated === true ? { cut: true }
      : row?.goods_whole !== true && [...String(c?.goods_services_text ?? "")].length >= DEFAULT_ANSWER_CUT ? { unknown: true } : null;
    const page = mark && serial ? savedPageStatement(pages, serial, whole.classes[0], whole.text) : null;
    out.push(page ? { ...whole, text: page.text, page: { question: page.question } } : { ...whole, ...mark });
  }
  // A CLASS WHOSE TEXT THE MERGED BAND SET ASIDE (named-band.mjs `rowAsHanded`, outside the order's classes) is an entry
  // marked `setAside` with no text: the class is on the record, and its wording is not here, which establishes nothing
  // about it. It is never the register listing no goods, and never a search not made.
  // Where the merge saved the shape's own goods test's answer on the record's whole wording (`setAsideTestAnswer`), the
  // entry carries it, and only a test on the same word list reads it (`goodsWordCounter`'s `setAsideTest`).
  const aside = Array.isArray(row?.goods_set_aside?.classes) ? row.goods_set_aside.classes : [];
  const test = row?.goods_set_aside?.test && typeof row.goods_set_aside.test === "object" ? row.goods_set_aside.test : null;
  for (const n of aside) out.push({ classes: [String(n)], text: "", setAside: true, ...(test ? { test } : {}) });
  return out.length ? out : null;
}

/**
 * Was a statement of these goods cut short by the register? A record whose statements match no word, while one of
 * them stops where the register cut it, is unknown to the goods test, not a mismatch: the words cut off may be the
 * client's. Only goods read off a band row carry the mark (`rowGoods`); a held body's statements are whole. PURE.
 */
export const statementCut = (goods) => (goods ?? []).some((g) => g?.cut === true);

/** Is a statement of these goods one whose completeness is not established (`rowGoods`, `recordGoods`)? PURE. */
export const completenessUnknown = (goods) => (goods ?? []).some((g) => g?.unknown === true);
/** Was a class's wording set aside from the merged band (`rowGoods`)? Its words may be the client's. PURE. */
export const statementSetAside = (goods) => (goods ?? []).some((g) => g?.setAside === true);
/** Could words cut off, not shown, or set aside from these goods be the client's? Then a statement matching none is unknown. PURE. */
const notWhole = (goods) => statementCut(goods) || completenessUnknown(goods) || statementSetAside(goods);

/** How many records rest on each kind of goods evidence: a held body, a row's whole statements, a row's statements cut short or not established whole, a row whose other classes' wording was set aside, or none. PURE. */
export function goodsEvidence(records, goods) {
  const out = { held: 0, complete: 0, cut: 0, unknown: 0, setAside: 0, none: 0 };
  for (const r of Array.isArray(records) ? records : []) {
    if (goods?.held?.(r)) { out.held++; continue; }
    const g = goods ? goods.of(r) : null;
    if (!g) out.none++; else if (statementCut(g)) out.cut++; else if (completenessUnknown(g)) out.unknown++;
    else if (statementSetAside(g)) out.setAside++; else out.complete++;
  }
  return out;
}

const fold = (s) => foldDiacritics(String(s ?? "")).toLowerCase();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The forms of one goods word: as given, its singular where it is given as a plural, and the plural of each,
 * with the endings s, es and ies. Every form is a whole word, so "car" is never "cards". A word that ends in
 * s without being a plural ("apparatus", "status", "glass") keeps its own spelling. PURE.
 */
export function goodsWordForms(word) {
  const w = fold(word).trim();
  const singulars = new Set([w]);
  if (/\p{L}{2,}ies$/u.test(w)) singulars.add(`${w.slice(0, -3)}y`);
  if (/(?:s|x|z|ch|sh|o)es$/u.test(w)) singulars.add(w.slice(0, -2));             // boxes, tomatoes
  if (/\p{L}{2,}ves$/u.test(w)) { singulars.add(`${w.slice(0, -3)}f`); singulars.add(`${w.slice(0, -3)}fe`); }   // shelves, knives
  if (/\p{L}{2,}[^sui]s$/u.test(w)) singulars.add(w.slice(0, -1));
  const forms = new Set(singulars);
  for (const f of singulars) {
    forms.add(/(?:s|x|z|ch|sh)$/u.test(f) ? `${f}es` : `${f}s`);
    if (/[^aeiou]o$/u.test(f)) forms.add(`${f}es`);
    if (/[^aeiou]y$/u.test(f)) forms.add(`${f.slice(0, -1)}ies`);
    if (/\p{L}fe?$/u.test(f)) forms.add(`${f.replace(/fe?$/u, "")}ves`);
  }
  return [...forms].sort((x, y) => y.length - x.length);
}

/**
 * A counter for a list of goods words: how many of the words or phrases appear whole in the goods, or null
 * when the record has no goods on file, or when there are no words to look for. Case and diacritics are
 * folded, and the original wording is read beside its English translation. With `stems`, each word of a
 * word or phrase matches its singular and plural forms (`goodsWordForms`), at word boundaries, never as the
 * start of a longer word. PURE.
 */
export function goodsWordCounter(words, { stems = false, setAsideTest = false, testKey = null } = {}) {
  // A phrase's words are separated by spaces or hyphens alike: "mobile phone" is "mobile-phone".
  const phrase = (w) => w.split(/[\s-]+/).filter(Boolean).map((x) => (stems ? `(?:${goodsWordForms(x).map(escape).join("|")})` : escape(x))).join("[\\s-]+");
  const list = (Array.isArray(words) ? words : [words]).map((w) => fold(w).trim()).filter(Boolean);
  const res = list.map((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${phrase(w)}($|[^\\p{L}\\p{N}])`, "u"));
  const key = setAsideTest ? (testKey ?? goodsTestKey(words, { stems })) : null;
  return (goods) => {
    // A record whose wording the merge set aside is read on the answer the merge saved for this same list.
    const saved = key ? savedAnswer(goods, key) : undefined;
    if (saved !== undefined) return !res.length || saved == null ? null : list.filter((w) => saved.has(w)).length;
    const readable = (goods ?? []).filter((g) => g.en !== false);
    if (!res.length || !readable.length) return null;
    const text = fold(readable.map((g) => (g.alt ? `${g.text}\n${g.alt}` : g.text)).join("\n"));
    const n = res.filter((re) => re.test(text)).length;
    return n === 0 && (classUnread(goods) || notWhole(goods)) ? null : n;
  };
}

/**
 * THE SHAPE'S OWN TEST, ANSWERED ON THE WORDING THE MERGE HELD. Before a class's wording is set aside (named-band.mjs
 * `rowAsHanded`), the merge runs the band shape's goods test (`shapeGoodsTest`) on the record's whole wording, every
 * statement joined as the test joins them, and saves the answer on the record with a key for the word list: the words
 * matched, an empty list for a known zero, or null where the test could not tell (wording cut, completeness not
 * established, or a class in no language the engine reads). A test on that same list returns the saved answer for the
 * record as a whole, so a phrase across the boundary of a removed statement is neither lost nor made. Any other list,
 * such as a lookup's own goods words, is not answered, and a set-aside class stays "cannot tell" to it. The answer
 * describes the wording at the merge: a register page the run saves later is read by `band_record`, not by it. PURE.
 */
export function goodsTestKey(words, { stems = false } = {}) {
  const list = [...new Set((Array.isArray(words) ? words : [words]).map((w) => fold(w).trim()).filter(Boolean))].sort();
  return createHash("sha256").update(JSON.stringify({ stems: Boolean(stems), words: list })).digest("hex").slice(0, 16);
}
export function setAsideTestAnswer(statements, { words = [], stems = false } = {}) {
  const list = (Array.isArray(words) ? words : [words]).map((w) => String(w ?? "").trim()).filter(Boolean);
  if (!list.length || !Array.isArray(statements) || !statements.length) return null;
  return { key: goodsTestKey(list, { stems }), matched: goodsWordsMatched(list, { stems })(statements) };
}
// The answer the merge saved for a record, where it saved one for this word list: the folded words matched, or null
// where the test could not tell. undefined where nothing was saved for this list, and the record is read as it stands.
const savedAnswer = (goods, key) => {
  const aside = (goods ?? []).filter((g) => g?.setAside === true);
  if (!aside.length || !aside.every((g) => g?.test?.key === key)) return undefined;
  const matched = aside[0].test.matched;
  return Array.isArray(matched) ? new Set(matched.map((w) => fold(w).trim())) : null;
};

/**
 * Does a class of these goods have no statement the engine can read? A record whose readable statements match
 * no word, while one of its classes is written only in a language the engine cannot use, is unknown to the
 * goods test, not a mismatch. A class with an English statement beside its other languages is read. PURE.
 */
export function classUnread(goods) {
  const read = new Set(), unread = new Set();
  let readNone = false, unreadNone = false;
  for (const g of goods ?? []) {
    const cls = Array.isArray(g?.classes) ? g.classes : [];
    if (g?.en === false) { if (cls.length) for (const c of cls) unread.add(c); else unreadNone = true; }
    else if (cls.length) for (const c of cls) read.add(c);
    else readNone = true;
  }
  return [...unread].some((c) => !read.has(c)) || (unreadNone && !readNone);
}

/**
 * Which of the client's goods words a record's goods hold, as the words themselves, in the list's order;
 * null when the record has no goods on file or there are no words. A shape line shows them as "k of N:
 * the words", which is the goods ground made visible on the line. PURE.
 */
export function goodsWordsMatched(words, { stems = false, setAsideTest = false } = {}) {
  const list = (Array.isArray(words) ? words : [words]).map((w) => String(w ?? "").trim()).filter(Boolean);
  const key = setAsideTest ? goodsTestKey(list, { stems }) : null;
  const tests = list.map((w) => [w, goodsWordCounter([w], { stems })]);
  return (goods) => {
    const saved = key ? savedAnswer(goods, key) : undefined;
    if (saved !== undefined) return !list.length || saved == null ? null : list.filter((w) => saved.has(fold(w).trim()));
    if (!list.length || !(goods ?? []).some((g) => g.en !== false)) return null;
    const hit = tests.filter(([, t]) => t(goods) === 1).map(([w]) => w);
    return hit.length === 0 && (classUnread(goods) || notWhole(goods)) ? null : hit;
  };
}

/** The same test as true or false: any word present, none present, or null when it cannot be told. PURE. */
export function goodsWordMatcher(words) {
  const count = goodsWordCounter(words);
  return (goods) => { const n = count(goods); return n == null ? null : n > 0; };
}

/**
 * The order as the band shape reads it: the job, with the goods wording, territories and geography taken
 * from the run's own instructed scope, written from the order at intake before any model reads it. A
 * stage replayed from a job rebuilt out of the run's status carries none of those three, so reading them
 * from the job alone would sort a replay's shape differently from the run's. IMPURE (reads the run).
 */
export function instructedOrder(P, job = null) {
  let scope = null;
  try { scope = readJson(P.instructedScope); } catch { scope = null; }
  const order = { ...(job ?? {}) };
  for (const k of ["goods", "jurisdictions", "geography"]) if (scope?.[k] != null) order[k] = scope[k];
  return order;
}

/**
 * What the band shape needs to sort the band by the client's goods: the goods reader over this run's own
 * records; the goods test, which is the client's product words when the variants stage names them and the
 * goods words otherwise, matched as stems and saying which it is; and the word the register's goods-narrowed
 * search asked for beside the one the variants stage named. The client's markets come from the caller:
 * this module is loaded by the band tool server, which reads no account settings. IMPURE (reads the run).
 * Any part that cannot be read is simply absent, and the shape sorts without it.
 *
 * A record's goods are its held body's, and where the run holds no body, the statements its band row carries
 * (`rowGoods`), continued from the register's own pages the run's research saved. `held` says which: a line's goods
 * are "on file" only where a body is held, because that is the record `band_record` can open. `records` are the
 * band's, so the shape tests goods whenever either is held. The saved pages are read once, for the first record with
 * no body held.
 */
/**
 * The words the band shape's goods test reads: the particular goods when the variants stage names them, as stems, else
 * the goods words (ruled 2026-10-12), with the manifest they came from. The merge reads the same list, to record the
 * test's answer for wording it sets aside (named-band.mjs `rowAsHanded`). IMPURE: reads the run's variant manifest.
 */
export function shapeGoodsTest(P) {
  let model = null;
  try { if (existsSync(P.variantManifestModel)) model = parseVariantManifestModel(readFileSync(P.variantManifestModel, "utf8")); } catch { model = null; }
  const product = Array.isArray(model?.product_words) && model.product_words.length;
  const words = product ? model.product_words : Array.isArray(model?.goods_words) ? model.goods_words : [];
  // the word list the shape groups on is matched as stems, whichever source it came from
  return { model, words, stems: true, source: product ? "product_words" : words.length ? "goods_words" : "none" };
}

export function bandShapeGoods(P, records = []) {
  const { model, words, source, stems } = shapeGoodsTest(P);
  let searched = "";
  try {
    const plan = readJson(P.registerPlan);
    searched = String((plan?.entries ?? []).find((e) => /\+goods($|-)/.test(String(e?.qid ?? "")))?.term ?? "");
  } catch { searched = ""; }
  const manifestDominant = String(model?.dominant_element ?? "");
  const index = bandGoodsIndex(P.runDir);
  // A set-aside class is read through the answer the merge recorded for this same list (`setAsideTestAnswer`).
  const hits = goodsWordCounter(words, { stems, setAsideTest: true });
  const held = (r) => goodsFor(index, r);
  let pages = null;
  const saved = () => (pages ??= savedStatusPages(P.runDir)());
  const rowsHold = Array.isArray(records) && records.some((r) => r && typeof r === "object" && rowGoods(r));
  const goods = index.size || rowsHold ? { of: (r) => held(r) ?? rowGoods(r, saved()), held: (r) => held(r) != null, hits, matched: goodsWordsMatched(words, { stems, setAsideTest: true }) } : null;
  const goodsTest = { source, words };
  return { goods, goodsTest, goodsWordCount: words.length, dominantTerm: searched || manifestDominant, manifestDominant };
}
