// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A CONCERN JOINED TO A SPLIT OF A CHANGED CONCERN IS DECIDED AGAIN.
//
// When the record is rebuilt and a concern's evidence has moved, that concern is decided again whole, and the concerns
// an earlier decision split out of it are not carried. A concern joined to one of those splits, either way round, is
// then joined to a concern that changed: it is decided again too, never kept joined to a concern the record no longer
// holds. A split of a concern that did not change is carried with it, and so is a join to it. Invented names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carryDecisions } from "../concern-record-run.mjs";

const fin = (band) => ({ outcome: "finding", band, for: ["r1"], changesAdvice: { value: true, why: "invented" }, reasons: "invented" });
const joined = (into) => ({ outcome: "joined", into, reason: "the same owner, invented" });
const c = (key, uris, decision, builtHash, extra = {}) => ({ concernKey: key, builtHash, owner: { name: key.slice(6), aliases: [], identified: "register" },
  evidence: { records: uris.map((u, i) => ({ id: `r${i + 1}`, uri: u })), groups: [], pages: [] }, contrary: [], flags: [], coverage: [], decision, ...extra });
const split = (parent) => ({ splitFrom: { key: parent, reason: "a filing of another owner, invented" } });
const held = (yDecision, childDecision = fin("Medium")) => ({ concerns: [
  c("owner:pellam rigs", ["/mark/eu/810001"], fin("High"), "h-parent"),
  c("owner:tessaly forge", ["/mark/eu/810002"], childDecision, "h-child", split("owner:pellam rigs")),
  c("owner:wendle brook", ["/mark/eu/820001"], yDecision, "h-y"),
] });
const rebuilt = (parentHash) => ({ concerns: [
  c("owner:pellam rigs", ["/mark/eu/810001", "/mark/eu/810002"], null, parentHash),
  c("owner:wendle brook", ["/mark/eu/820001"], null, "h-y"),
] });
const view = (record) => record.concerns.map((x) => [x.concernKey, x.decision?.outcome ?? null]);

test("a concern joined into a split of a changed concern is decided again", () => {
  const { record, keys } = carryDecisions(held(joined("owner:tessaly forge")), rebuilt("h-parent-moved"));
  assert.deepEqual(keys, ["owner:pellam rigs", "owner:wendle brook"]);
  assert.deepEqual(view(record), [["owner:pellam rigs", null], ["owner:wendle brook", null]]);
  const present = new Set(record.concerns.map((x) => x.concernKey));
  assert.ok(record.concerns.every((x) => x.decision?.outcome !== "joined" || present.has(x.decision.into)), "a join names a concern the record lacks");
});

test("a concern a split of a changed concern was joined into is decided again", () => {
  const { keys } = carryDecisions(held(fin("Low"), joined("owner:wendle brook")), rebuilt("h-parent-moved"));
  assert.deepEqual(keys, ["owner:pellam rigs", "owner:wendle brook"]);
});

test("a split of a concern that did not change is carried, and so is a join to it", () => {
  const { record, keys } = carryDecisions(held(joined("owner:tessaly forge")), rebuilt("h-parent"));
  assert.deepEqual(keys, []);
  assert.deepEqual(view(record), [["owner:pellam rigs", "finding"], ["owner:tessaly forge", "finding"], ["owner:wendle brook", "joined"]]);
});
