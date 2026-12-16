// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE NUMBER A WATCH IS KEYED BY, ONE OFFICE AT A TIME.
//
// A watch follows one application at one office. Every later comparison rests on reading that exact filing, so
// the number is normalised once, here, and the same normal form is what a reply is matched against. Spaces,
// slashes and commas are dropped, because people paste numbers written that way. Nothing else is: a hyphen, a
// letter or a dot makes the number malformed rather than guessed at.
//
//   - US: the eight-digit serial number, including the 79 series the office gives international filings that
//     designate the United States. A number of seven digits or fewer is a registration number or an
//     international registration number, never a serial, and is turned away as such.
//   - EU: the application number, up to nine digits, padded to nine with the leading zeros the office writes.
//     An international registration that designates the EU is written W and eight digits, and is turned away.
//
// A refusal carries a reason code and the form the office expects. The sentence a person reads is the screen's,
// not this module's.

export const WATCH_OFFICES = Object.freeze(["US", "EU"]);

/** Why a number cannot key a watch. */
export const NUMBER_REFUSALS = Object.freeze(["unsupported-office", "malformed", "registration-number", "international-registration"]);

const SEPARATORS = /[\s/,]+/g;

/** What each office takes, as facts the screen words for itself. */
export const EXPECTED_NUMBER = Object.freeze({
  US: Object.freeze({ number: "serial", digits: 8 }),
  EU: Object.freeze({ number: "application", maxDigits: 9 }),
});

const refuse = (office, reason) => ({ ok: false, office, reason, expected: EXPECTED_NUMBER[office] ?? null });

/**
 * `{ ok: true, office, number, kind: "application" }`, or `{ ok: false, office, reason, expected }` with a reason
 * from NUMBER_REFUSALS. `office` is "US" or "EU" in any case; the number is the text a person typed.
 */
export function normaliseApplicationNumber(office, input) {
  const o = String(office ?? "").trim().toUpperCase();
  if (!WATCH_OFFICES.includes(o)) return { ok: false, office: o || null, reason: "unsupported-office", expected: null };
  const n = String(input ?? "").replace(SEPARATORS, "");
  if (!n) return refuse(o, "malformed");
  if (o === "EU") {
    if (/^W\d+[A-Z]?$/i.test(n)) return refuse(o, "international-registration");
    if (!/^\d{1,9}$/.test(n) || /^0+$/.test(n)) return refuse(o, "malformed");
    return { ok: true, office: o, number: n.padStart(9, "0"), kind: "application" };
  }
  if (/^(?:W|IR)\d+$/i.test(n)) return refuse(o, "international-registration");
  if (/^\d{8}$/.test(n)) return { ok: true, office: o, number: n, kind: "application" };
  if (/^\d{1,7}$/.test(n)) return refuse(o, "registration-number");
  return refuse(o, "malformed");
}

/** The key one filing is known by everywhere a watch stores or compares it. */
export const filingKey = ({ office, number }) => `${office}:${number}`;
