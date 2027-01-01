// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FINDING LISTS AS ITS OWNER'S ONLY WHAT ITS CONCERN HOLDS AS ITS OWNER'S, AND NAMES WHAT THE JOIN WEIGHED WHERE IT
// BELONGS. A concern holds a registration as its owner's when it is one of its own records, a filing of one of its groups,
// or a record a join brought on the ground of the same owner on the register. A record joined on another ground, the same
// business or the same listing, is named, where the decision weighed it, in `weighed_sources`. Any other registration the
// finding lists is reported with where the record holds it, and the report says no more than that: where a record sits
// says nothing of who owns it, so a filing of the same owner held by another concern is reported as held there, never as
// another owner's. The concern's own record that its decision does not cite is still its owner's, and is not reported. A
// source the decision did not weigh, attached or answered as bearing on neither side, is owed nothing and cannot be
// listed as weighed. A record written before joins named their ground is not judged on it. The writer's check reports
// each case to the review; nothing here reaches a client surface, and the live-filings warning reads the decisions, as
// before. Every owner, mark and address is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { joinedSourcesUnnamed, registrationsHeldElsewhere, writerContradictions } from "../concern-record.mjs";
const uris = (xs) => xs.map((x) => x.uri);
const HELD_KINDS = /joined-source-unnamed|registration-held-elsewhere/;
import { weighedSourceTest } from "../weighed-sources.mjs";

const OWN = "/mark/eu/q1";                      // the host owner's own registration
const PROTECTED = "/mark/eu/q2";                // a live identical registration of the same owner on the register, joined
const PENDING = "/mark/eu/q3";                  // a pending filing of another business, joined on the same-business ground
const OTHERS = "/mark/eu/z9";                   // a filing another concern's group holds
const FAN_PAGE = "https://wiki.example/quill";  // an unrelated page, joined and weighed neither way
const GROUP_FILING = "/mark/eu/g7";

const joined = (key, shows) => ({ concernKey: key, owner: { name: key, aliases: [], identified: "register" },
  evidence: { pages: [], records: [], groups: [] }, contrary: [], flags: [], coverage: [],
  decision: { outcome: "joined", into: "owner:quill holdings", reason: "shown", ...(shows ? { shows } : {}) } });
const host = (forIds = ["r1", "r2", "r3"]) => ({
  concernKey: "owner:quill holdings", owner: { name: "Quill Holdings Ltd", aliases: [], identified: "register" },
  evidence: {
    pages: [{ id: "p1", url: FAN_PAGE, key: FAN_PAGE, labels: [], rows: [], joinedFrom: "page:wiki.example/quill", joinedId: "p1" }],
    records: [
      { id: "r1", uri: OWN, trademark: "QUILLMERE", status: "registered" },
      { id: "r2", uri: PROTECTED, trademark: "QUILLMERE", status: "registered", joinedFrom: "owner:quill holdings sa", joinedId: "r1" },
      { id: "r3", uri: PENDING, trademark: "QUILLMERE PLAY", status: "pending", joinedFrom: "owner:quill games", joinedId: "r1" },
    ],
    groups: [{ id: "g1", groupId: "rest", recordIds: [GROUP_FILING] }],
  },
  contrary: [], flags: [], coverage: [],
  decision: { outcome: "finding", band: "High", changesAdvice: { value: true, why: "an identical live registration" }, reasons: "weighed", for: forIds, against: [] },
});
const other = { concernKey: "owner:zephyr", owner: { name: "Zephyr Marks AG", aliases: [], identified: "register" },
  evidence: { pages: [], records: [], groups: [{ id: "g1", groupId: "rest", recordIds: [OTHERS] }] }, contrary: [], flags: [], coverage: [],
  decision: { outcome: "finding", band: "Low", changesAdvice: { value: false, why: "far goods" }, reasons: "far", for: ["g1"], against: [] } };
const record = (h = host(), { grounds = true } = {}) => ({ concerns: [h,
  joined("owner:quill holdings sa", grounds ? [{ item: "r1", ground: "same-owner-on-register" }] : null),
  joined("owner:quill games", grounds ? [{ item: "r1", ground: "same-business" }] : null),
  joined("page:wiki.example/quill", grounds ? [{ item: "p1", ground: "same-listing" }] : null),
  other] });
const finding = (regs = [OWN], extra = {}) => ({ ordinal: 1, mark: "QUILLMERE", concern_key: "owner:quill holdings", band: "High",
  owner: { name: "Quill Holdings Ltd", registrations: regs.map((uri) => ({ uri })) }, source: { source_type: "register", resolved_link: "" },
  meters: {}, ...extra });

test("the protected record of the same owner is named among the registrations; the neutral list does not stand in for it", () => {
  const r = record(), h = r.concerns[0];
  assert.deepEqual(joinedSourcesUnnamed(h, finding([OWN, PROTECTED], { weighed_sources: [PENDING] }), r), [], "named where each belongs");
  assert.deepEqual(joinedSourcesUnnamed(h, finding([OWN], { weighed_sources: [PROTECTED, PENDING] }), r), ["r2"],
    "the same owner's registration listed only as weighed was taken as named");
  assert.deepEqual(registrationsHeldElsewhere(r, h, finding([OWN, PROTECTED, GROUP_FILING])), [], "the owner's own, its group's and the same owner's joined record are held as its owner's");
});

