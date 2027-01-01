// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// One decision per distinct concern, before the writer drafts. The web notes' pages reach the decision with what
// the notes said of them, folded under their owner; an owner never searched by name is never read as a negative
// search; a set-aside of a flagged concern needs a reason of its own; the writer chooses only the write-up; and
// the review sees every set-aside, downgrade and contest with both sides' reasons. Every mark and owner is
// invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildConcernRecord, applyDecisions, applyWriterEntries, reviewQueue, writerContradictions,
  renderConcernRecord, readerPages, pageKey,
} from "../concern-record.mjs";

const SCALE = ["Low", "Manageable", "Medium", "High"];

const HALF_A = [
  "# Common-law findings — VESPERLOCK",
  "## Findings — Mark: VESPERLOCK",
  "<!-- clearotron:section=findings -->",
  "### Consumer-confusion risks (gaming-industry overlap)",
  "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |",
  "|---|---|---|---|---|---|---|",
  "| \"Vesperlock Tactics\" | store.example | https://store.example/app/41/Vesperlock_Tactics/ | Quillmarsh Studio | not extracted | Direct conflict — similar game title | Active, 2024 release |",
  "| \"Vesper Lock\" | store.example | https://store.example/app/77/Vesper_Lock | Brannoway Games | Brannoway Games | Direct conflict — similar game title | Close competitor in the same genre |",
  "### Commercial awareness (identical/similar in unrelated fields)",
  "| Finding | Source / Platform | URL | Notes |",
  "|---|---|---|---|",
  "| Vesperlock door hardware | hardware.example | https://hardware.example/products/vesperlock | Lock maker, unrelated goods |",
  "### PR / reputational risk",
  "| Finding | Source / Platform | URL | Notes |",
  "|---|---|---|---|",
  "| slang reading | dictionary.example | https://dictionary.example/vesper | meaning only |",
  "### Negative results",
  "<!-- clearotron:section=negative-results -->",
  "| Cell | Result |",
  "|---|---|",
  "| VESPERLOCK × store.example | Similar listing(s) found |",
].join("\n");

const HALF_B = [
  "## Findings — Mark: VESPERLOCK",
  "<!-- clearotron:section=findings -->",
  "### Competitor intelligence",
  "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |",
  "|---|---|---|---|---|---|---|",
  // The same listing as half a's, at another address: a locale segment and a tracking parameter.
  "| \"Vesperlock Tactics\" store page | store.example | https://store.example/en/app/41/Vesperlock_Tactics?utm_source=feed | Quillmarsh Studio | not extracted | Same developer | Second listing of the same title |",
  // A second, distinct page of the same owner.
  "| Quillmarsh Studio press kit | quillmarsh.example | https://quillmarsh.example/press | Quillmarsh Studio | Quillmarsh Studio | Developer site | Uses VESPERLOCK as its studio's flagship title |",
  "### Consumer-confusion risks",
  "| Finding | Source / Platform | URL | developer_of_record | publisher_of_record | Type | Notes |",
  "|---|---|---|---|---|---|---|",
  // An owner the notes could not name: its own concern, keyed on the page.
  "| \"Vesperlocke\" mod | mods.example | https://mods.example/files/vesperlocke | not extracted | not extracted | Fan mod | Uses the word for a game type, \"a vesperlock\" |",
].join("\n");

const FLAGS = [
  { id: "s12", text: "The field is crowded with titles using the leading word; read once in the assessment of the name." },
  { id: "s8", text: "Brannoway Games was never searched by owner name.", owners: ["Brannoway Games"] },
];

const base = () => buildConcernRecord({
  halves: { a: HALF_A, b: HALF_B }, scale: SCALE,
  records: [{ uri: "/mark/us/tm_vesperlock-1", owner: "Quillmarsh Studio LLC" }],
  ownerSearches: [{ owner: "Quillmarsh Studio LLC", ran: true, hits: 1, ref: "xcheck-owner:q1" },
                  { owner: "Orrelind Works", ran: true, hits: 0, ref: "xcheck-owner:o1" }],
  ownerUse: [{ owner: "Brannoway Games", status: "no owner check or use check" }],
  flags: FLAGS,
});

