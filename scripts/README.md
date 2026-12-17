# scripts/

Two kinds of thing live here, and mixing them up wastes an afternoon or writes to a live pool.

**PORTABLE** — runs anywhere the repo runs. No deployment assumptions.
**OPERATOR-ONLY** — assumes a specific machine: a pool root, a workspace layout, systemd, an agent
roster, or the test instance. On a laptop these either do nothing or do something you did not intend.

The axis is *what the script assumes exists*, not where it happens to be run.

## Portable

| Script | What it does |
|---|---|
| `test-run.mjs` | Gives a test run its own `TMPDIR` and deletes it at exit. **Load-bearing** — every workspace's `npm test` shells out to it, so `scripts/` can never be dropped wholesale. |
| `render-check.mjs` | Renders a published report **inside the portal's iframe** in a real browser — the height bridge, the scrollbar loop, the sticky topbar. Needs a published run: point it at a pool with `--pool`, or pass `--fixture-pool` to replay `demo/` into a throwaway one. Run by CI on a fixture pool. Its interior assertions measure deterministically: real time plus an explicit readiness signal, and `--plant-overflow` proves it still catches a broken report. |
| `home-render-check.mjs` | Draws the portal Home in a real browser, every state, both themes. Run by CI. |
| `composer-render-check.mjs` | Lays out the New Clearance composer and checks the levers reach the wire. Run by CI. |
| `clearances-render-check.mjs` | Checks the `/portal/clearances` columns hold together. Run by CI. |
| `order-receipt-render-check.mjs` | Draws an order's receipt in a real browser in every state it can reach, and the Clearances list with an order among the names by time. `--shots <dir>` keeps the pictures. Run by CI. |
| `register-key-render-check.mjs` | Draws an organisation's Register key page in a real browser: no key, a key its register refuses, a key saved and never shown again, and a key removed. `--shots <dir>` keeps the pictures, in both themes at desktop and phone width. Run by CI. |
| `retire-order-render-check.mjs` | Retires an order refused before any run from its Clearances row in a real browser, then finds it under Retired and restores it. `--shots <dir>` keeps the pictures. Run by CI. |
| `report-print-check.mjs` | Shows what the exported PDF actually renders under print media. Run by CI. |
| `report-print-layout-check.mjs` | Prints each demo report to A4 as its Export button does and reads, from the PDF, which page each panel landed on: a panel that fits on a page is not split, the conflict chart sits beside its key. Run by CI. |
| `report-offline-render-check.mjs` | Opens every demo report, from disk and served under the portal's report policy, and every pool index, and fails on any request to another machine or an embedded font that did not load. Run by CI. |
| `report-overflow-check.mjs` | Checks the same two kinds of report for sideways overflow on screen — the print check cannot see a width, because print sets the watermark to `display:none` and the watermark was the overflow. Kept outside this repository. |
| `readme-pictures.mjs` | Retakes the README's three portal pictures from this checkout's own demo: New clearance, a finished report and its conflict landscape. By hand, whenever a change alters one of those screens; see `docs/assets/README.md`. |
| `portal-lifecycle-check.mjs` | Asks whether the portal names a brand owner and whether a person can manage their searches. Run by CI. |
| `portal-strings.mjs` | Reads every string the portal can show out of its source, as a reader meets it. `--check <approved list>` refuses a string on a screen that is neither approved nor in `portal-ui/strings-backlog.json`; `--backlog-shrinks --base <ref>` refuses a backlog line the base did not have. The approved list is kept with the designs, outside this repository. CI runs the backlog half. |
| `validate-profiles.mjs` | Validates a customer-config store's profile bundles. Read-only. |
| `record-carry-probe.mjs` | Traces retrieval → findings over any finished run dir. Read-only. |
| `word-crowding.mjs` | Builds how often each word of the name appears on the registers searched, from a saved run folder's own counts, as a run writes it before its writer's dispatch. `--gap` tallies the cells that read `not counted`. Read-only on the run. |
| `placement-diff.mjs` | Shows what the placement tier did between two runs of one matter. |
| `band-shape-probe.mjs` | Asks whether the order-probe seed moves the band shape and the tiers. |
| `write-up-form-census.mjs` | Counts, per clearance product, how many findings earn a full card and how many drop to the short-entry/grouped forms — the saving in the unit that is actually saved, a card dispatch. Read-only. Refuses rather than reporting a reassuring zero: an unresolved depth row, a missing band shape, or the two graded products disagreeing all stop it printing. |
| `score.mjs` | Scores a completed run against a reference answer. |
| `compare.mjs` | Lays the E2E product-comparison scenarios side by side — the depth dial, the config layers, fan-out, native language, the deep end. Reads files only, prints no verdict, always exits 0. |
| `feedback-mint.mjs` | The one file in the feedback feature that touches the network. |
| `publication-scan.mjs` | Reads every blob in a repository's history and asks whether all of it can be public: retired identities, operator identity, secrets, withheld paths, the licence. Portable, but it needs the private roster to say anything real — a check it could not run fails the scan rather than passing. Kept outside this repository. |
| `mint-suite-census.mjs` | Re-stamps `driver/suite-census.json` — the persisted expectation that makes a DELETED, RENAMED or GUTTED test file visible. Dry-run by default;`--apply` writes it, and it prints removals and shrinkage first because a silently lowered ceiling is how a gutting gets laundered into a green suite. |
| `merge-presence-check.mjs` | Re-states every merge in a window against the tree: did the merged content reach `main` and is it STILL there (proved by content, never by ancestry), and did the branch carry work the merge never took. Deliberately not a CI gate — it reads the forge. A branch that is simply gone makes the second question unanswerable, which is a non-zero exit, waived only by an explicit dated flag that is itself invalid once it covers nothing. |

