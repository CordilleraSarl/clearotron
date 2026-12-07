// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// Setup asked for the local US index's path as it asks for a key: masked, then confirmed as "received — N
// characters". The next line printed the path anyway (measured in a stranger walk of a beta, 2026-12-05). A
// path is a place on this machine, not a secret. These arms pin which register settings are masked, and
// that every question in the register step that asks a setting by name decides it in that one place.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { askedMasked, PROVIDERS } from "../../bin/onboard.mjs";

const ONBOARD = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "onboard.mjs");

test("every register credential is masked; the local US index's path is not", () => {
  let paths = 0, keys = 0;
  for (const spec of PROVIDERS) {
    for (const k of [...spec.credentials, ...(spec.optionalCredentials ?? [])]) {
      if (k === spec.uspToLocalKey) { paths++; assert.equal(askedMasked(spec, k), false, `${spec.id}: ${k} is a path and was masked`); }
      else { keys++; assert.equal(askedMasked(spec, k), true, `${spec.id}: ${k} is a credential and was shown`); }
    }
  }
  // Not vacuous: two registers read the index path (the US-only one requires it, the free tier offers it).
  assert.ok(paths >= 2, `only ${paths} register(s) ask for the index path`);
  assert.ok(keys >= 4, `only ${keys} credential(s) were checked`);
  assert.equal(askedMasked(null, "SOME_KEY"), true, "no register named: masked, the safe side");
});

test("each question in the register step that asks a setting by name decides masking through askedMasked", () => {
  // The step's questions print only in a terminal, so they are read from the source, as the closing screen's are.
  const src = readFileSync(ONBOARD, "utf8");
  const asks = src.match(/askValue\(`\$\{k\}:`, \{[^}]*\}/g) ?? [];
  assert.ok(asks.length >= 3, `found ${asks.length} question(s) asking a register setting by name; the arm reads nothing`);
  for (const a of asks) assert.match(a, /secret: askedMasked\(spec, k\)/, `a question masks without asking askedMasked: ${a}`);
  assert.match(src, /confirmOrKey\(`Set \$\{k\} now\?`, false, \{ key: askedMasked\(spec, k\) \}\)/,
    "the yes/no before an optional setting takes a pasted value as a key even where the setting is a path");
});
