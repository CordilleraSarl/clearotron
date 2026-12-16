// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — who may keep following a filing, asked through the portal's own permission; an invented guest list
//
// A WATCH FOLLOWS THE PERMISSION TO ORDER A CLEARANCE IN ITS COMPANY, AND A GUEST LIST THAT CANNOT BE READ STOPS NOBODY.
//
// A person keeps a watch while they may order a clearance in the watch's company. Losing the company, or Run, is an
// explicit no and stops the watch. A guest list that cannot be read is no answer at all, and stops nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { followerAccess, grantsForPass } from "../watch/access.mjs";

const GRANTS = {
  tenants: {
    "example-org": { name: "Example Org", accounts: ["example-studio"], users: { "*@example-org.invalid": "*", "guest@outside.invalid": ["example-studio"] } },
  },
  people: { "*@example-org.invalid": { run: true }, "guest@outside.invalid": { run: false } },
};
const watch = (email, account = "example-studio", organisation = null) => ({ email, account, organisation });

test("a person who may order a clearance in the company keeps the watch", () => {
  assert.equal(followerAccess(GRANTS)(watch("anna@example-org.invalid")), true);
});

test("a person without the company, or without Run, is an explicit no", () => {
  const may = followerAccess(GRANTS);
  assert.equal(may(watch("anna@example-org.invalid", "another-company")), false, "not their company");
  assert.equal(may(watch("guest@outside.invalid")), false, "their company, but Run is off");
  assert.equal(may(watch("stranger@elsewhere.invalid")), false, "on nobody's list");
});

test("a guest list that cannot be read is no answer, and stops nobody", () => {
  assert.equal(followerAccess(null)(watch("anna@example-org.invalid")), null);
  assert.equal(grantsForPass(() => { throw new Error("unreadable"); }), null);
  assert.deepEqual(grantsForPass(() => GRANTS), GRANTS);
});
