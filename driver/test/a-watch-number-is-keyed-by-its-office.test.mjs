// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the number a watch is keyed by, normalised per office, on invented numbers
//
// A WATCH NUMBER IS KEYED BY ITS OFFICE, AND A NUMBER OF ANOTHER KIND IS TURNED AWAY BY NAME.
//
// US: the eight-digit serial, the 79 series included. EU: up to nine digits, padded with the office's leading
// zeros. Spaces, slashes and commas are dropped; nothing else is. A registration number or an international
// registration number is refused with its own reason, never read as an application. Every number here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normaliseApplicationNumber, filingKey, NUMBER_REFUSALS } from "../watch/application-number.mjs";

const ok = (office, input) => normaliseApplicationNumber(office, input);

test("a US serial is eight digits, kept as written, the 79 series included", () => {
  assert.deepEqual(ok("US", "00000031"), { ok: true, office: "US", number: "00000031", kind: "application" });
  assert.equal(ok("us", "79999990").number, "79999990");
  assert.equal(ok("US", "00/000,031").number, "00000031", "slashes and commas are dropped");
  assert.equal(ok("US", " 0000 0031 ").number, "00000031", "spaces are dropped");
});

test("an EU number of up to nine digits gains the office's leading zeros", () => {
  assert.equal(ok("EU", "99999952").number, "099999952");
  assert.equal(ok("EU", "099999952").number, "099999952");
  assert.equal(ok("eu", "0 9999 9952").number, "099999952");
  assert.equal(ok("EU", "99,999/952").number, "099999952", "a number written with commas or slashes");
});

test("a registration or international registration number is turned away with its own reason", () => {
  assert.equal(ok("US", "9999990").reason, "registration-number", "seven digits is no US serial");
  assert.equal(ok("US", "W9999990").reason, "international-registration");
  assert.equal(ok("EU", "W09999990").reason, "international-registration");
  assert.equal(ok("EU", "W09999990A").reason, "international-registration");
  assert.deepEqual(ok("US", "9999990").expected, { number: "serial", digits: 8 }, "the refusal says which number to enter");
});

test("anything else is malformed, never guessed at", () => {
  for (const [office, input] of [["US", "000-00031"], ["US", "000000310"], ["US", ""], ["EU", "0999999520"], ["EU", "000000000"], ["EU", "09999995X"], ["US", null]])
    assert.equal(ok(office, input).reason, "malformed", `${office} ${input}`);
});

test("an office no watch reads is unsupported, and every reason is a declared one", () => {
  assert.equal(ok("GB", "00000031").reason, "unsupported-office");
  assert.equal(ok("", "00000031").reason, "unsupported-office");
  for (const [office, input] of [["GB", "9999991"], ["US", "9999991"], ["US", "W9999991"], ["US", "x"]])
    assert.ok(NUMBER_REFUSALS.includes(ok(office, input).reason));
});

test("the same filing has one key, however its number was typed", () => {
  assert.equal(filingKey(ok("EU", "99999952")), filingKey(ok("EU", "0 9999 9952")));
  assert.notEqual(filingKey(ok("EU", "099999952")), filingKey(ok("US", "09999952")));
});
