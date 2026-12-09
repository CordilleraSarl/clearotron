// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// AN ADVISORY IN WHAT AN INSTALL SHIPS IS RECORDED, OR THE CHECK FAILS. The audit step used to be `npm audit
// --audit-level=moderate`, which has no way to say "read, and it does not reach us". scripts/npm-audit.mjs keeps that
// step's floor and adds a record per advisory, with its reason and a date to look again; an unrecorded advisory, a
// record past its date and a record the audit no longer reports each fail. The audit results below are invented in
// npm's own shape.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { judgeAudit, advisoriesBehind, EXCEPTIONS_FILE } = await import("../../scripts/npm-audit.mjs");

const advisory = (id, severity, pkg) => ({ source: 1, name: pkg, dependency: pkg, title: `An invented advisory in ${pkg}`, url: `https://github.com/advisories/${id}`, severity, range: "<=1.0.0" });
// A library flagged through the package it depends on, as npm reports exceljs through unzipper.
const audit = (severity = "high") => ({ vulnerabilities: {
  sheetlib: { name: "sheetlib", severity, isDirect: true, via: ["ziplib"], effects: [] },
  ziplib: { name: "ziplib", severity, isDirect: false, via: [advisory("GHSA-aaaa-bbbb-cccc", severity, "ziplib")], effects: ["sheetlib"] },
} });
const record = (over = {}) => ({ advisory: "GHSA-aaaa-bbbb-cccc", package: "ziplib", reason: "An invented reason it does not reach us.", until: "2026-12-31", ...over });
const TODAY = { today: "2026-12-08" };

test("an advisory nobody recorded fails, as the plain audit did", () => {
  const problems = judgeAudit(audit(), [], TODAY);
  assert.equal(problems.length, 2, "both the flagged package and the one flagged through it are named");
  assert.match(problems.join("\n"), /GHSA-aaaa-bbbb-cccc \(high\) .* is not recorded/);
});

test("one record clears the advisory and every package flagged through it", () => {
  assert.deepEqual(judgeAudit(audit(), [record()], TODAY), []);
  assert.deepEqual(advisoriesBehind(audit().vulnerabilities, "sheetlib").map((a) => a.id), ["GHSA-aaaa-bbbb-cccc"]);
});

test("a record past its date fails, so an exception is looked at again", () => {
  assert.match(judgeAudit(audit(), [record({ until: "2026-12-07" })], TODAY).join("\n"), /to be looked at again by 2026-12-07/);
  assert.deepEqual(judgeAudit(audit(), [record({ until: "2026-12-08" })], TODAY), [], "the date itself is still in date");
});

test("a record the audit no longer reports fails, so it is removed with the advisory", () => {
  assert.match(judgeAudit({ vulnerabilities: {} }, [record()], TODAY).join("\n"), /recorded but the audit no longer reports it/);
});

test("a record without its reason or its date is refused", () => {
  assert.match(judgeAudit(audit(), [record({ reason: "" })], TODAY).join("\n"), /a record needs advisory, package, reason and until/);
  assert.match(judgeAudit(audit(), [record({ until: "soon" })], TODAY).join("\n"), /a record needs advisory, package, reason and until/);
});

test("below the floor nothing needs a record, as with --audit-level=moderate", () => {
  assert.deepEqual(judgeAudit(audit("low"), [], TODAY), []);
});

test("the shipped record file is well formed: every entry has its advisory, package, reason and date", () => {
  const { exceptions } = JSON.parse(readFileSync(EXCEPTIONS_FILE, "utf8"));
  assert.ok(Array.isArray(exceptions));
  for (const e of exceptions) {
    assert.match(e.advisory, /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/);
    assert.ok(e.package && e.reason, `${e.advisory} has no package or reason`);
    assert.match(e.until, /^\d{4}-\d{2}-\d{2}$/);
  }
});