The checks marked "Run by CI" are portable by demonstration: CI runs them on a stock GitHub
runner. They spawn the literal binary name `google-chrome`, so a machine that installs it as `chrome`
needs a symlink — which is what the CI job does before it runs them. A `ulimit -v` makes Chrome dump
core, so a box that sets one cannot run any of them; the CI runner does not.

## Nothing in this directory runs in the local test suite

`scripts/` is **not an npm workspace.** The root `test` and `test:full` scripts are
`npm test --workspaces` and `npm run test:full --workspaces`, and the workspace list is `driver`,
`mcp-server`, `providers/oauth-mcp-bridge`, `portal-ui`. So neither `npm test` nor `npm run test:full`
executes anything here, and the scripts have no unit tests of their own.

What that costs a contributor, concretely: **a green local suite has not looked at the portal screens,
the composer's wiring, the exported PDF, or the report's layout at any width.** Every test in this repo
asserts on strings; none of them can observe a scrollbar, a sticky header, or a frame two pixels shorter
than its contents, and the whole reason the browser checks exist is that a fix for "the report has two
scrollbars" shipped a report with two scrollbars past 1,500 passing tests. Those checks run in CI's
`build-and-verify` job and nowhere else — so **CI, not your machine, is what covers them.**

**`render-check.mjs`'s first run anywhere reported 6 of 9 assertions failing with `no-probe` and `null`** — not a layout
defect, an inability to *measure*. The three assertions that look inside the report frame (the height
bridge, the scrollbar loop, the sideways overflow) depend on a probe script in the sandboxed iframe
posting back to the shell. The pool built fine; the harness cannot see inside its own frame.

**The first explanation written down here was wrong, and how it was wrong is the useful part.** This
paragraph used to say the message never arrives under `file://` with production's sandbox. Measured in
CI, messages from inside that frame arrive throughout and pass the shell's source filter — the report's
own height bridge travels the same path. The probe's actual defect was that it measured on a *clock*,
and a `setInterval` inside that frame never fires. Rewritten to post on layout events it does report,
and every post reads a 1400px viewport against a frame element measuring ~7456 — so the check now
returns `stale-probe` and refuses, where at one zoom level it used to hand back `-5599` as though that
were a measurement. Same six failures, one honest reason. The obstacle was one level up:
`--virtual-time-budget` services the outer page and starves that subframe.

