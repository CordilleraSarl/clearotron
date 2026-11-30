// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A RESEARCH LEVEL GOES OUT AS `effort` WHERE THE VENDOR NAMES ONE, AND AS THE DEPRECATED `preset` WHERE IT DOES NOT
// (providers/perplexity/src/core.js, levelField; design, 2026-11-29: a mechanical switch only where the provider documents
// an equivalent setting, and the request keeps its current search level).
//
// Perplexity renamed the Agent API's `preset` to `effort` as a naming change only, keeping `preset` as a deprecated alias,
// and names its effort levels fast, low, medium, high, xhigh and ultra. A level of one of those names is sent as `effort`,
// the same name; anything else this product sends keeps `preset`. And a stage that already holds an answer to a request
// from before the rename still finds it: the fingerprint names the level as it did.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildRequestBody, EFFORT_LEVELS, levelField, retriesForPreset } from "../../providers/perplexity/src/core.js";
import { researchRequestKey } from "../research-answers.mjs";

test("the vendor's effort levels go out as effort, at the same level; every other value keeps the deprecated preset", () => {
  assert.deepEqual([...EFFORT_LEVELS], ["fast", "low", "medium", "high", "xhigh", "ultra"]);
  for (const level of ["medium", "high", "xhigh"]) {
    const body = buildRequestBody({ task: "who uses the name", preset: level });
    assert.equal(body.effort, level, `${level} did not go out as effort`);
    assert.equal(Object.hasOwn(body, "preset"), false, `${level} was sent under both fields`);
    assert.equal(Object.keys(body)[0], "effort", "the level left its place in the body");
  }
  for (const level of ["pro-search", "deep-research", "advanced-deep-research"]) {
    const body = buildRequestBody({ task: "who uses the name", preset: level });
    assert.equal(body.preset, level, `${level} has no documented effort equivalent and must stay on preset`);
    assert.equal(Object.hasOwn(body, "effort"), false);
    assert.equal(levelField(level), "preset");
  }
});

test("the retries a level is given do not change with the field it goes out on", () => {
  for (const level of ["medium", "high", "xhigh", "pro-search", "deep-research"]) {
    const body = buildRequestBody({ task: "t", preset: level });
    assert.equal(retriesForPreset(body.effort ?? body.preset), retriesForPreset(level), level);
  }
});

test("an answer a stage holds from before the rename still answers the same request", () => {
  const now = buildRequestBody({ task: "who uses the name QZORVAK", preset: "high", allowFetch: true });
  // The same request as it went out before the rename: the level under `preset`, in the same place.
  const before = Object.fromEntries(Object.entries(now).map(([k, v]) => (k === "effort" ? ["preset", v] : [k, v])));
  const oldKey = createHash("sha256").update(JSON.stringify(before)).digest("hex").slice(0, 24);
  assert.equal(researchRequestKey(now), oldKey, "a resumed stage would ask again, and pay for, a question it already holds");
  // A different level is still a different question.
  assert.notEqual(researchRequestKey(buildRequestBody({ task: "who uses the name QZORVAK", preset: "medium", allowFetch: true })), oldKey);
});
