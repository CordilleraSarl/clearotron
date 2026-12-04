// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// placement-owner.mjs — THE OWNER'S NAME IN A PLACEMENT ENTRY, WITH PLACEMENT'S OWN NOTE SET ASIDE.
//
// Placement often writes how sure it is beside the owner: "Corvane Holdings (activity unverified)", or "Unconfirmed —
// Corvane Holdings". The report names the owner as "Corvane Holdings". A line, finding or quote that names the owner was
// compared with the whole field, note included, so it never matched, and a right the report carried was counted lost.
// Over 83 saved runs, 5 such entries were counted lost this way.
//
// IDENTITY STAYS EXACT. The name is read out only where the field holds one owner and a note: a single name followed by a
// bracketed note that says how sure placement is, or such a note followed by one name. Nothing else is read out, and the
// field is then compared whole, as before:
//   · a field naming more than one owner ("A / B", "A vs B", "A; B", "A or B") names no single owner, and a line naming one
//     of them does not identify the right;
//   · a field that still carries a note after the name is read ("not extracted — creator unidentified on <platform>") holds
//     no clean name, so a line naming the platform identifies nothing;
//   · a note with no word of doubt ("Corvane (game ID 12345)") is not set aside;
//   · a note that says anything but how sure placement is, or about which role, is not set aside: "(probably Ostwind
//     Trading GmbH)" or "(likely a reseller for Ostwind)" names another party, so the field names no single owner.
// The comparison stays the caller's: the name returned here must still match in full. PURE, no imports.

/** Words placement writes to say how sure it is of an owner. */
const DOUBT = /\b(?:unverified|unconfirmed|unidentified|unknown|uncertain|presumed|probable|probably|likely|apparent|apparently|tbc|to\s+(?:be\s+)?(?:verify|verified|confirm|confirmed)|not\s+(?:yet\s+)?(?:verified|confirmed|identified|extracted))\b/i;
/** The words a note may hold and still be only a note of doubt: how sure placement is, and about which role. */
const NOTE_WORDS = new Set(["unverified", "unconfirmed", "unidentified", "unknown", "uncertain", "presumed", "probable", "probably",
  "likely", "apparent", "apparently", "tbc", "to", "be", "verify", "verified", "confirm", "confirmed", "not", "yet", "identified",
  "owner", "proprietor", "registrant", "holder", "operator", "seller", "publisher", "developer", "entity", "legal", "current", "of", "record",
  "activity", "status",
  "identity", "ownership", "attribution", "name"]);
/** A field naming more than one owner, or a disputed one: no single name can be read from it. */
const SEVERAL = /\/|;|\bvs\.?(?=\s|$)|\bversus\b|\bor\b|\bdisputed\b/i;
/** The note before a name: words of doubt, optionally naming the role ("Unverified legal owner"). */
const LEAD = /^((?:(?:unverified|unconfirmed|unidentified|unknown|uncertain|presumed|probable|likely|apparent|not\s+(?:yet\s+)?(?:verified|confirmed|identified|extracted))\s*)+(?:(?:legal\s+)?(?:owner|holder|operator|seller|entity|publisher|developer)(?:[\s-]+of[\s-]+record)?)?)/i;

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
/** Role words alone are no name: "owner of record" names nobody. */
const ROLE_ONLY = /^(?:(?:legal|the|an?)\s+)*(?:owner|holder|operator|seller|entity|publisher|developer)(?:[\s-]+of[\s-]+record)?$/i;
const isName = (s) => /\p{L}.*\p{L}/u.test(s) && !SEVERAL.test(s) && !DOUBT.test(s) && !ROLE_ONLY.test(s);
/** A note of doubt and nothing else: no other party, no second owner. */
const isDoubtOnly = (note) => DOUBT.test(note) && !SEVERAL.test(note)
  && String(note).split(/[^\p{L}]+/u).filter(Boolean).every((w) => NOTE_WORDS.has(w.toLowerCase()));

/**
 * The owner's name read out of placement's note, or null when the field is not one name with a note. PURE.
 * @param {string} raw the placement entry's `owner` as written
 * @returns {string|null}
 */
export function ownerNameInNote(raw) {
  const s = clean(raw);
  if (!s) return null;
  // "<name> (<note of doubt>)"
  const trailing = /^([^()[\]]+?)\s*[([]([^()[\]]*)[)\]]$/.exec(s);
  if (trailing && isDoubtOnly(trailing[2])) { const n = clean(trailing[1]); return isName(n) ? n : (SEVERAL.test(n) ? null : ownerNameInNote(n)); }
  // "<note of doubt> — <name>" or "<note of doubt>: <name>", the name possibly carrying a note of its own
  const lead = LEAD.exec(s);
  if (lead && lead[1].trim()) {
    const rest = s.slice(lead[1].length).trim();
    const sep = /^(?:[—–:]|-(?=\s))\s*(.+)$/.exec(rest);
    if (sep) { const n = clean(sep[1]); return isName(n) ? n : ownerNameInNote(n); }
    // "<note of doubt> (<name>)"
    const inner = /^[([]([^()[\]]+)[)\]]$/.exec(rest);
    if (inner) { const n = clean(inner[1]); return isName(n) ? n : null; }
  }
  return null;
}

/** The names a line, finding or quote may give this owner by: the field as written, and the name in placement's note. PURE. */
export function ownerNames(raw) {
  const s = clean(raw);
  if (!s) return [];
  const name = ownerNameInNote(s);
  return name && name !== s ? [s, name] : [s];
}

/** The owner as one owner is told from another: the name in placement's note where there is one, else the field. PURE. */
export const ownerIdentity = (raw) => ownerNameInNote(raw) ?? clean(raw);