test("the pending filing joined as the same business is named as weighed; listed as the owner's, it is reported with its ground", () => {
  const r = record(), h = r.concerns[0];
  // Listed among the registrations: not joined as the same owner, and not named where it belongs.
  assert.deepEqual(registrationsHeldElsewhere(r, h, finding([OWN, PROTECTED, PENDING])), [{ uri: PENDING, held: "joined as same-business" }]);
  assert.deepEqual(joinedSourcesUnnamed(h, finding([OWN, PROTECTED, PENDING]), r), ["r3"]);
  const out = writerContradictions(r, [finding([OWN, PROTECTED, PENDING])]);
  assert.ok(out.some((x) => x.kind === "registration-held-elsewhere" && x.detail.includes(`${PENDING} (joined as same-business)`)), JSON.stringify(out));
  // In the neutral list: named, and nothing reported.
  const clean = writerContradictions(r, [finding([OWN, PROTECTED], { weighed_sources: [PENDING] })]);
  assert.deepEqual(clean.filter((x) => HELD_KINDS.test(x.kind)), []);
});

test("a filing another concern holds is reported as held there; one no concern holds, as held by none", () => {
  const r = record(), h = r.concerns[0];
  assert.deepEqual(registrationsHeldElsewhere(r, h, finding([OWN, OTHERS, "/mark/eu/n0"])),
    [{ uri: OTHERS, held: "held by another concern" }, { uri: "/mark/eu/n0", held: "held by no concern" }]);
});

test("the same owner's filing held by another concern is reported where it is held, never as another owner's", () => {
  // On the register this filing has the host's applicant name, address and country; the record placed it in a group formed
  // by mark, as a group concern holds hundreds of filings of many owners. The check cannot see the owner and says so.
  const r = record(), h = r.concerns[0];
  const SAME_OWNERS = "/mark/eu/q8";
  r.concerns.push({ concernKey: "group:b", owner: { name: "group b", aliases: [], identified: "register" },
    evidence: { pages: [], records: [], groups: [{ id: "g1", groupId: "group:b", group: "b", recordIds: [SAME_OWNERS, "/mark/eu/x1", "/mark/eu/x2"] }] },
    contrary: [], flags: [], coverage: [],
    decision: { outcome: "finding", band: "Low", changesAdvice: { value: false, why: "far goods" }, reasons: "read as a group", for: ["g1"], against: [] } });
  assert.deepEqual(registrationsHeldElsewhere(r, h, finding([OWN, SAME_OWNERS])), [{ uri: SAME_OWNERS, held: "held by another concern" }]);
  const said = writerContradictions(r, [finding([OWN, SAME_OWNERS])]).filter((x) => x.kind === "registration-held-elsewhere");
  assert.equal(said.length, 1);
  assert.doesNotMatch(said[0].detail, /not this owner|another owner|someone else|not the owner/i, "the report claimed an owner it cannot see");
  assert.equal(said[0].detail, "the finding lists 1 registration(s) that this concern holds neither as its own, nor in its groups, nor joined as the "
    + `same owner on the register: ${SAME_OWNERS} (held by another concern). This says where each record is held, not who owns it.`, "design's approved wording moved");
});

test("the concern's own record that its decision does not cite is still its owner's, and is not reported", () => {
  const r = record(host(["r2"])), h = r.concerns[0];
  assert.ok(!h.decision.for.includes("r1"), "guard: the own record is outside the decision");
  assert.deepEqual(registrationsHeldElsewhere(r, h, finding([OWN, PROTECTED, GROUP_FILING])), []);
  assert.deepEqual(writerContradictions(r, [finding([OWN, PROTECTED, GROUP_FILING])]).filter((x) => x.kind === "registration-held-elsewhere"), []);
});

test("an unrelated page the decision weighs neither way is owed nothing, and cannot be listed as weighed", () => {
  const r = record(), h = r.concerns[0];
  assert.ok(!h.decision.for.includes("p1") && !(h.decision.against ?? []).includes("p1"), "guard: the page is not weighed");
  assert.equal(joinedSourcesUnnamed(h, finding([OWN, PROTECTED], { weighed_sources: [PENDING] }), r).includes("p1"), false);
  assert.equal(weighedSourceTest(r)("owner:quill holdings", FAN_PAGE), false, "a page weighed neither way passed as weighed");
});

test("a record written before joins named their ground is not judged on it", () => {
  const r = record(host(), { grounds: false }), h = r.concerns[0];
  // Either place names a joined record, and a joined record among the registrations is not reported.
  assert.deepEqual(joinedSourcesUnnamed(h, finding([OWN, PENDING], { weighed_sources: [PROTECTED] }), r), []);
  assert.deepEqual(registrationsHeldElsewhere(r, h, finding([OWN, PROTECTED, PENDING])), []);
  // A record another concern holds is still reported as held there.
  assert.deepEqual(uris(registrationsHeldElsewhere(r, h, finding([OWN, OTHERS]))), [OTHERS]);
});

