// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the packets watch notices are sent as, built from invented filings
//
// A WATCH NOTICE SAYS ONLY WHAT THE APPROVED DESIGN WORDS, WITH THE FILING'S OWN VALUES PUT IN.
//
// An undated status still reads as a change. A code with no wording stays a code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { statusChangedPacket, episodePacket } from "../watch/notice-packets.mjs";

const NOTICE = (kind) => ({ id: "0123456789abcdef01234567", kind, recipient: { email: "anna@example.invalid", account: "example-studio", organisation: null } });
const filing = (mark = "Vellunox", number = "00000031", office = "US") => ({ office, number,
  lastGood: { mark, owners: ["Example Games Ltd"], officeRecord: { href: `https://tsdr.uspto.gov/#caseNumber=${number}&caseType=SERIAL_NO&searchType=statusSearch` } } });
const change = (to = { key: "PUBLISHED", text: "Published for opposition", date: "2026-12-08" }) =>
  ({ seq: 2, kind: "change", from: { key: "APPROVED", text: "Approved for publication" }, to });

test("a status change reads as the design's notice", () => {
  const p = statusChangedPacket({ notice: NOTICE("watch-status-changed"), filing: filing(), entry: change(), company: "Example Studio", links: { openWatch: "https://portal.invalid/watch/1" } });
  assert.equal(p.title, "Vellunox · Published for opposition");
  assert.equal(p.line, "Example Studio · US 00000031 · Example Games Ltd");
  assert.equal(p.sentence, "The status changed from Approved for publication to Published for opposition on 8 Dec 2026.");
  assert.deepEqual(p.unworded, []);
  assert.deepEqual(Object.keys(p.links), ["openWatch", "officeRecord"]);
  assert.deepEqual(p.displayLinks, [
    { label: "Open watch", href: p.links.openWatch },
    { label: "Office record", href: p.links.officeRecord },
  ]);
  assert.deepEqual(p.displayLinks.map(({ label, href }) => [label, href].join(" ")), [
    "Open watch https://portal.invalid/watch/1",
    "Office record " + filing().lastGood.officeRecord.href,
  ]);
  const missing = filing();
  delete missing.lastGood.officeRecord;
  const empty = statusChangedPacket({ notice: NOTICE("watch-status-changed"), filing: missing, entry: change(), company: "Example Studio" });
  assert.deepEqual(empty.displayLinks, []);
  assert.equal(p.deliveryId, "0123456789abcdef01234567");
});

test("a change omits a missing date and never invents status wording", () => {
  const undated = statusChangedPacket({ notice: NOTICE("watch-status-changed"), filing: filing(), entry: change({ key: "PUBLISHED", text: "Published for opposition", date: null }), company: "Example Studio" });
  assert.deepEqual(undated.displayLinks, [{ label: "Office record", href: undated.links.officeRecord }]);
  assert.deepEqual([undated.sentence, undated.unworded, undated.values.officeDate], ["The status changed from Approved for publication to Published for opposition.", [], null]);
  const coded = statusChangedPacket({ notice: NOTICE("watch-status-changed"), filing: filing(), entry: change({ key: "630", text: null, date: "2026-12-08" }), company: "Example Studio" });
  assert.deepEqual([coded.sentence, coded.unworded], [null, ["status-wording"]], "a bare code is never turned into words");
  const named = statusChangedPacket({ notice: NOTICE("watch-status-changed"), filing: filing("Kivolune", "099999952", "EU"), entry: change({ key: "REGISTERED", date: "2026-12-20" }), company: "Example Studio" });
  assert.match(named.sentence, /to Registered on 20 Dec 2026\.$/, "an office's named status is its wording, in sentence case");
});

test("an interruption and a recovery read as the design's notices for one filing", () => {
  const i = episodePacket({ notice: NOTICE("watch-checks-interrupted"), company: "Example Studio",
    items: [{ filing: filing("Dravolex", "00000068"), entry: { kind: "interrupted", lastValidAt: "2026-12-12T10:00:00Z" } }] });
  assert.deepEqual([i.filings[0].title, i.filings[0].sentence, i.unworded], ["Dravolex · Checks interrupted",
    "We last checked this filing successfully on 12 December at 10:00 UTC. Changes after that may be missing. We’ll keep trying.", []]);
  const r = episodePacket({ notice: NOTICE("watch-checks-resumed"), company: "Example Studio",
    items: [{ filing: filing("Dravolex", "00000068"), entry: { kind: "recovered", gap: { from: "2026-12-13T10:00:00Z", to: "2026-12-14T09:00:00Z" } } }] });
  for (const { filings } of [i, r]) assert.deepEqual(filings[0].displayLinks, [{ label: "Office record", href: filings[0].officeRecord }]);
  assert.deepEqual([r.filings[0].title, r.filings[0].sentence], ["Dravolex · Checks resumed",
    "Checks resumed on 14 December. Review the office record for activity during the interruption."]);
});

test("grouped notices count filings and keep each filing's own line", () => {
  const p = episodePacket({ notice: NOTICE("watch-checks-interrupted"), company: "Example Studio",
    items: [["Dravolex", "00000068"], ["Vellunox", "00000031"]].map(([m, n]) => ({ filing: filing(m, n), entry: { kind: "interrupted", lastValidAt: "2026-12-12T10:00:00Z" } })) });
  assert.deepEqual([p.title, p.filings.length, p.unworded], ["2 filings · Checks interrupted", 2, []]);
  assert.equal(p.filings[1].title, `${p.filings[1].mark} · Checks interrupted`);
  const items = ["00000001", "00000002", "00000003"].map((n) => ({
    filing: filing(null, n), entry: { kind: "recovered", gap: { to: "2026-12-14T09:00:00Z" } },
  }));
  const r = episodePacket({ notice: NOTICE("watch-checks-resumed"), company: "Example Studio", items });
  assert.equal(r.title, "3 filings · Checks resumed");
  assert.equal(r.filings.length, 3);
  assert.equal(r.filings[0].sentence, "Checks resumed on 14 December. Review the office record for activity during the interruption.");
});

test("check times are shown in the installation's time zone", () => {
  const p = episodePacket({ notice: NOTICE("watch-checks-interrupted"), company: "Example Studio", timeZone: "Europe/Zurich",
    items: [{ filing: filing("Dravolex", "00000068"), entry: { kind: "interrupted", lastValidAt: "2026-12-12T09:00:00Z" } }] });
  assert.match(p.filings[0].sentence, /on 12 December at 10:00 CET\./);
});