**That rewrite has landed (2026-08-21) and the check measures.** It drives Chrome on real time
and the page POSTs its state to a loopback server when it is ready, so the harness is *told* rather than
guessing with a budget; a page that never signals fails by name and can no longer be mistaken for a
measurement. Baseline before: four consecutive runs gave 4, 6, 1 and 4 failures, with the settle loop
coming back 0 or 40 and never in between — a race, not a convergence. After: twelve runs, zero failures,
settling on the first try every time, and the slack figures that looked like a layout defect (125 and
147px against a 15-24 band) turned out to be the stale probe too. The sandbox is byte-identical to
`Result.tsx`'s and `allow-same-origin` was never added.

**CI runs it**, on a pool replayed from `demo/` into a throwaway directory:
`node scripts/render-check.mjs --fixture-pool`. Its outer-document assertions — does the page scroll, is
the header pinned, is Export reachable — would pass against an iframe that loaded nothing, because the
frame is styled to a fixed height; the interior ones above are what make a green mean something.

**Which check runs where is now checked, not just written here.** A test in the driver suite
reads `.github/workflows/ci.yml` and requires every `scripts/*-check.mjs` to be either invoked by a job
or declared, with a reason, as one that cannot run in CI.

**Three are declared**, and all three need something CI does not have: `live-surface-check.mjs` (a
running deployment), `merge-presence-check.mjs` (a range that does not exist before the merge) and
`deploy-drift-check.mjs` (a deployed host to compare against; kept outside this repository). Everything
else runs.

That includes `render-check.mjs`, which joined the blocking browser step, and `report-frame-check.mjs`.
**This paragraph said the opposite until 2026-08-27** — it had them both on the declared list, left over
from when they were, and the membership test had moved on without it. A sentence saying a CI check
cannot run in CI is one the next reader believes, and prose is the half of this pair no test reads. If
you change what runs, change this paragraph in the same commit; the test will catch the workflow and
nothing will catch these words.

Restructuring the workspaces would fix the underlying split properly and is deliberately still not what
did — adding`scripts/` as a fifth workspace would pull every browser check into `npm test`, the
contributor tier, on machines where a `ulimit -v` makes Chrome dump core.

## Operator-only

| Script | What it assumes |
|---|---|
| `e2e.mjs` | **The test instance.** Says so in its own header. Not for dev, never for prod. |
| `sync-e2e-store.mjs` | The E2E config store checkout. |
| `live-surface-check.mjs` | A running deployment, and asks whether it agrees with itself. |
| `purge-runs.mjs` | A real pool. It is the delete path this system deliberately never had; survivors are supplied by the caller and never compiled in. |
| `backup-recall-stores.mjs` | The archive pool and the agent workspace layout. |
| `backfill-started-at.mjs` | The workspace root and an agent roster. Rewrites historical `status.json`. Dry-run by default; **there is no default workspace root** — it refuses rather than guess, because the guess used to be production. |
| `queue-inflight.mjs` | The queue directories. |
| `reconcile-runs.mjs` | The workspace root and an agent roster. Brings runs whose process is gone to an explicit terminal state — `stop_run` is cooperative and cannot reach a run that was killed. Rewrites `status.json`. Dry-run by default; **there is no default workspace root**, for the same reason `backfill-started-at.mjs` has none. |

## The rule that is worth stating

**An operator-only script that guesses a default is a script that writes to production.** If one of
these needs a path, it takes it as an argument or an environment variable and **refuses when it is
absent**. Falling back to the production value means an unset variable — a fresh shell, a clone, a
CI job — silently aims a real operation at live client matter.

## Every script, by how it runs

