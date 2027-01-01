// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A FINDING DELIVERS ITS CONCERN BY ITS KEY, OR, WITH NO KEY, BY ITS EVIDENCE; AND A CORRECTION MAY ADD THE ONE IT LACKS.
//
// Every concern decided a finding is owed a finding. A finding names its concern by `concern_key`; one written before
// findings carried the key, or by a writer that left it out, names it by the register record or page it cites. A short
// entry delivers its concern as a full one does, a register group is delivered by a finding on any of its filings, and a
// joined concern or one with no decision is owed no finding. A correction handed a decided concern's position may add its
// finding once, by that key. Invented names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { concernOfFinding, undeliveredFindingKeys, writerContradictions } from "../concern-record.mjs";
import { concernPositionId, correctionPositions, mergeSynthesisPatch, rejectedRow } from "../synthesis-record.mjs";

const concern = (concernKey, { records = [], groups = [], pages = [], decision = null } = {}) => ({
  concernKey, owner: { name: concernKey.replace(/^[a-z]+:/, ""), aliases: [], identified: "register" },
  evidence: {
    records: records.map((uri, i) => ({ id: `r${i + 1}`, uri })),
    groups: groups.map((ids, i) => ({ id: `g${i + 1}`, groupId: `grp-${i + 1}`, recordIds: ids, goodsToRead: [], counts: {} })),
    pages: pages.map((url, i) => ({ id: `p${i + 1}`, url, title: "", labels: [], use: "" })),
  },
  contrary: [], flags: [], coverage: [], decision,
});
const finding = (outcome, band = "Medium", ids = []) => ({ outcome, ...(band && outcome === "finding" ? { band } : {}), for: ids, changesAdvice: { value: outcome === "finding", why: "invented" }, reasons: "invented" });
const record = () => ({ scale: ["Low", "Medium", "High"], concerns: [
  concern("owner:velkoran tools", { records: ["/mark/eu/100001"], decision: finding("finding", "High", ["r1"]) }),
  concern("group:c", { groups: [["/mark/eu/200001", "/mark/eu/200002", "/mark/eu/200003"]], decision: finding("finding", "Medium", ["g1"]) }),
  concern("page:mirrowen-shop", { pages: ["https://shop.mirrowen.example/listing/7"], decision: finding("finding", "Medium", ["p1"]) }),
  concern("owner:saffrel studio", { records: ["/mark/eu/300001"], decision: { outcome: "joined", into: "owner:velkoran tools", reason: "invented" } }),
  concern("owner:quenby labs", { records: ["/mark/eu/400001"], decision: null }),   // returned by a review: owes a decision
  concern("owner:tarrow works", { records: ["/mark/eu/500001"], decision: finding("set-aside", null, []) }),
] });
const reg = (uri) => ({ owner: { name: "x", registrations: [{ uri }] } });

test("a keyed finding, a short entry and a group's one finding deliver their concerns", () => {
  const r = record();
  const findings = [
    { concern_key: "owner:velkoran tools", band: "High", ...reg("/mark/eu/100001") },
    { concern_key: "group:c", band: "Medium", write_up: "grouped", ...reg("/mark/eu/200002") },
    { concern_key: "page:mirrowen-shop", band: "Medium", source: { resolved_link: "https://shop.mirrowen.example/listing/7" } },
  ];
  assert.deepEqual(undeliveredFindingKeys(r, findings), []);
  assert.equal(writerContradictions(r, findings).some((c) => c.kind === "finding-missing"), false);
});

test("a decided finding no finding delivers is owed, and a joined concern or one with no decision is not", () => {
  const r = record();
  const findings = [{ concern_key: "owner:velkoran tools", band: "High", ...reg("/mark/eu/100001") }];
  // The group and the web-only concern are owed; the joined concern rides the concern it joined, the returned one owes a
  // decision (the delivery check's open-return gate), and a set-aside owes nothing.
  assert.deepEqual(undeliveredFindingKeys(r, findings), ["group:c", "page:mirrowen-shop"]);
  assert.deepEqual(writerContradictions(r, findings).filter((c) => c.kind === "finding-missing").map((c) => c.concernKey), ["group:c", "page:mirrowen-shop"]);
});

test("a finding with no key delivers the concern its evidence names, as an older record's findings do", () => {
  const r = record();
  const findings = [
    reg("/mark/eu/100001"),                                                   // a register record of the owner's concern
    reg("/mark/eu/200003"),                                                   // one filing of the group
    { owner: { name: "y", registrations: [] }, source: { source_type: "common-law-web", resolved_link: "https://shop.mirrowen.example/listing/7" } },
  ];
  assert.deepEqual(undeliveredFindingKeys(r, findings), []);
  const kinds = writerContradictions(r, findings).map((c) => `${c.kind} ${c.concernKey}`);
  assert.deepEqual(kinds, ["key-missing owner:velkoran tools", "key-missing group:c", "key-missing page:mirrowen-shop"]);
});

test("a key-less finding whose evidence names two concerns is counted for neither, and a key the record lacks names none", () => {
  const r = record();
  const both = { owner: { name: "z", registrations: [{ uri: "/mark/eu/100001" }, { uri: "/mark/eu/200001" }] } };
  assert.equal(concernOfFinding(r, both), null);
  assert.deepEqual(undeliveredFindingKeys(r, [both]), ["owner:velkoran tools", "group:c", "page:mirrowen-shop"]);
  // A finding keyed to a concern the record does not hold is never re-read by its evidence.
  const wrongKey = { concern_key: "owner:no such holder", ...reg("/mark/eu/100001") };
  assert.deepEqual(writerContradictions(r, [wrongKey]).find((c) => c.kind === "not-in-record")?.concernKey, "owner:no such holder");
  assert.ok(undeliveredFindingKeys(r, [wrongKey]).includes("owner:velkoran tools"));
});

