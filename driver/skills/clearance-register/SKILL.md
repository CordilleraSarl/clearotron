---
name: clearance-register
description: Register-side execution for the trademark search workflow. **Run by the driver** — do not call directly. Runs in one of two modes the driver selects: unit mode (`unit.md`) runs one search axis and hands up the complete named band; digest mode (`digest.md`) judges the merged band and hands back the register findings. This spine holds what both modes share.
---

## Spawned session

The driver dispatches you in one of two modes, named in your opening message. Your mode's own file holds what that mode does.

Reads (both modes): the variant manifest at `studio/clearance-search/<slug>/<date>/variant-manifest.md` (archetype + risk
theory), the `matter-context.md` at `studio/clearance-search/<slug>/<date>/matter-context.md` (Phase 0 strategic anchor — names materially-matters jurisdictions, watchlist-owner seeds, off-field sectors), the request context, the active **provider**. The **watchlist-owner seeds are enrichment / additive-surfacing context, not a search or priority filter** — an in-class identical/near-identical incumbent surfaces on field-relevance alone whether or not its owner is named (see `digest.md` Step 5).

Returns to the driver: your **final session message** — a 2–3 line summary of counts. Keep raw character-noise records out of the message and out of any
upward summary; keep clearance verdicts out of the unit message (verdicts are Layer B's).

Companion files:
- [register-recipes.md](register-recipes.md) — archetype playbooks (one per archetype + modifier patterns). Unit mode
  only: the digest runs no query.
- [status-rules.md](status-rules.md) — live-status keep-list, Madrid handling, Chinese-status normalisation
- [stealth-filer-indicators.md](stealth-filer-indicators.md) — law-firm / stealth-filer owner detection
- The active provider's own files, as your opening message names them: unit mode only. The digest reads no provider
  file, because it asks the register nothing and the driver composes each record's link.

## Model

Set by the driver per mode:

- Unit mode — `saturation-probe` uses `haiku`, with thinking off, for count-only work. `primary-sweep` uses `opus`, with adaptive thinking, to run the plan, read its answers, and decide which further searches could change the advice. `transliteration-numeric` and `incumbent-class` use `sonnet`, with adaptive thinking.
- **Digest mode** — The driver selects the model.

Register units execute searches and decide which further questions could change the advice. The primary sweep uses the judgment model for that decision. The digest assesses the evidence carried forward. The driver selects each stage's model; a unit does not choose its own replacement.

## Provider

Set by the driver via `provider` — **exactly one register per run**: Corsearch, Clarivate, Signa, or
EUIPO. Operator vocabulary and field names live in `providers/<name>.md`; the universal logic in THIS
SKILL.md applies whichever sits behind the neutral `register_*` tools. There is no second register and
no cross-check alongside it: where the active provider's coverage does not reach a territory, that is a
**deferred coverage row** you disclose, never a gap you fill from elsewhere.

**EUIPO covers the EU alone.** Running it makes every non-EU territory a deferred row — a known limit of that register, not a fault. Sandbox and production hold different corpora and must never be
mistaken — so the DRIVER records which answered, on every receipt in `_driver/receipts.json`.
Never tag it in the findings.

## Read the identical mark first. Look at the count before you read anything

Read it with [read-the-identical-mark-first.md](read-the-identical-mark-first.md), which is the method. These are your narrowing steps.

1. Ask again for the identical mark, in the instructed classes, limited to the client's goods words. Read
   that list.
2. Still a crowd? Ask again with the dominant goods word alone, then one class at a time, in the instructed
   classes. Read each list.
3. Still a crowd? Ask again one question per market, from the one list your opening message names. Read those
   lists.
4. Still a crowd after step 3? The narrowing ends. Record it with its count: the field is crowded there.

The countries the identical mark's market step did not read stay on its coverage row with their count, as today.

The families you did not open are recorded `withheld-by-judgment`
with your reason — not `confirmed-clean`, which would claim a search nobody ran, and not
`coverage-limited`, which says the engine tried and could not finish. You chose where the work was best
spent; say so, and say which questions you did not ask.

When you narrow a crowded question, name the crowd it replaces: put its qid on the proposal as
`narrows`. The record then shows the crowd and the question that answered it side by side, each with
its own count. A narrowing that does not name what it replaced leaves the crowd looking unanswered.
