// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// AFTER A STABLE, THE BETA TAG MOVES UP TO IT. A stable publishes to `latest` and moves no other tag, so `beta`
// stayed on the last beta, below the stable: `npm install clearotron@beta` installed an older build than
// `npm install clearotron`, and the sweep below the stable refused, because it would take the version `beta`
// pointed at. The sweep below a stable now moves `beta` to that stable first, reads the tags back, and then
// deprecates as before. A `beta` at or above the stable is not touched.
//
// Nothing here talks to npm: the write token is CI-only by design. The tag write and the tag read are handed
// in, so what is pinned is the decision and the order: move, read back, then select.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { betaTagMove, moveBetaUp, selectBelow } from "../../scripts/deprecate-below.mjs";

const PUBLISHED = ["0.8.0", "0.8.1-beta.0", "0.8.1"];
const noSleep = async () => {};

/** A registry stand-in: tags it serves, a write that lands after `lag` reads, and what was asked of it. */
function registry(tags, { lag = 0, refuse = false } = {}) {
  const r = { served: { ...tags }, writes: [], reads: 0 };
  let pending = null, until = 0;
  r.addTag = (version, tag) => {
    r.writes.push([version, tag]);
    if (refuse) throw Object.assign(new Error("npm error code E403"), { stderr: "npm error code E403\nforbidden" });
    pending = [tag, version]; until = lag;
  };
  r.readTags = () => {
    r.reads += 1;
    if (pending && until-- <= 0) { r.served[pending[0]] = pending[1]; pending = null; }
    return { ...r.served };
  };
  return r;
}

test("the decision: beta below the stable moves to it; at or above it, it stays", () => {
  assert.deepEqual(betaTagMove({ latest: "0.8.1", beta: "0.8.1-beta.0" }, "0.8.1"), { from: "0.8.1-beta.0", to: "0.8.1" });
  assert.equal(betaTagMove({ latest: "0.8.1", beta: "0.8.1" }, "0.8.1"), null, "beta already on the stable");
  assert.equal(betaTagMove({ latest: "0.8.1", beta: "0.9.0-beta.0" }, "0.8.1"), null, "a beta of the next line is newer");
  assert.equal(betaTagMove({ latest: "0.8.1" }, "0.8.1"), null, "no beta tag, nothing to move");
});

test("beta below the stable is moved, read back, and the sweep then takes every beta below the stable", async () => {
  const reg = registry({ latest: "0.8.1", beta: "0.8.1-beta.0" }, { lag: 2 });
  const lines = [];
  const r = await moveBetaUp({ stable: "0.8.1", tags: reg.readTags(), dry: false, addTag: reg.addTag, readTags: reg.readTags,
    sleep: noSleep, log: (l) => lines.push(l) });
  assert.equal(r.failed, undefined, r.failed);
  assert.deepEqual(reg.writes, [["0.8.1", "beta"]], "one tag write, to the stable, on beta");
  assert.equal(r.tags.beta, "0.8.1", "the tags the sweep is refused on are the ones read back");
  assert.ok(reg.reads >= 3, `the move was not read back until served (${reg.reads} reads)`);
  assert.deepEqual(selectBelow(PUBLISHED, "0.8.1", r.tags), ["0.8.0", "0.8.1-beta.0"]);
  assert.ok(lines.some((l) => /beta is 0\.8\.1, read back/.test(l)), lines.join("\n"));
});

test("beta at or above the stable is not touched", async () => {
  for (const beta of ["0.8.1", "0.9.0-beta.0"]) {
    const reg = registry({ latest: "0.8.1", beta });
    const r = await moveBetaUp({ stable: "0.8.1", tags: reg.readTags(), dry: false, addTag: reg.addTag, readTags: reg.readTags, sleep: noSleep });
    assert.deepEqual(reg.writes, [], `beta ${beta} was written`);
    assert.equal(r.tags.beta, beta);
  }
});

test("a dry run writes no tag and selects as if the tag had moved", async () => {
  const reg = registry({ latest: "0.8.1", beta: "0.8.1-beta.0" });
  const lines = [];
  const r = await moveBetaUp({ stable: "0.8.1", tags: reg.readTags(), dry: true, addTag: reg.addTag, readTags: reg.readTags,
    sleep: noSleep, log: (l) => lines.push(l) });
  assert.deepEqual(reg.writes, []);
  assert.deepEqual(lines, ["deprecate-below: would move beta from 0.8.1-beta.0 to 0.8.1"]);
  assert.deepEqual(selectBelow(PUBLISHED, "0.8.1", r.tags), ["0.8.0", "0.8.1-beta.0"]);
});

test("a refused move, or one not yet served, stops the sweep before anything is deprecated", async () => {
  const refused = registry({ latest: "0.8.1", beta: "0.8.1-beta.0" }, { refuse: true });
  const a = await moveBetaUp({ stable: "0.8.1", tags: refused.readTags(), dry: false, addTag: refused.addTag, readTags: refused.readTags, sleep: noSleep });
  assert.match(a.failed ?? "", /moving beta from 0\.8\.1-beta\.0 to 0\.8\.1 FAILED — npm error code E403$/);
  assert.equal(a.tags, undefined);

  let clock = 0;
  const slow = registry({ latest: "0.8.1", beta: "0.8.1-beta.0" }, { lag: 1e9 });
  const b = await moveBetaUp({ stable: "0.8.1", tags: slow.readTags(), dry: false, addTag: slow.addTag, readTags: slow.readTags,
    sleep: async (ms) => { clock += ms; }, budgetMs: 9_000, stepMs: 3_000, now: () => clock });
  assert.match(b.failed ?? "", /accepted and is not yet served/);
  assert.equal(b.tags, undefined);
});

test("main moves the tag before it selects, selects on the tags it read back, and deprecates nothing after a failed move", () => {
  const src = readFileSync(new URL("../../scripts/deprecate-below.mjs", import.meta.url), "utf8");
  const main = src.slice(src.indexOf("async function main()"), src.indexOf("async function deprecateRange("));
  const move = main.indexOf("await moveBetaUp("), refuse = main.indexOf("if (moved.failed)"), select = main.indexOf("selectBelow(all, below, moved.tags)");
  const write = main.indexOf('npm("deprecate"');
  assert.ok(move > 0 && refuse > move && select > refuse && write > select,
    `main's order is not move, refuse on a failed move, select on the read-back tags, deprecate (${move}, ${refuse}, ${select}, ${write})`);
  assert.match(main.slice(refuse, select), /return 1;/, "a failed move does not stop main");
  const range = src.slice(src.indexOf("async function deprecateRange("));
  assert.doesNotMatch(range, /moveBetaUp|dist-tag", "add/, "the range mode moves a tag");
});
