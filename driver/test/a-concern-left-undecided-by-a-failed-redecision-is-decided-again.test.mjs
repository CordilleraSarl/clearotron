// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A CONCERN LEFT UNDECIDED BY A FAILED RE-DECISION IS DECIDED AGAIN.
//
// When the delivery check rebuilds the record because what the decisions were built from moved, each moved concern is
// saved without its decision, and is decided again. When that decision fails, the record keeps those concerns
// undecided, which is what the failed repair says. A record decided in part is rebuilt on the next pass, never taken
// as it stands, and the rebuild hands every undecided concern back for a decision, even where its evidence has not
// moved again since. Invented names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carryDecisions } from "../concern-record-run.mjs";

const fin = (band) => ({ outcome: "finding", band, for: ["r1"], changesAdvice: { value: true, why: "invented" }, reasons: "invented" });
const c = (key, uri, decision, builtHash) => ({ concernKey: key, builtHash, owner: { name: key.slice(6), aliases: [], identified: "register" },
  evidence: { records: [{ id: "r1", uri }], groups: [], pages: [] }, contrary: [], flags: [], coverage: [], decision });

test("the concern a failed re-decision left undecided is handed back on the next rebuild", () => {
  // As the failed re-decision leaves it: the moved concern rebuilt, with its new evidence and no decision.
  const leftByTheFailure = { run: { decided: true }, concerns: [
    c("owner:vorlane quay", "/mark/eu/910001", fin("High"), "h-a"),
    c("owner:belcourt mill", "/mark/eu/920001", null, "h-b-moved"),
  ] };
  // The next pass: nothing has moved since.
  const rebuilt = { concerns: [c("owner:vorlane quay", "/mark/eu/910001", null, "h-a"), c("owner:belcourt mill", "/mark/eu/920001", null, "h-b-moved")] };
  const { record, keys } = carryDecisions(leftByTheFailure, rebuilt);
  assert.deepEqual(keys, ["owner:belcourt mill"]);
  assert.equal(record.concerns[0].decision.band, "High", "a concern whose evidence stands keeps its decision");
  assert.equal(record.concerns[1].decision, null);
});

