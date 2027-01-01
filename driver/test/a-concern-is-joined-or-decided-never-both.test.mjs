// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A concern is joined into one other concern or decided on its own, never both. Inside one call no order wins: a
// concern the call both joins and decides, or that two concerns join, has every decision involved refused by name, so
// the step sends one answer. Against an earlier call the standing answer is kept and the contradicting one is refused by
// name. A join keeps the joined pages once; a returned concern decided again with the same join is no conflict; a joined
// concern the review returns takes its pages back out of the concern it joined. Every mark and owner is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildConcernRecord, applyDecisions, applyReview } from "../concern-record.mjs";
import { recordConcernDecisionsCall } from "../concern-record-run.mjs";

const SCALE = ["Low", "Manageable", "Medium", "High"];

const HALF_A = [
  "# Common-law findings — GLIMMERFEN",
  "## Findings — Mark: GLIMMERFEN",
  "<!-- clearotron:section=findings -->",
  "### Consumer-confusion risks",
  "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |",
  "|---|---|---|---|---|---|---|",
  "| \"Glimmerfen Quest\" | store.example | https://store.example/app/12/Glimmerfen_Quest | Ashvale Interactive | Ashvale Interactive | Direct conflict — identical title | Active, 2025 release |",
  "| \"Glimmerfen\" fan wiki | wiki.example | https://wiki.example/glimmerfen | not extracted | not extracted | Fan page | Describes the Ashvale title |",
  "| \"Glimmer Fen\" board game | boardgames.example | https://boardgames.example/glimmer-fen | Orrowby Games | Orrowby Games | Similar title | Tabletop, same audience |",
  "| \"Glimmerfen\" mod | mods.example | https://mods.example/files/glimmerfen | not extracted | not extracted | Fan mod | Unclear maker |",
].join("\n");

const base = () => buildConcernRecord({
  halves: { a: HALF_A, b: "" }, scale: SCALE,
  records: [{ uri: "/mark/eu/tm_glimmerfen-1", owner: "Ashvale Interactive Ltd" }],
  ownerSearches: [{ owner: "Ashvale Interactive Ltd", ran: true, hits: 1, ref: "xcheck-owner:a1" }],
  flags: [],
});

const keysOf = (r) => {
  const by = (f) => r.concerns.find(f)?.concernKey;
  const k = {
    head: by((c) => c.concernKey === "owner:ashvale interactive ltd"),
    owner: by((c) => c.concernKey === "owner:ashvale interactive"),
    wiki: by((c) => c.concernKey.startsWith("page:") && /wiki\.example/.test(c.concernKey)),
    mod: by((c) => c.concernKey.startsWith("page:") && /mods\.example/.test(c.concernKey)),
    other: by((c) => c.concernKey === "owner:orrowby games"),
  };
  for (const [name, key] of Object.entries(k)) assert.ok(key, `the fixture builds the ${name} concern`);
  return k;
};
// A concern's own first item, never a copy a join brought.
const ev = (r, key) => { const c = r.concerns.find((x) => x.concernKey === key); return c.evidence.pages.find((p) => !p.joinedFrom)?.id ?? c.evidence.records.find((x) => !x.joinedFrom)?.id; };
const finding = (r, key, band = "Medium", extra = {}) => ({ concernKey: key, outcome: "finding", band,
  changesAdvice: { value: true, why: "an identical title in the client's field" }, reasons: "the decision in words, with both sides", for: [ev(r, key)], ...extra,
  // A concern named in its own join is not taken in (applyDecisions skips it), so it owes no answer.
  ...(extra.join ? { join: { ...extra.join, weighs: (extra.join.weighs ?? []).filter((w) => w.key !== key) } } : {}) });