// ONE OWNER, TWO CONCERNS. An owner can hold two rights the decision keeps apart (one split off for its own goods, one on
// its web shop alone). A key-less finding delivers only the concern whose evidence it cites; the owner's name proves
// nothing, so one finding never stands in for both. Only a join in the record puts them under one finding.
const sameOwner = (joined = false) => {
  const a = concern("owner:velkoran tools", { records: ["/mark/eu/100001"], decision: finding("finding", "High", ["r1"]) });
  const b = concern("owner:velkoran tools web shop", { pages: ["https://shop.velkoran.example/"],
    decision: joined ? { outcome: "joined", into: "owner:velkoran tools", reason: "invented: one business" } : finding("finding", "Medium", ["p1"]) });
  b.owner.name = a.owner.name = "Velkoran Tools";
  if (joined) a.evidence.pages.push({ id: "p1", url: "https://shop.velkoran.example/", title: "", labels: [], use: "", joinedFrom: b.concernKey });
  return { scale: ["Low", "Medium", "High"], concerns: [a, b] };
};

test("a key-less finding for one of an owner's two concerns delivers that one only, and the other stays owed", () => {
  const r = sameOwner();
  const forTheRecord = { owner: { name: "Velkoran Tools", registrations: [{ uri: "/mark/eu/100001" }] } };
  assert.deepEqual(undeliveredFindingKeys(r, [forTheRecord]), ["owner:velkoran tools web shop"]);
  const forThePage = { owner: { name: "Velkoran Tools", registrations: [] }, source: { resolved_link: "https://shop.velkoran.example/" } };
  assert.deepEqual(undeliveredFindingKeys(r, [forThePage]), ["owner:velkoran tools"]);
  // The owner's name with no evidence of either delivers neither, and so does a record the run holds in no concern.
  const byName = { owner: { name: "Velkoran Tools", registrations: [{ uri: "/mark/eu/100099" }] } };
  assert.equal(concernOfFinding(r, byName), null);
  assert.deepEqual(undeliveredFindingKeys(r, [byName]), ["owner:velkoran tools", "owner:velkoran tools web shop"]);
  assert.deepEqual(undeliveredFindingKeys(r, [forTheRecord, forThePage]), []);
  // A page the finding's prose mentions in passing is no source: the finding stays its own concern's.
  const mentions = { ...forTheRecord, legal_position: "The owner also sells through https://shop.velkoran.example/ (invented)." };
  assert.equal(concernOfFinding(r, mentions)?.concernKey, "owner:velkoran tools");
  assert.deepEqual(undeliveredFindingKeys(r, [mentions]), ["owner:velkoran tools web shop"]);
});

test("where the record joins the owner's web shop into its register concern, one finding delivers both", () => {
  const r = sameOwner(true);
  assert.deepEqual(undeliveredFindingKeys(r, [{ owner: { name: "Velkoran Tools", registrations: [{ uri: "/mark/eu/100001" }] } }]), []);
  // The joined concern is owed nothing, and a finding citing only the joined page is the host's.
  assert.equal(concernOfFinding(r, { owner: { name: "x", registrations: [] }, source: { resolved_link: "https://shop.velkoran.example/" } })?.concernKey, "owner:velkoran tools");
});

// The save. A correction handed a decided concern's position may add its finding, once, by its key.
const stored = () => ({
  narrative: { verdict: "invented" },
  findings: { schema_version: 7, findings: [{ ordinal: 1, mark: "VELKORAN", concern_key: "owner:velkoran tools", band: "High", ...reg("/mark/eu/100001") }] },
});
const added = (ordinal, key) => ({ ordinal, mark: "MIRROWEN", concern_key: key, band: "Medium", owner: { name: "Mirrowen", registrations: [] } });

test("a correction handed a concern's position adds its finding once, and nothing else is added", () => {
  const positions = correctionPositions([], [], [concernPositionId("page:mirrowen-shop")]);
  assert.deepEqual(positions, [{ concern: "page:mirrowen-shop" }]);
  const ok = mergeSynthesisPatch(stored(), { findings_patch: [added(2, "page:mirrowen-shop")] }, { positions });
  assert.equal(ok.ok, true, ok.reason);
  assert.deepEqual(ok.merged.findings.findings.map((f) => f.concern_key), ["owner:velkoran tools", "page:mirrowen-shop"]);
  // A second row for the same concern, a row for a concern the correction was not handed, and any row on a call handed
  // no position are refused, as an unknown ordinal is.
  assert.equal(mergeSynthesisPatch(stored(), { findings_patch: [added(2, "page:mirrowen-shop"), added(3, "page:mirrowen-shop")] }, { positions }).ok, false);
  assert.equal(mergeSynthesisPatch(stored(), { findings_patch: [added(2, "group:c")] }, { positions }).ok, false);
  assert.equal(mergeSynthesisPatch(stored(), { findings_patch: [added(2, "page:mirrowen-shop")] }, { positions: [] }).ok, false);
  assert.match(rejectedRow(stored(), { findings: {}, findings_patch: [added(2, "group:c")] }, { positions }) ?? "", /synthesis_patch_ordinal_unknown:2/);
  // A concern already delivered is not added a second time.
  assert.equal(mergeSynthesisPatch(stored(), { findings_patch: [added(2, "owner:velkoran tools")] },
    { positions: correctionPositions([], [], [concernPositionId("owner:velkoran tools")]) }).ok, false);
});