test("one owner with several pages is one concern, each page keeping what each half filed it under", () => {
  const r = base();
  const q = r.concerns.find((c) => c.concernKey === "owner:quillmarsh studio");
  assert.ok(q, "the owner's pages fold under one concern");
  assert.equal(q.evidence.pages.length, 2, "the same listing at two addresses is one page; the press kit is the second");
  const store = q.evidence.pages.find((p) => p.key === pageKey("https://store.example/app/41/Vesperlock_Tactics"));
  assert.deepEqual(store.labels.map((l) => [l.label, l.half]), [
    ["Consumer-confusion risks (gaming-industry overlap)", "a"], ["Competitor intelligence", "b"],
  ], "both halves' labels survive, as written, with their half");
  assert.match(store.use, /2024 release/);
  // The register line under "Quillmarsh Studio LLC" is a different spelling: it is NOT folded by code.
  const llc = r.concerns.find((c) => c.concernKey === "owner:quillmarsh studio llc");
  assert.ok(llc && llc.evidence.records.length === 1, "code never merges two spellings it cannot tell are one owner");
  // A listing that shares only a host stays its own page, and the meaning row is not a page.
  const all = r.concerns.flatMap((c) => c.evidence.pages.map((p) => p.url));
  assert.ok(all.some((u) => u === "https://store.example/app/77/Vesper_Lock"), "the listing is its own page");
  assert.ok(!all.some((u) => URL.canParse(u) && new URL(u).hostname === "dictionary.example"), "the meaning section is not a finding page");
  // The page the notes could not attribute is its own concern, unverified.
  const mod = r.concerns.find((c) => c.concernKey.startsWith("page:") && /mods\.example/.test(c.concernKey));
  assert.equal(mod.owner.identified, "unverified");
  // Only the deciding step joins, with a reason, and the joined record keeps every page by name.
  const joined = applyDecisions(r, [
    { concernKey: "owner:quillmarsh studio llc", outcome: "finding", band: "High", changesAdvice: { value: true, why: "identical title in the client's genre" }, reasons: "the decision in words, both sides",
      for: ["r1"], join: { keys: ["owner:quillmarsh studio"], reason: "the register's owner is the developer the pages name",
        shows: [{ key: "owner:quillmarsh studio", item: r.concerns.find((c) => c.concernKey === "owner:quillmarsh studio").evidence.pages[0].id, ground: "same-business" }],
        weighs: [{ key: "owner:quillmarsh studio", items: r.concerns.find((c) => c.concernKey === "owner:quillmarsh studio").evidence.pages.map((p) => p.id), side: "for" }] } },
  ]);
  const into = joined.record.concerns.find((c) => c.concernKey === "owner:quillmarsh studio llc");
  assert.equal(into.evidence.pages.length, 2);
  assert.ok(into.evidence.pages.every((p) => p.joinedFrom === "owner:quillmarsh studio"));
  assert.equal(joined.record.concerns.find((c) => c.concernKey === "owner:quillmarsh studio").decision.outcome, "joined");
});