// Each concern a join takes in names the item of its own that shows it belongs, as every join now must (joinGroundProblems).
const R0 = base();
const groundOf = (id) => (String(id).startsWith("r") ? "same-owner-on-register" : "same-business");
const allItems = (r, key) => { const c = r.concerns.find((x) => x.concernKey === key); return [...c.evidence.pages, ...c.evidence.records].map((x) => x.id); };
// And every item of each is answered, as every join now must (joinAnswerProblems): here neither, with one reason a concern.
const joinOf = (keys) => ({ join: { keys, reason: "the pages name the register's owner as their maker",
  shows: keys.map((key) => ({ key, item: ev(R0, key), ground: groundOf(ev(R0, key)) })),
  weighs: keys.map((key) => ({ key, items: allItems(R0, key), side: "neither", reason: "it shows who the owner is and bears on neither side of the risk" })) } });
const refusedOf = (out) => out.refusals.filter((x) => x.concernKey && !(x.problems.length === 1 && x.problems[0] === "no decision"));
const concern = (r, key) => r.concerns.find((c) => c.concernKey === key);
const pageCount = (r) => r.concerns.filter((c) => !c.decision || c.decision.outcome !== "joined").flatMap((c) => c.evidence.pages.map((p) => p.url));

test("a valid join stands: the joined concerns are decided by it, and their pages are held by it once", () => {
  const r = base(), k = keysOf(r);
  const out = applyDecisions(r, [finding(r, k.head, "High", joinOf([k.head, k.owner, k.wiki])), finding(r, k.other), finding(r, k.mod, "Low")]);
  assert.deepEqual(refusedOf(out), [], "naming its own key in the join is not a join, and nothing conflicts");
  const head = concern(out.record, k.head);
  assert.equal(concern(out.record, k.owner).decision.outcome, "joined");
  assert.equal(concern(out.record, k.wiki).decision.into, k.head);
  assert.equal(head.evidence.pages.filter((p) => p.joinedFrom).length, 2, "the owner's page and the wiki page, once each");
  assert.equal(new Set(head.evidence.pages.map((p) => p.id)).size, head.evidence.pages.length, "no two pages share an id");
  // The related concern of another owner, decided in the same call, stays its own finding.
  assert.equal(concern(out.record, k.other).decision.outcome, "finding");
});

test("a concern joined and decided on its own in one call: both are refused by name, whichever comes first", () => {
  const r = base(), k = keysOf(r);
  const head = finding(r, k.head, "High", joinOf([k.head, k.wiki]));
  const own = finding(r, k.wiki, "High", { reasons: "joined with the register owner's concern" });
  for (const batch of [[head, own], [own, head]]) {
    const out = applyDecisions(r, batch);
    const refused = refusedOf(out);
    assert.deepEqual(refused.map((x) => x.concernKey).sort(), [k.head, k.wiki].sort(), JSON.stringify(refused));
    const onHead = refused.find((x) => x.concernKey === k.head).problems.join(" ");
    const onWiki = refused.find((x) => x.concernKey === k.wiki).problems.join(" ");
    assert.match(onHead, new RegExp(`join names ${k.wiki.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, which this call also decides on its own`));
    assert.match(onWiki, /is decided on its own and also joined into/);
    assert.ok(onHead.includes(k.wiki) && onWiki.includes(k.head), "each refusal names the other decision");
    // Neither order overwrote the other: both are left to decide, and no page was copied.
    assert.equal(concern(out.record, k.head).decision, null);
    assert.equal(concern(out.record, k.wiki).decision, null);
    assert.equal(concern(out.record, k.head).evidence.pages.length, concern(r, k.head).evidence.pages.length);
  }
  // Either answer, sent again, then stands.
  const joined = applyDecisions(r, [head]);
  assert.deepEqual(refusedOf(joined), []);
  assert.equal(concern(joined.record, k.wiki).decision.outcome, "joined");
  const apart = applyDecisions(r, [finding(r, k.head, "High"), finding(r, k.wiki, "Manageable")]);
  assert.deepEqual(refusedOf(apart), []);
  assert.equal(concern(apart.record, k.wiki).decision.band, "Manageable", "kept a distinct finding of its own");
});

