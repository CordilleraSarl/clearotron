# Test fixtures — provenance

Every fixture here is invented. Examples are written for the shapes the code must handle, never cut from a
real run and renamed: the owners, marks, record numbers, offices and dates are made up, and nothing in them
is a fact about the world.

Formatting follows production input — the layout, the field grammar and the punctuation — so the files
parse exactly as a delivered report does.

## `report.internal.md`

An invented report in the shape of the **internal cut**, i.e. the bytes `read_artifact` serves for
`name:"report"`: front matter, `# Actions`, `# Methodology` and the first `# Marks` card. It ends
mid-document on a bare card heading with no body; that truncation is one of the shapes — do not complete
the card.

It carries every shape `lib/scrub.mjs` must handle:

| Shape | Why it matters |
|---|---|
| `- [internal] …` bullets | the labelled internal form the published file actually carries (the raw `::p::` marker is consumed at publish) — the R1 leak |
| `overall_badge: l4` | the internal Level/Composite shorthand the report footer says is "removed on export" |
| `rated_under: … · profile d37721cda899` | framework config identity; the client footer shows the title alone |
| `Corsearch` / `perplexity_research` in ordinary prose, and in `- Source: […](…)` links | provider names the client report names **deliberately** — they must SURVIVE the scrub |
| `# Methodology` prose | the client report renders this section too — it must SURVIVE the scrub |