One row for every file in this folder, so a CI guard can be told from a tool somebody runs and from a
one-off. What each does is in its own header. A test fails on a file this table does not list, and on a
row that names a file this folder does not hold.

- **CI**: a workflow runs it, directly or through an npm script.
- **by hand**: something in the repository names it, a document, a test or another script, and a person runs it.
- **one-off, named nowhere**: nothing in the repository refers to it. Ask whoever wrote it before retiring it.

| Script | Runs |
|---|---|
| `added-reference-check.mjs` | CI |
| `ai-page-render-check.mjs` | CI |
| `ask-ai-render-check.mjs` | CI |
| `audit-exceptions.json` | by hand |
| `authority-boundary-probe.mjs` | by hand, `npm run authority-probe` |
| `backfill-started-at.mjs` | by hand |
| `backup-recall-stores.mjs` | by hand |
| `band-shape-probe.mjs` | by hand |
| `bench-replay-request.mjs` | CI |
| `carry-through.mjs` | by hand |
| `census-merge-driver.mjs` | by hand |
| `changelog-plain-language.mjs` | by hand |
| `citation-anchor-report.mjs` | one-off, named nowhere |
| `citation-drift-report.mjs` | by hand |
| `citation-line-check.mjs` | CI |
| `clearances-render-check.mjs` | CI |
| `order-receipt-render-check.mjs` | CI |
| `register-key-render-check.mjs` | CI |
| `retire-order-render-check.mjs` | CI |
| `clone-recipe-check.mjs` | CI |
| `compare.mjs` | by hand |
| `composer-render-check.mjs` | CI |
| `contract-dictation-scan.mjs` | by hand, `npm run contract-dictation` |
| `count-manual-pins.mjs` | by hand |
| `dead-names.mjs` | by hand, `npm run retired-settings` |
| `demo-evidence.mjs` | CI |
| `deprecate-below.mjs` | CI |
| `doctrine-report.mjs` | by hand, `npm run doctrine-report` |
| `drain-preflight.mjs` | by hand, `npm run drain-preflight` |
| `drive-env-check.mjs` | CI |
| `e2e-first-time.mjs` | by hand |
| `e2e-scenario-ops.mjs` | by hand |
| `e2e-unread-terminals.mjs` | by hand |
| `e2e.mjs` | by hand |
| `engine-pins.mjs` | CI |
| `engine-footing.mjs` | CI |
| `engine-probe.mjs` | by hand, `npm run engine-probe` |
| `env-audit.mjs` | by hand |
| `env-classify.mjs` | by hand |
| `feedback-mint.mjs` | by hand |
| `freeze-example-run.mjs` | by hand |
| `generated-files-are-current.mjs` | CI |
| `hand-off-exits-probe.mjs` | one-off, named nowhere |
| `head-arrived-gated.mjs` | one-off, named nowhere |
| `headless-page.mjs` | by hand |
| `home-render-check.mjs` | CI |
| `import-cycle-check.mjs` | CI |
| `live-surface-check.mjs` | by hand |
| `main-health.mjs` | by hand |
| `markdown-link-check.mjs` | CI |
| `mcp-registry-listing.mjs` | CI |
| `measure-test-durations.mjs` | by hand |
| `merge-presence-check.mjs` | by hand |
| `merge-shape-check.mjs` | by hand |
| `mint-names-in-force.mjs` | by hand |
| `mint-offered-territories.mjs` | by hand |
| `mint-plugin-folder.mjs` | by hand |
| `mint-public-residue.mjs` | by hand |
| `mint-reference-strip-backlog.mjs` | by hand |
| `mint-result-shapes.mjs` | by hand |
| `mint-search-level-tags.mjs` | by hand |
| `mint-source-pin-census.mjs` | by hand |
| `mint-suite-census.mjs` | CI |
| `mint-writing-standard-backlog.mjs` | by hand |
| `nightly-notice.mjs` | by hand |
| `no-test-account-reaches-the-package.mjs` | CI |
| `npm-audit.mjs` | CI |
| `order-words-from-run.mjs` | by hand |
| `owner-checks-from-run.mjs` | by hand |
| `owner-use-from-run.mjs` | by hand |
| `pack-publishable.mjs` | by hand |
| `package-size-budget.mjs` | CI |
| `placement-diff.mjs` | by hand |
| `plain-language-rules.mjs` | by hand |
| `portal-lifecycle-check.mjs` | CI |
| `portal-strings.mjs` | CI |
| `preinstall-node-check.mjs` | CI |
| `purge-runs.mjs` | by hand |
| `queue-inflight.mjs` | by hand |
| `reconcile-runs.mjs` | by hand |
| `record-carry-probe.mjs` | by hand |
| `register-plan-shape.mjs` | by hand |
| `release-approve-parked.mjs` | CI |
| `release-artifact-seal.mjs` | CI |
| `release-await-cut.mjs` | CI |
| `release-bench-replay-check.mjs` | CI |
| `release-bundle-declares-what-it-carries.mjs` | CI |
| `release-code-scanning-check.mjs` | CI |
| `release-completeness-check.mjs` | CI |
| `release-cut-decision.mjs` | CI |
| `release-dist-tag.mjs` | CI |
| `release-duplicate-notes.mjs` | CI |
| `release-entry-catch-up.mjs` | CI |
| `release-install-check.mjs` | CI |
| `release-note-required.mjs` | CI |
| `release-notes-for.mjs` | CI |
| `release-notes-lint.mjs` | CI |
| `release-pre-gate.mjs` | CI |
| `release-publish-guard.mjs` | CI |
| `release-rehearsal-version.mjs` | CI |
| `release-sbom.mjs` | CI |
| `release-version-pr-checks.mjs` | CI |
| `release-version.mjs` | CI |
| `release-visible-check.mjs` | CI |
| `render-brand-banner.mjs` | one-off, named nowhere |
| `render-check.mjs` | CI |
| `repo-writes.mjs` | by hand |
| `report-frame-check.mjs` | CI |
| `report-header-render-check.mjs` | CI |
| `report-offline-render-check.mjs` | CI |
| `report-print-check.mjs` | CI |
| `report-print-layout-check.mjs` | CI |
| `readme-pictures.mjs` | by hand |
| `report-screenshot.mjs` | by hand |
| `report-sections-render-check.mjs` | CI |
| `report-theme-render-check.mjs` | CI |
| `retire-bare-refs.mjs` | by hand |
| `revisit-render-check.mjs` | CI |
| `rule-candidates.mjs` | CI |
| `score.mjs` | by hand |
| `seat-retry-report.mjs` | by hand, `npm run retry-report` |
| `secret-scanner-fetch.mjs` | CI |
| `settings-render-check.mjs` | CI |
| `spdx-headers.mjs` | CI |
| `strip-titles-and-attributions.mjs` | by hand |
| `strip-tracker-citations.mjs` | by hand |
| `sync-e2e-store.mjs` | by hand |
| `test-account-names.mjs` | by hand |
| `test-durations-reporter.mjs` | by hand |
| `test-durations.json` | by hand |
| `test-fast.mjs` | by hand, `npm run test` |
| `test-full.mjs` | CI |
| `test-run.mjs` | CI |
| `text-difference.mjs` | by hand |
| `third-party-notices.mjs` | CI |
| `travelling-predicates.mjs` | by hand |
| `undeclared-field-census.mjs` | by hand |
| `undeclared-key-census.mjs` | by hand |
| `unexecuted-asserts.mjs` | by hand, `npm run assert-census` |
| `use-period-from-run.mjs` | by hand |
| `validate-profiles.mjs` | by hand |
| `verify-publishable.mjs` | by hand |
| `word-crowding.mjs` | by hand |
| `write-build-info.mjs` | npm, before every pack |
| `write-up-form-census.mjs` | by hand |
| `writing-standard-check.mjs` | CI |