test("one call: two concerns joining one, a concern both joining and joined, and two concerns joining each other are refused", () => {
  const r = base(), k = keysOf(r);
  const twoHeads = applyDecisions(r, [finding(r, k.head, "High", joinOf([k.wiki])), finding(r, k.owner, "High", joinOf([k.wiki]))]);
  assert.deepEqual(refusedOf(twoHeads).map((x) => x.concernKey).sort(), [k.head, k.owner].sort());
  assert.match(refusedOf(twoHeads)[0].problems.join(" "), /also joins in this call: a concern joins one other concern/);
  assert.equal(concern(twoHeads.record, k.wiki).decision, null);

  const chain = applyDecisions(r, [finding(r, k.head, "High", joinOf([k.owner])), finding(r, k.owner, "High", joinOf([k.wiki]))]);
  assert.deepEqual(refusedOf(chain).map((x) => x.concernKey).sort(), [k.head, k.owner].sort(), "the middle concern is joined and decided");

  const cycle = applyDecisions(r, [finding(r, k.head, "High", joinOf([k.owner])), finding(r, k.owner, "High", joinOf([k.head]))]);
  assert.deepEqual(refusedOf(cycle).map((x) => x.concernKey).sort(), [k.head, k.owner].sort());
  for (const key of [k.head, k.owner]) {
    assert.equal(concern(cycle.record, key).evidence.pages.filter((p) => p.joinedFrom).length, 0, "no page copied either way");
  }
});

test("against an earlier call the standing answer is kept and the new one is refused by name, in both orders", () => {
  const r = base(), k = keysOf(r);
  // Joined first, then decided on its own.
  const first = applyDecisions(r, [finding(r, k.head, "High", joinOf([k.wiki]))]).record;
  const later = applyDecisions(first, [finding(first, k.wiki, "High")]);
  const p = refusedOf(later).find((x) => x.concernKey === k.wiki)?.problems.join(" ") ?? "";
  assert.match(p, /is joined into .* by an earlier decision/);
  assert.ok(p.includes(k.head));
  assert.equal(concern(later.record, k.wiki).decision.outcome, "joined", "the join stands");
  assert.equal(pageCount(later.record).filter((u) => /wiki\.example/.test(u)).length, 1, "the wiki page counts once");

  // Decided on its own first, then joined.
  const own = applyDecisions(r, [finding(r, k.wiki, "Manageable")]).record;
  const joinLater = applyDecisions(own, [finding(own, k.head, "High", joinOf([k.wiki]))]);
  const q = refusedOf(joinLater).find((x) => x.concernKey === k.head)?.problems.join(" ") ?? "";
  assert.match(q, /which an earlier decision decided on its own \(finding, Manageable\)/);
  assert.equal(concern(joinLater.record, k.wiki).decision.band, "Manageable", "the distinct finding stands");
  assert.equal(concern(joinLater.record, k.head).evidence.pages.filter((x) => x.joinedFrom).length, 0);

  // Joined into one concern, then joined by another.
  const elsewhere = applyDecisions(first, [finding(first, k.owner, "High", joinOf([k.wiki]))]);
  assert.match(refusedOf(elsewhere).find((x) => x.concernKey === k.owner)?.problems.join(" ") ?? "", /which an earlier decision joined into/);
  assert.equal(concern(elsewhere.record, k.wiki).decision.into, k.head);
});

test("a returned concern decided again with the same join is no conflict, and holds the joined pages once", () => {
  const r = base(), k = keysOf(r);
  const decided = applyDecisions(r, [finding(r, k.head, "High", joinOf([k.owner, k.wiki])), finding(r, k.other), finding(r, k.mod, "Low")]).record;
  const before = concern(decided, k.head).evidence.pages.length;
  const back = applyReview(decided, [{ concernKey: k.head, verdict: "returned", question: "is the band right on the store page?" }]);
  assert.deepEqual(back.returned, [k.head]);
  const again = applyDecisions(back.record, [finding(back.record, k.head, "Medium", joinOf([k.owner, k.wiki]))]);
  assert.deepEqual(refusedOf(again), []);
  assert.equal(concern(again.record, k.head).decision.band, "Medium");
  assert.equal(concern(again.record, k.head).evidence.pages.length, before, "re-joining copies nothing twice");
});

