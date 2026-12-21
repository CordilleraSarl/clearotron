// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the real fold, plan, assembly and page on invented findings; no model and no network
//
// AN OWNER IS NAMED BESIDE ITS MARK, IN ANY SCRIPT. Two names in Cyrillic, Chinese or Arabic were compared by their Latin
// letters alone, so both came out empty, counted as the same, and the owner was left off the list of rights-holders and the
// email's rows as if it were the mark. A card left out of the PDF has only that line there, so the owner was nowhere on it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coverMarks } from "../publish/cover-marks.mjs";
import { sameName } from "../registry-fidelity.mjs";
import { finding, MANIFEST, published, TOP, VENDOR } from "./helpers/short-entry-report.mjs";

test("two names are the same only where a reader would say so, in any script", () => {
  for (const [a, b] of [["ACME", "Acme"], ["Acme & Co.", "ACME CO"], ["ACME™", "Acme"], ["ＡＣＭＥ", "acme"], ["Маяк", "МАЯК"], ["«Маяк»", "маяк"], ["Café", "CAFÉ"], ["★", "★"]]) assert.equal(sameName(a, b), true, `${a} / ${b}`);
  for (const [a, b] of [["Маяк", "Ромашка"], ["灯塔", "上海月光"], ["منارة", "قمر"], ["ФОНАРЬ 24", "ООО Ромашка 24"], ["Café", "Cafè"], ["नीला", "नीली"], ["★", "♥"], ["Маяк", "ACME"], ["", ""], [null, undefined], ["Маяк", ""]]) assert.equal(sameName(a, b), false, `${a} / ${b}`);
});

test("a short entry's owner stands in the list of rights-holders and in the email, whatever script both names are in", () => {
  const pairs = [["МАЯК", "ООО Ромашка"], ["灯塔", "上海月光有限公司"], ["منارة", "شركة القمر"], ["ФОНАРЬ 24", "Ромашка 24"], ["פנס", "ירח בעמ"], ["ประภาคาร", "บริษัท จันทร์"]];
  const findings = [TOP, ...pairs.map(([mark, owner], i) => finding(i + 2, mark, owner, "Manageable", [`/mark/ru/70000${i}`], VENDOR(`/mark/ru/70000${i}`)))];
  const { row, fs } = published(findings), { rows } = coverMarks(fs, { bands: MANIFEST.bands });
  pairs.forEach(([mark, owner], i) => {
    assert.ok(row(i + 2).includes(`<em>${owner} · `), `${owner} is not in the row of ${mark}`);
    assert.ok(rows.find((r) => r.mark === mark).detail.startsWith(`${owner} · `), `${owner} is not in the email's row of ${mark}`);
  });
  // An owner named exactly as its mark is still said once.
  const one = published([TOP, finding(2, "МАЯК", "Маяк", "Manageable", ["/mark/ru/700001"], VENDOR("/mark/ru/700001"))]); assert.doesNotMatch(one.row(2), /<em>Маяк/);
});
