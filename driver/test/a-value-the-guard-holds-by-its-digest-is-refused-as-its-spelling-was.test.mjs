// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A VALUE THE GUARD HOLDS BY ITS DIGEST IS REFUSED EXACTLY AS ITS SPELLING WAS.
//
// The public guard refuses a few values it must not spell, because spelling them would publish what it refuses. It holds
// each as the SHA-256 of its lowercased letters (shared/reference-guard-classes.mjs heldTokens). Every word below is
// invented. Each arm asks the held form and the spelled pattern it replaces the same question over the same inputs, the
// refusals and the near misses together, so a held value that refused less, or more, than its spelling would fail here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CLASSES, digestOf, heldTokens, HELD_INSIDE_LENGTHS } from "../../shared/reference-guard-classes.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const spelled = (text, re) => [...String(text).matchAll(re)].map((m) => m[0]);

// The digest of each invented word, written out, so the test does not only trust the function it tests.
const ACCOUNT = "quorvantle";
const ACCOUNT_DIGEST = "80957f6d17e20541c2766dff35b2072736efe92a9fdca3254466d110d61bc1e4";
const RETIRED = "zantriloq";

test("a digest is the SHA-256 of the lowercased letters, whatever case it was written in", () => {
  assert.equal(digestOf(ACCOUNT), digestOf(ACCOUNT.toUpperCase()));
  assert.equal(digestOf("Quorvantle"), digestOf(ACCOUNT));
  assert.match(digestOf(ACCOUNT), /^[0-9a-f]{64}$/);
  assert.notEqual(digestOf(ACCOUNT), digestOf(`${ACCOUNT}s`));
});

test("a whole word held by its digest is refused where the spelled pattern refused it, and nowhere else", () => {
  const held = { word: [digestOf(ACCOUNT)] };
  const re = new RegExp(`\\b${ACCOUNT}[0-9]*\\b`, "gi");
  const inputs = [
    `The timer runs as ${ACCOUNT}.`, `root      ${ACCOUNT}2`, `${ACCOUNT.toUpperCase()} on the box`, `(${ACCOUNT}), then`,
    JSON.stringify({ user: ACCOUNT, home: `/srv/${ACCOUNT}/x` }), `${ACCOUNT}-reader and ${ACCOUNT}:x`, `a ${ACCOUNT}12 row`,
    // the near misses, each one a refusal the spelling never made
    `${ACCOUNT}s`, `x${ACCOUNT}`, `${ACCOUNT}_x`, `x_${ACCOUNT}`, `${ACCOUNT}2b`, "quorvant", "an ordinary sentence about accounts",
  ];
  for (const text of inputs) assert.deepEqual(heldTokens(text, held), spelled(text, re), text);
  assert.ok(inputs.filter((t) => heldTokens(t, held).length).length >= 7, "the refusals in the battery were refused");
});

test("a home directory held by its account's digest is refused as the spelled path was", () => {
  const held = { home: [digestOf(ACCOUNT)] };
  const re = new RegExp(`\\/home\\/${ACCOUNT}[0-9]*\\b`, "gi");
  const inputs = [
    `cd /home/${ACCOUNT}/agentplatform/x`, `cd /HOME/${ACCOUNT.toUpperCase()}`, `the pool at /home/${ACCOUNT}3/pool`, `file:///home/${ACCOUNT}`,
    JSON.stringify({ src: `file:///home/${ACCOUNT}/x` }),
    `cd /home/${ACCOUNT}x/pool`, `write /home/you/trademark/pool`, `/srv/${ACCOUNT}/x`, `https://example.com/home/${ACCOUNT}s`,
  ];
  for (const text of inputs) assert.deepEqual(heldTokens(text, held), spelled(text, re), text);
  assert.equal(heldTokens(`at /home/${ACCOUNT}/x`, held).length, 1);
});

test("a value held inside words is refused in a longer word, after a prefix and in any case, as the unanchored spelling was", () => {
  const held = { inside: [digestOf(RETIRED)] };
  const re = new RegExp(RETIRED, "gi");
  const inputs = [
    RETIRED, `x_${RETIRED}`, `${RETIRED}_agent`, `CLEAROTRON_${RETIRED.toUpperCase()}_ID`, `workspace-${RETIRED}/runs`,
    `${RETIRED}${RETIRED}`, `pre${RETIRED}post`, JSON.stringify({ agent: `${RETIRED}2` }),
    "zantril", `${RETIRED.slice(0, 4)} ${RETIRED.slice(4)}`, "nothing held here",
  ];
  for (const text of inputs) assert.deepEqual(heldTokens(text, held), spelled(text, re), text);
  assert.ok(RETIRED.length >= HELD_INSIDE_LENGTHS.min && RETIRED.length <= HELD_INSIDE_LENGTHS.max);
});

test("two lists of held values never answer for each other", () => {
  const a = { inside: [digestOf(RETIRED)] }, b = { inside: [digestOf("vellumcrake")] };
  assert.deepEqual(heldTokens(`x_${RETIRED}`, a), [RETIRED]);
  assert.deepEqual(heldTokens(`x_${RETIRED}`, b), []);
  assert.deepEqual(heldTokens("x_vellumcrake", b), ["vellumcrake"]);
});

test("the written digest of the invented account is its digest", () => {
  // Not a guard value: the check that `digestOf` is the plain SHA-256 it says, against a digest written out by hand.
  assert.equal(digestOf(ACCOUNT), ACCOUNT_DIGEST);
  assert.equal(digestOf(ACCOUNT.toUpperCase()), ACCOUNT_DIGEST);
});

test("every class that holds a value holds digests only, in a shape the matcher reads", () => {
  const holders = CLASSES.filter((c) => c.held);
  assert.ok(holders.length > 0, "no class holds a value, so this arm asserts about nothing");
  for (const c of holders) {
    for (const [kind, list] of Object.entries(c.held)) {
      assert.ok(["word", "home", "inside"].includes(kind), `${c.id}: ${kind} is a shape the matcher does not read`);
      assert.ok(list.length > 0 && list.every((d) => /^[0-9a-f]{64}$/.test(d)), `${c.id}: ${kind} holds something other than digests`);
    }
  }
});

test("no file that carries a held value's digest spells the value", () => {
  // The guard, the scan and the freezer are where the values once stood. None of them, nor this test, may write one out.
  const files = ["shared/reference-guard-classes.mjs", "shared/identifier-scan.mjs", "scripts/freeze-example-run.mjs",
    "driver/test/a-value-the-guard-holds-by-its-digest-is-refused-as-its-spelling-was.test.mjs"];
  for (const c of CLASSES.filter((x) => x.held))
    for (const f of files) {
      const text = readFileSync(join(REPO, f), "utf8");
      const everyShape = { word: Object.values(c.held).flat(), home: Object.values(c.held).flat(), inside: Object.values(c.held).flat() };
      assert.deepEqual(heldTokens(text, everyShape), [], `${f} spells a value the ${c.id} class holds`);
    }
});