test("a joined concern the review returns takes its pages back, and the concern it joined is decided again only if it cited them", () => {
  const r = base(), k = keysOf(r);
  const decided = applyDecisions(r, [finding(r, k.head, "High", joinOf([k.owner, k.wiki])), finding(r, k.other), finding(r, k.mod, "Low")]).record;
  const head = concern(decided, k.head);
  const wikiCopy = head.evidence.pages.find((p) => p.joinedFrom === k.wiki);

  // The head's decision cites only its own record: it stands without the wiki page.
  const back = applyReview(decided, [{ concernKey: k.wiki, verdict: "returned", question: "the wiki may be a different maker's" }]);
  assert.deepEqual(back.returned, [k.wiki]);
  assert.ok(!concern(back.record, k.head).evidence.pages.some((p) => p.joinedFrom === k.wiki), "the wiki page left the head");
  assert.ok(concern(back.record, k.head).evidence.pages.some((p) => p.joinedFrom === k.owner), "the other joined pages stay");
  assert.equal(concern(back.record, k.head).decision.band, "High");
  const own = applyDecisions(back.record, [finding(back.record, k.wiki, "Manageable")]);
  assert.deepEqual(refusedOf(own), [], "decided on its own after the return: a legitimate later review");
  assert.equal(pageCount(own.record).filter((u) => /wiki\.example/.test(u)).length, 1, "the wiki page counts once");

  // A head that cited the page that left goes back too, with the history of what it was.
  const citing = structuredClone(decided);
  concern(citing, k.head).decision.for = [...concern(citing, k.head).decision.for, wikiCopy.id];
  const both = applyReview(citing, [{ concernKey: k.wiki, verdict: "returned", question: "the wiki may be a different maker's" }]);
  assert.deepEqual(both.returned.sort(), [k.head, k.wiki].sort());
  assert.equal(concern(both.record, k.head).review.verdict, "returned");
  assert.ok(both.record.history.some((h) => h.concernKey === k.head && h.decision?.band === "High"));
  // A page joined later takes a fresh id, never one still held.
  // Decided again with the wiki alone in its join, it releases the owner's concern, which is then left to be decided.
  const rejoined = applyDecisions(both.record, [finding(both.record, k.head, "High", joinOf([k.wiki]))]);
  assert.deepEqual(refusedOf(rejoined), []);
  const ids = concern(rejoined.record, k.head).evidence.pages.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, JSON.stringify(ids));
});

test("the deciding step's answer counts each refused decision once and keeps the rest of the batch", () => {
  const dir = mkdtempSync(join(tmpdir(), "joined-or-decided-"));
  try {
    const r = base(), k = keysOf(r);
    const P = { runDir: dir, concernRecord: join(dir, "concern-record.json"), readingLog: join(dir, "reading-log.jsonl") };
    writeFileSync(P.concernRecord, JSON.stringify(r));
    // The step has read the goods of the one register record the concerns hold, as a decision reads what it holds.
    writeFileSync(P.readingLog, JSON.stringify({ tool: "band_record", args: { record_id: "/mark/eu/tm_glimmerfen-1", goods: true }, ok: true, goods_view: "listed" }) + "\n");
    // The head joins two concerns that the same call also decides: one refusal for the head, one for each of the two.
    const answer = recordConcernDecisionsCall(P, { decisions: [
      finding(r, k.head, "High", joinOf([k.head, k.owner, k.wiki])), finding(r, k.owner, "High"), finding(r, k.wiki, "High"), finding(r, k.other),
    ] });
    assert.equal(answer.accepted, 1, JSON.stringify(answer));
    // The run's own decisions are not sent in this batch, and the answer says so under no concern's key.
    assert.deepEqual(answer.refused.filter((x) => x.concernKey).map((x) => x.concernKey).sort(), [k.head, k.owner, k.wiki].sort());
    assert.equal(answer.refused.find((x) => x.concernKey === k.head).problems.length, 2, "one problem per conflicting member, on one refusal");
    assert.ok(answer.undecidedKeys.includes(k.head) && answer.undecidedKeys.includes(k.wiki));
    const kept = JSON.parse(readFileSync(P.concernRecord, "utf8"));
    assert.equal(concern(kept, k.other).decision.outcome, "finding", "the rest of the batch stands");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