test("a close competitor in a crowded field: a crowd stated for the run cannot by itself set the concern aside", () => {
  const r = base();
  const b = r.concerns.find((c) => c.concernKey === "owner:brannoway games");
  const crowd = b.flags.find((f) => f.scope === "run");
  assert.ok(crowd, "the run-wide crowd flag is carried on the concern, marked run-wide");
  const others = r.concerns.filter((c) => c !== b).map((c) => ({ concernKey: c.concernKey, outcome: "set-aside",
    changesAdvice: { value: false, why: "unrelated goods" }, reasons: "the decision in words, both sides", against: [c.evidence.pages[0]?.id ?? c.evidence.records[0]?.id] }));
  const onCrowdAlone = applyDecisions(r, [...others,
    { concernKey: b.concernKey, outcome: "set-aside", changesAdvice: { value: false, why: "crowded genre" }, reasons: "the decision in words, both sides", against: [crowd.id] }]);
  const refusal = onCrowdAlone.refusals.find((x) => x.concernKey === b.concernKey);
  assert.ok(refusal && /this concern's own/.test(refusal.problems.join(" ")), "refused: the crowd is run-wide");
  // As a finding it stands, and the review is not asked about it.
  const kept = applyDecisions(r, [...others,
    { concernKey: b.concernKey, outcome: "finding", band: "Medium", changesAdvice: { value: true, why: "a competitor's near-identical title in the client's genre" }, reasons: "the decision in words, both sides", for: ["p1"] }]);
  assert.equal(kept.refusals.filter((x) => x.concernKey).length, 0, JSON.stringify(kept.refusals));
  assert.ok(!reviewQueue(kept.record).some((q) => q.concernKey === b.concernKey));
});

test("a genuinely descriptive use may be set aside on its own reading, and the review still sees it with both sides", () => {
  const r = base();
  const mod = r.concerns.find((c) => c.concernKey.startsWith("page:") && /mods\.example/.test(c.concernKey));
  const rest = r.concerns.filter((c) => c !== mod).map((c) => ({ concernKey: c.concernKey, outcome: "finding", band: "Manageable",
    changesAdvice: { value: false, why: "noted for completeness" }, reasons: "the decision in words, both sides", for: [c.evidence.pages[0]?.id ?? c.evidence.records[0]?.id] }));
  const { record, refusals: all } = applyDecisions(r, [...rest,
    { concernKey: mod.concernKey, outcome: "set-aside", changesAdvice: { value: false, why: "the page uses the word as the name of a game type" }, reasons: "the decision in words, both sides",
      for: ["p1"], against: ["p1"] }]);
  const refusals = all.filter((x) => x.concernKey);
  assert.equal(refusals.length, 0, JSON.stringify(refusals));
  const q = reviewQueue(record).find((x) => x.concernKey === mod.concernKey);
  assert.ok(q, "a set-aside of a flagged page goes to the review even though no finding survived");
  assert.deepEqual(q.why, ["set aside while the web notes flagged it"]);
  assert.equal(q.against[0].kind, "page");
  assert.match(q.against[0].url, /mods\.example/, "the review reads the page, not an id");
  assert.match(q.decision.changesAdvice.why, /game type/);
});

test("an owner never searched by name is not a negative search, and no decision may rest on its absence", () => {
  const r = buildConcernRecord({
    halves: { a: HALF_A }, scale: SCALE, flags: FLAGS,
    ownerSearches: [{ owner: "Orrelind Works", ran: true, hits: 0, ref: "xcheck-owner:o1" }],
    records: [{ uri: "/mark/eu/tm_orrelind-1", owner: "Orrelind Works" }],
    ownerUse: [{ owner: "Brannoway Games", status: "no owner check or use check" }],
  });
  const b = r.concerns.find((c) => c.concernKey === "owner:brannoway games");
  assert.deepEqual(b.coverage.map((k) => k.status), ["not-searched", "not-searched"]);
  assert.ok(!b.contrary.some((x) => /returned no record/.test(x.text)), "no 'nothing found' for a search never made");
  const o = r.concerns.find((c) => c.concernKey === "owner:orrelind works");
  assert.equal(o.coverage[0].status, "searched-negative");
  assert.ok(o.contrary.some((x) => x.scope === "concern" && x.source === "k1"), "a search that ran and found nothing is a fact on the other side");
  const decide = (key, extra) => ({ concernKey: key, outcome: "set-aside", changesAdvice: { value: false, why: "no rights found" }, reasons: "the decision in words, both sides", ...extra });
  const refusals = applyDecisions(r, [
    decide(b.concernKey, { against: ["p1"], reliesOnAbsence: ["k1"] }),
    decide(o.concernKey, { against: [o.contrary.find((x) => x.source === "k1").id], reliesOnAbsence: ["k1"] }),
    ...r.concerns.filter((c) => c !== b && c !== o).map((c) => decide(c.concernKey, { against: [c.evidence.pages[0].id] })),
  ]).refusals.filter((x) => x.concernKey);
  // Only the unsearched owner's decision is refused, and the refusal leaves it undecided, which is refused too.
  assert.deepEqual([...new Set(refusals.map((x) => x.concernKey))], [b.concernKey], JSON.stringify(refusals));
  assert.match(refusals[0].problems[0], /not-searched, not a negative search/);
  assert.deepEqual(refusals[1].problems, ["no decision"]);
});

test("no silent loss: a concern left without a decision is refused", () => {
  const r = base();
  const { refusals } = applyDecisions(r, []);
  const perConcern = refusals.filter((x) => x.concernKey);
  assert.equal(perConcern.length, r.concerns.length);
  assert.ok(perConcern.every((x) => x.problems.includes("no decision")));
  // The run's own decisions are owed too, and their absence is refused by name.
  assert.ok(refusals.some((x) => x.concernKey === null && x.problems.includes("the run's own decisions are missing")));
});

test("the writer chooses the write-up only, and a contradictory write-up is caught", () => {
  const r = base();
  const decisions = r.concerns.map((c) => c.concernKey === "owner:brannoway games"
    ? { concernKey: c.concernKey, outcome: "finding", band: "Medium", changesAdvice: { value: true, why: "competitor title in the genre" }, reasons: "the decision in words, both sides", for: ["p1"] }
    : { concernKey: c.concernKey, outcome: "set-aside", changesAdvice: { value: false, why: "not a conflict" }, reasons: "the decision in words, both sides", against: [c.evidence.pages[0]?.id ?? c.evidence.records[0]?.id] });
  const { record } = applyDecisions(r, decisions);
  // The writer may not re-rate.
  const rerated = applyWriterEntries(record, [{ concernKey: "owner:brannoway games", writeUp: "full", band: "Low" }]);
  assert.match(rerated.refusals[0].problems[0], /may not set band/);
  const ok = applyWriterEntries(record, [{ concernKey: "owner:brannoway games", writeUp: "short", contest: { reason: "the listing was withdrawn in the page's own notes" } }]);
  assert.equal(ok.refusals.length, 0, JSON.stringify(ok.refusals));
  assert.ok(reviewQueue(ok.record).some((q) => q.concernKey === "owner:brannoway games" && q.why.includes("contested by the writer")));
  // A delivered report that contradicts its decisions is caught, each way.
  const caught = writerContradictions(ok.record, [
    { concern_key: "owner:brannoway games", risk: { band: "Low" }, source: { resolved_link: "https://elsewhere.example/" } },
    { concern_key: "owner:quillmarsh studio", risk: { band: "High" } },
  ]);
  assert.deepEqual(caught.map((x) => x.kind).sort(), ["band-changed", "set-aside-delivered", "sources-dropped"]);
  const faithful = writerContradictions(ok.record, [
    { concern_key: "owner:brannoway games", risk: { band: "Medium" }, source: { resolved_link: "https://store.example/app/77/Vesper_Lock/" } },
  ]);
  assert.deepEqual(faithful, []);
  assert.deepEqual(writerContradictions(ok.record, []).map((x) => x.kind), ["finding-missing"]);
});

test("the record the deciding step reads names every page with what the notes said, and counts its load", () => {
  const r = base();
  const view = renderConcernRecord(r);
  assert.match(view.text, /p1 page https:\/\/store\.example\/app\/77\/Vesper_Lock — "Vesper Lock" — filed under: Consumer-confusion risks/);
  assert.match(view.text, /notes: Close competitor in the same genre/);
  assert.match(view.text, /coverage, register-owner-search: not-searched/);
  assert.equal(view.unverified, 2, "the mod page and the hardware page name no owner");
  assert.equal(view.concerns, r.concerns.length);
  assert.ok(view.bytes > 0);
  // The parse reads the notes as written: an of-record value marked "not extracted" is no owner.
  const pages = readerPages(HALF_B, "b");
  assert.equal(pages.find((p) => /mods\.example/.test(p.url)).owner, null);
});