test("a decision that weighs only its own record owes nothing for the joined ones, and gives them no credit", () => {
  const r = record(host(["r1"])), h = r.concerns[0];
  assert.deepEqual(joinedSourcesUnnamed(h, finding([OWN]), r), [], "a source the decision did not weigh was owed a name");
  const test_ = weighedSourceTest(r);
  assert.equal(test_("owner:quill holdings", PROTECTED), false, "a joined record the decision did not weigh passed as weighed");
  assert.equal(test_("owner:quill holdings", OWN), true);
});

// ── Through the join as the record applies it ───────────────────────────────────────────────────────────────────────
// The joining decision shows each joined concern's ground and weighs its record; the record stamps each copy with the
// ground it came in on (`joinedAs`). A same-owner record is accepted among the registrations; a record of another
// business, joined as the same business, is refused there and accepted in weighed_sources.
const { buildConcernRecord, applyDecisions } = await import("../concern-record.mjs");
test("through the record's own join: the same owner's record among the registrations, another business's in the neutral list", () => {
  const HALF = ["# Common-law findings — GLIMMERFEN", "## Findings — Mark: GLIMMERFEN", "<!-- clearotron:section=findings -->", "### Consumer-confusion risks",
    "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |", "|---|---|---|---|---|---|---|",
    "| \"Glimmerfen Quest\" | store.example | https://store.example/app/12/Glimmerfen_Quest | Ashvale Interactive | Ashvale Interactive | Direct conflict — identical title | Active |"].join("\n");
  const r = buildConcernRecord({ halves: { a: HALF, b: "" }, scale: ["Low", "Manageable", "Medium", "High"], ownerSearches: [], flags: [],
    records: [{ uri: "/mark/eu/tm_glimmerfen-1", owner: "Ashvale Interactive Ltd" }, { uri: "/mark/eu/tm_glimmerfen-2", owner: "Ashvale Interactive Holdings SA" },
      { uri: "/mark/eu/tm_glimmerfen-3", owner: "Brightmoor Games Ltd" }] });
  const keyOf = (uri) => r.concerns.find((c) => c.evidence.records.some((x) => x.uri === uri))?.concernKey;
  const head = keyOf("/mark/eu/tm_glimmerfen-1"), same = keyOf("/mark/eu/tm_glimmerfen-2"), other = keyOf("/mark/eu/tm_glimmerfen-3");
  assert.ok(head && same && other && new Set([head, same, other]).size === 3, "guard: three owner concerns");
  const rec1 = (k) => r.concerns.find((c) => c.concernKey === k).evidence.records[0].id;
  const out = applyDecisions(r, [{ concernKey: head, outcome: "finding", band: "High", changesAdvice: { value: true, why: "an identical registration" },
    reasons: "the decision in words, with both sides", for: [rec1(head)],
    join: { keys: [same, other], reason: "one owner on the register, and the business the store page credits",
      shows: [{ key: same, item: rec1(same), ground: "same-owner-on-register" }, { key: other, item: rec1(other), ground: "same-business" }],
      weighs: [{ key: same, item: rec1(same), side: "for" }, { key: other, item: rec1(other), side: "for" }] } }]);
  const h = out.record.concerns.find((c) => c.concernKey === head);
  assert.equal(h?.decision?.outcome, "finding", `the invented join was refused: ${JSON.stringify(out.refusals).slice(0, 300)}`);
  assert.deepEqual(h.evidence.records.filter((x) => x.joinedFrom).map((x) => x.joinedAs), [["same-owner-on-register"], ["same-business"]]);
  const f = (regs, extra = {}) => ({ ordinal: 1, mark: "GLIMMERFEN", concern_key: head, band: "High", owner: { name: "Ashvale Interactive Ltd", registrations: regs.map((uri) => ({ uri })) },
    source: { source_type: "register", resolved_link: "" }, meters: {}, ...extra });
  const kinds = (finding) => writerContradictions(out.record, [finding]).filter((x) => HELD_KINDS.test(x.kind)).map((x) => x.kind).sort();
  assert.deepEqual(kinds(f(["/mark/eu/tm_glimmerfen-1", "/mark/eu/tm_glimmerfen-2"], { weighed_sources: ["/mark/eu/tm_glimmerfen-3"] })), [], "each named where it belongs");
  assert.deepEqual(kinds(f(["/mark/eu/tm_glimmerfen-1", "/mark/eu/tm_glimmerfen-2", "/mark/eu/tm_glimmerfen-3"])), ["joined-source-unnamed", "registration-held-elsewhere"],
    "a record joined as the same business, listed as the owner's, was accepted");
  assert.deepEqual(kinds(f(["/mark/eu/tm_glimmerfen-1"], { weighed_sources: ["/mark/eu/tm_glimmerfen-2", "/mark/eu/tm_glimmerfen-3"] })), ["joined-source-unnamed"],
    "the same owner's record listed only as weighed was taken as named");
});
