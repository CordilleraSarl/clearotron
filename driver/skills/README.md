# driver/skills — engine input, not documentation

**Every file here is prompt payload served to the model at runtime.** A stage is one engine turn told to read named
files and follow them exactly, so an edit for brevity or tone changes what a clearance concludes —
`clearance-search/synthesis-rules.md` is 1,025 lines of program. Never touch this tree in a documentation or tidy-up
task, and never let a mass edit reach it — the [ADR-0005](../../docs/decisions/0005-comments-carry-reasoning.md)
comment sweep is required to exclude this tree.

## What a skill directory holds

One directory per skill. `SKILL.md` is the entry point — YAML frontmatter (`name`, `description`) then the
procedure. Every other file beside it is a reference the SKILL.md or the stage message names explicitly, with six
exceptions: the four `risk-framework*.manifest.json` sidecars, whose paths the code DERIVES from the deck
(`manifestPathFor()`, `../framework.mjs`) so validators and the renderer read band vocabulary without parsing prose;
`clearance-search/risk-framework-triage.md`, the knockout lane's default ladder, named in code only
(`../pipeline-knockout.mjs`) because the knockout stage message hands the seat the frozen `_driver/framework.json`
instead; and `clearance-search/templates/search-request-form.html`, named only in `../publish/index.mjs`.

| Skill | What the stage does |
|---|---|
| `matter-frame` | Phase 0. Writes the matter's commercial context — sector, customer base, channels of trade, jurisdictions that materially matter, off-field sectors, watchlist seeds — before any search runs. `watchlist-reference.md` is enrichment, not authority. |
| `clearance-variants` | Classifies the mark into one of six archetypes, derives a risk theory from that, emits the variant manifest both execution skills read. Non-Latin scripts: `transliteration-scripts.md`. |
| `blind-frame`, `frame-diff` | Re-derives the threat model from the raw instruction alone, deliberately starved of the matter frame, then diffs that model against what the run actually scoped and emits reopen directives the driver acts on. Something has to test the frame instead of reasoning inside it. |
| `clearance-common-law` | The marketplace / web / social sweep, as structured web research over the platform list the stage dictates. A shared spine plus one file per seat: `grid.md` (the marketplace grid) and `meaning.md` (the meaning sweep and its PR / reputational section); a single session reads both. Prompt templates: `perplexity-prompts.md`. |
| `skeptic` | The fresh-eyes review of the gathered findings before they are trusted. Hands back its flags and escalation decisions through `record_skeptic`. |
| `clearance-register` | Register execution in the two modes a spawn selects: `unit.md` (the funnel — enumerate one axis to completion) and `digest.md` (judgment over the merged band). Plus `register-recipes.md`, `status-rules.md`, `stealth-filer-indicators.md`, `providers/`. |
| `clearance-decision` | The one decision per concern before the report is written: `SKILL.md` (the decision step), `weighing.md` (how the reviewing lawyer weighs) and `ruled-text.md` (ruled text, word for word). The writer, the review and the Knockout's assessment read the last two as their manuals name. |
| `case-law-citation` | Grounds risk-relevant findings in precedent fetched in-session, never from memory. One thin adapter per source in `sources/`; `evals.md` defines what working means. |
| `narrative-refutation` | Reads the finished narrative against the underlying findings files and returns CLEAR / CONDITIONAL / BLOCKING with itemised flags. |
| `clearance-search` | The doctrine the synthesis and delivery stages are held to: `synthesis-rules.md`, the `risk-framework*.md` ladders with their `.manifest.json` band vocabularies, `delivery-contract.md`, `report-prose.md`, `worked-examples.md`, `phase2-execution.md`, `field-doctrine-pharma.md`. |
| `knockout-frame`, `knockout-assess` | Stages A and C of the knockout doctrine — a broad kill/no-kill triage screen over several candidate names at once (Stage B is a code-side research sweep). Not a clearance. |

## What reads it

- `../stages.mjs` — the per-stage table. `skillReads` names the files a stage must read; `reads()` turns them into
  the `First, read and follow exactly: …` line at the head of the stage message.
- `../engine/anthropic-agent.mjs` — `absolutizeSkillRefs()` rewrites each `skills/…` reference to an absolute path,
  and `buildClaudeArgs()` grants the tree with `--add-dir`. That flag has no read-only form, so read-only intent is
  enforced by the PreToolUse hook `../engine/deny-authority-write.mjs`, then swept by `../stray-artifacts.mjs`.
- `../driver.config.mjs` — `resolveSkillPath()`. Resolution is OVERLAY over BASE: a deployment's config store
  (`CLEAROTRON_INSTRUCTIONS_DIR`) wins per file, this tree is the fallback, and a configured-but-unreadable overlay throws
  rather than silently falling back to the Generic defaults.
- `../methodology-witness.mjs` — records the sha of every file each stage read, per run.
- `../test/every-manual-is-read-and-names-what-exists.test.mjs` and `../test/prose-voice.test.mjs` read these files
  rather than a copy: that every manual is read by a stage and names only tools and files that exist, and the house
  prose contract.

## The provider boundary

Operator syntax and vendor tool tokens like `corsearch_*` live only in `clearance-register/providers/`; the spine names
the `register_*` tools, whichever vendor `CLEAROTRON_DATABASE` selects.
`../test/provider-neutral-prose.test.mjs` holds three of that boundary's lines: no vendor-prefixed tool token
outside `providers/` and the `engine/mcp/<provider>-server.mjs` glue; no provider record host in a provider-agnostic
skill file (banned hosts are read FROM the provider docs, so a sixth provider is covered the day its doc lands);
every register server registering only `register_*`, under the MCP name `register`. Field paths are the open edge —
the matcher requires `<vendor>_` and cannot see camelCase, so no test fails on one, and
`clearance-register/status-rules.md` still instructs off Corsearch's own field names (`corsearchStatusCode`,
`onomaticsJurisdictionsStatuses`, the `owners[0].*` owner chain), plus one line of `register-recipes.md` off
`onomaticsOppositions[]`. `clearance-register/SKILL.md`, `unit.md`, `digest.md` and everything under `clearance-search/`
are clean. The authoring rules and the empirical-verification checklist a new provider doc must pass sit in
`clearance-register/providers/README.md`.

## Where to start

`clearance-register/SKILL.md`, the more elaborated of the two execution skills: a spine plus per-mode files
(`unit.md`, `digest.md`) and per-provider files (`providers/`). The other, `clearance-common-law`, is a spine plus
one file per seat (`grid.md`, `meaning.md`) and `perplexity-prompts.md`; `providers/` is register-only, not a
shape every execution skill shares. `clearance-search/phase2-execution.md` is methodology, not sequencing — the pipeline is
sequenced in code, in `../stages.mjs` and `../pipeline.mjs`. The old orchestrator manual is kept as a record at
[clearance-search-spine.md](../../docs/architecture/retired-manuals/clearance-search-spine.md); no stage reads it.
