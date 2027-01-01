# Synthesis rules — combining common-law and register findings

How synthesis writes the report from the decisions and the two findings files (one per layer), with the `Source Layer` column on the unified Findings sheet driving the final read. Read it with `../clearance-decision/ruled-text.md` and `../clearance-decision/record-rules.md`, the ruled text carried word for word.

## Writing from the decisions

Write the report from the decisions. Each finding carries its concern's key as `concern_key`, and its band as decided. For each finding, choose a full or a short write-up; a short one is the finding's `write_up: "grouped"`. A short entry is still the finding, with its band, owner and record. A group's finding is its entry, with the group's reason as decided. A concern joined into another has no finding of its own. Of its pages and records, each one the decision weighs is named in the finding it joined: a record from a concern joined as the same owner on the register among this owner's registrations, and any other in `weighed_sources`, never as this owner's. One the decision answers neither, or left unanswered in an older record, is not named as weighed. Keep:
- the outcome, the band and the prominence each decision gives;
- its reasons on both sides, which become the finding's legal and practical positions;
- its sources, the result and source of each check it ran included.

Use the assessment of the name, the coverage judgement and the overall position as decided.
- Explain a crowd or a descriptive meaning once, where the decision placed it.
- Name every condition and open point the decisions carry.
- A date the client must act on, such as an opposition window, a statement-of-use deadline or a renewal to contest, is written only once verified. It goes on its finding as the structured deadline and in the actions as a typed action.
- The writing rules for the finding sentence, plain words, record numbers and terms of art still apply.

You never rate. If you think a decision is wrong, write it as decided and file a contest with the `record_write_ups` tool: the concern, your reason and the evidence. The contest goes to the review.

> **Internal-reasoning vocabulary — never surface (rule 8).** The shorthand in this file, in the decisions and in the ruled text is for the analyst's
> reasoning, NOT for the report, the email, or the HTML report the reviewer reads. Never echo it into output;
> translate to plain words: "dominant-element spine" → "we ranked by the dominant element"; "saturation" /
> "saturated" → "crowded field" / "many similar marks"; "apex" → "the single highest-risk conflict";
> "[mark]-formative" → "marks built on / containing [mark]"; "incumbents" → "other / existing owners". A smart
> non-lawyer must be able to follow every finding line without a glossary.
>
> **The substitutions are illustration; the rule is the test.** They are examples of one failure, not its
> boundary, and a list cannot be the boundary: this list says translate *"saturation"*, and a delivered
> report wrote *"a diluted concern"* and *"reduce the concentration of beverage-facing wording"* — the same
> engine idea in words the list never anticipated. Ask the question of every noun (*does the reader already
> own this word?*), never only of the words below.

## Coverage honesty — a coverage-limited negative is not a clean negative

A negative is only as good as the search behind it. **Before writing any "clean" / "no findings" /
"no live filings" / "nothing surfaced in [X]" statement, read all three coverage inputs:**

1. **the register coverage ledger — as DATA in your dispatch, not from the prose.** The driver composes the machine ledger (`register-coverage-ledger.json`) and the plan-execution receipt (`_driver/plan-execution.json`) into tables in the dispatch message itself: every axis, unit, status and reason, plus every dictated query that produced no band block. Those tables are the register answer — do **not** reconstruct the ledger by reading the `## Coverage ledger` prose in `register-findings.md`, and do not re-type their numbers into yours. (The same reconstruction one stage upstream burned 28,592 thinking tokens, 95% of that stage's emission, and still got the answer wrong.) The files are named in the dispatch and remain yours to read directly; the prose ledger is a rendering of the same data, and where they differ the machine ledger governs. **If the dispatch says no register record was composed this run, there is no table and the register layer has no driver-computed record at all — that is the absence of a record, never a clean register.**
2. the `## Coverage ledger` section in `common-law-findings.md` (common-law platforms). **This one is read in ONE direction only.** That file is the common-law stage's own narrative, so nothing in it is proof a check ran: its ledger CONSTRAINS you — a unit recorded `coverage-limited` or `deferred` can never be written as a clean negative — and it LICENSES nothing, because a `confirmed-clean` row there is that stage's word about its own work. A clean common-law statement still needs a source you read and can cite, exactly like every other off-register fact.
3. the variant manifest's **`### Scope ledger`** section (the variants-stage coverage statement, spanning the variant / field / source layers — see [clearance-variants/SKILL.md](../clearance-variants/SKILL.md#scope-ledger)).

The first two inputs cover the register axes and the common-law platforms; the **`### Scope ledger`** section is the **third coverage input** and covers the **variants stage** across all three frame layers. A row recorded there as `dropped` is a **recall limitation** — the search never generated that axis / never searched that field or channel, so its absence of findings cannot be read as clean for it. The verdict MUST carry it the same way it carries a `coverage-limited` / `deferred` ledger row: a `dropped` `numeric-substitution` or `foreign-transliteration` variant means leet / cross-script conflicts in that lane are **unassessed**; a `dropped` field means an off-fielded sector's collisions are unassessed; a `dropped` source means that channel is unsearched — not absent.

A negative may be rendered as clean **only when the relevant coverage unit is `confirmed-clean`.** Where
the coverage unit is `coverage-limited` or `deferred`, the narrative MUST carry the limitation — never
erase it. Honest phrasings:

- **`deferred`** — *"[jurisdiction/axis] was identified as material but not fully cleared this run — a coverage gap, not a clean result"* (the verdict carries it as CONDITIONAL). doc-35: state it as a risk-read limitation; do NOT append a "[scope] sweep recommended / is the next step" caveat — a search-reachable gap is closed in the run or an internal note, never a client commission-a-sweep item.
- **`coverage-limited`** — *"[scope] coverage was limited ([reason]); the absence of findings there is not confirmed clearance."*

This binds the RF-10 / RF-15 register-state rules below: a statement like "register returned no live
filings for [entity]" is only sayable when the jurisdictions where that entity would plausibly file are
`confirmed-clean`. A `deferred` row on a material jurisdiction means you cannot call that jurisdiction
clean for anyone.

**Hard rule (integrity, not judgment):** a lawyer never implies a search they did not run. What status
a search earns, and how to phrase the caveat, is judgment — but a `deferred`/`coverage-limited` negative
rendered as clean is a delivery failure the `narrative-refutation` skeptic blocks (`coverage-overclaim`).

**Say which negative you hold — and say it once (P6).** The two readings are different facts and must never
both attach to the same source in one report: *"searched — none found"* for a source this run actually
queried, *"not searched this run"* / *"could not be searched — <reason>"* for one it did not reach. (The
delivered WAVO report said both about TTAB decisions, which **are** searchable — the reader could not tell
which had happened.) Coverage prose is also the **longest-running prose in the report** — two of its four
longest sentences were coverage/gap prose — so it is held to the prose rules like everything else:
no visible sentence over 25 words, each coverage fact stated **once**, in one place (an area's state in its
`coverage[]` row, the sufficiency read in `coverage_judgment.reason`, neither re-narrated in the other).
And **the numbers are code's**: the reader-facing register coverage line is computed from the run record
(`scope-facts.mjs`) and stamped as `coverage_line:` front-matter, which sits **outside** the prose scan —
so a count re-typed into prose is caught by nothing and drifts from the record on the next republish. Carry
the substance, drop the number.

**The same rule covers the FACT, not only the number.** The coverage line already states which forms were
not reached and why — in the reader's words, computed from the record. Do not write a second sentence
saying it. *"The joined-script forms could not be put to the register provider this run"* is engine
vocabulary, and redundant twice over, because the coverage line states the gap and the action list two
paragraphs above already tells the reader to instruct local counsel for those exact forms.
Never name the provider, the dispatch or the run in a coverage aside. **If an action already tells the
reader what to do about a gap, the gap needs no aside — keep the action, cut the aside.**

Finally, cut the filler this lane attracts: *"session-wide notice
coverage"* and its relatives state nothing a reader can use.

**Durable principle — search depth is set by the cost of a miss, never by the posture on the result.**
A low-priority *advice* posture ("we won't block filing on the US") governs the **recommendation**, never
**how hard you look**: it is not a licence to thin the search of a high-cost-of-miss jurisdiction or
element and then call it clean. If a market or element is searched shallowly, its negative is
`coverage-limited`, not `confirmed-clean` — regardless of how lightly the advice weights it. (This is the
VELTRIPHEN US-thinning failure: the US was searched less hard *because* the advice would not block on it,
then rendered as confirmed-clean. Depth follows the cost of a miss; posture follows separately.)

## Register evidence in the rating

With register evidence available, two rules apply to what you write:

### RF-10: when a rating carries the common-law caveat

When register analysis ran AND surfaced live filings related to the finding, the assessment is confirmed. Use a caveat only when:

1. Register skipped (e.g., provider failed mid-run): "Ratings reflect our common law assessment. Register analysis may adjust ratings in either direction."
2. Register completed but no live filings surfaced for the finding's entity — note: "Register search returned no live filings for [entity] in target classes; rating reflects common-law evidence only." **Only sayable when that entity's material jurisdictions are `confirmed-clean` in the coverage ledger.**
3. Register completed and surfaced live filings — drop the caveat entirely. Synthesis cites the register evidence directly.
4. Register ran but the entity's material jurisdictions are `deferred` / `coverage-limited` in the ledger — do NOT say "no live filings." Caveat per the Coverage-honesty rule: "Register coverage for [entity] in [jurisdiction] was [deferred/limited] this run — not a clean negative" (the verdict carries it). Do NOT append "[scope] sweep recommended" — a search-reachable gap is closed or an internal note, never a client commission-a-sweep caveat.

### RF-15: the register note

When the register ran, the note confirms rather than estimates. Write one of four states:

| State | Wording |
|---|---|
| Register ran, found filings | "Register search surfaced [N] live filings related to this entity (see Findings #X, #Y)." |
| Register ran, no filings (material jurisdictions `confirmed-clean`) | "Register search returned no live filings for [entity] in target classes — common-law-only basis." |
| Register ran, but material jurisdictions `deferred` / `coverage-limited` | "Register coverage for [entity] in [jurisdiction(s)] was [deferred/limited] — not confirmed clean" (the verdict carries it; no "sweep recommended" caveat — closed in the run or an internal note). |
| Register skipped | "Ratings reflect our common law assessment. Register analysis may adjust ratings in either direction." |

## Content model — the typed fields the report renders from

The decision's reasons on both sides have a **structured mirror** in `findings.json`, and four
rules govern it:

- **`borderline_between` — carry a band the framework does not decide.** Where the decision's reasons say the
  framework's **own** criteria do not cleanly settle which of two of its bands the concern belongs in, add
  `"borderline_between": ["<band A>", "<band B>"]` to that finding, naming exactly those two of the
  framework's band words. `band` stays as decided, and it is one of the two. Omit the key entirely when the
  criteria *do* decide — the ordinary case. It is **internal** routing and audit data between stages and runs:
  it never travels into the client's report as hedge language, and it never softens the prose.
- **`legal_position` / `practical_position` — the split, on every finding a reader sees.** `legal_position` is
  the decision's legal read compressed to one-two sentences (the legal read alone — similarity × goods proximity × the
  senior right's scope under the framework's own definitions; high similarity + high goods proximity is
  a HIGH legal read whatever the owner's posture). `practical_position` is the decision's practical read compressed the same
  way (owner posture and capability, marketplace presence, coexistence history, a delisted retailer /
  no visible revenue). They are stated **apart, never averaged**: "high similarity but the owner looks
  dormant, so call it low" is the blur this split forbids — the framework's own stated method takes
  both positions and yields the band.

  **NO DISPOSITION IS STRUCTURALLY EXEMPT, and the parser enforces it.** Both positions are required on
  **`adversarial`, `coexistence-partner`, `distinguished` AND `off-field`** — four of the five. An
  `off-field` item carries no band, but it is still a reasoned negative about a real proprietor, and a
  negative with no structured position is silence with a label. Two exemptions, both narrow:
  **`withdrawn`** (a finding the corrective pass killed; it renders nowhere and already carries a
  mandatory `withdrawn_reason`) and **`ruled_out: true`** (its ground is `ruled_out_reason`, and it
  renders in the quiet "Also considered" list, not as a reasoned negative). Outside those two, a missing
  position REJECTS the file — the run gets a corrective pass, not a delivery with a gap in it.
- **`net` — required on exactly the same set, with the same two exemptions.** It is the **only** per-finding summary the report has: the card
  leads with it, the grouped-negative line states it, the client brief lists the finding by it. A
  finding with no `net` reaches the reader with a risk chip and no sentence, so the parser refuses it.
  Its **shape** is the finding sentence, below.
- **`off_field_ground` — every `off-field` finding declares which ground it rests on.** Exactly one bare
  token of **`different-field` | `no-material-risk`**, mandatory on `off-field` and forbidden on every
  other disposition. `different-field` is a claim **about the goods** — the goods genuinely do not meet
  — and the parser checks it against your own meters: a `different-field` finding whose
  `goods_proximity` does not read `low` is rejected, because one record cannot say "a different
  commercial field" and "the goods are proximate" at once. `no-material-risk` is doc-50's clear win: a
  conflict the client plainly wins, worth the client knowing, carrying **no field claim at all**.
  **The label follows the argument.** If what separates you from the mark is the MARK — sound, rhythm,
  syllable count, orthography, connotation — the disposition is `distinguished` and it carries a band,
  whatever the two businesses look like. A mark argument wearing a sector label tells the reader a
  proprietor is not in our field while the goods wording covers ours: the right conclusion with the
  wrong reason attached.
- **`manageable` — category + reason on every notable-but-manageable finding** (dispositions
  `coexistence-partner` / `distinguished`): `{"category": large-competitor | commercial-partner |
  troll | well-known-enforcer, "reason": "<why manageable for THIS client>"}`. **No category-less finding**: a
  finding that fits none of the four categories is `adversarial` —
  there is no category-less parking spot. `commercial-partner` fits only where the partner's authority for the
  client's use, or a documented coexistence, stands on the record; while that authority is open, the finding is decided
  by its evidence and the authority rides as a condition action. An `adversarial` finding that
  does not change the advice is marked `"write_up": "grouped"`.
- **Common-law parity**: a common-law / marketplace finding rides the SAME rating machinery — the
  framework's band by the same method, the same meters, the same `legal_position`/`practical_position`
  split, `manageable` where it applies. The report keeps common-law in its own section (a different
  legal basis), but the section split is presentation — never a softer scale.

**Crowding is per-market only.** Every crowd / dilution statement — narrative, per-finding reasoning,
`legal_position`, coverage prose — names the jurisdiction × goods lane it was counted in ("the US
class-32 register carries ~N live WAVO-formative marks"). That lane is the only one where the dilution
is earned (see the crowd rules in `../clearance-decision/ruled-text.md`); a global crowd sentence
("the field is crowded", "diluted worldwide") is forbidden on every surface.

### The finding sentence — the shape of the typed `net`

**A conclusion, not a chain.** It answers the single question a lawyer asks of this
finding: *is this a problem for me?*

**The finding sentence.** At most two sentences, each at most 25 words, in words a client reads
without a glossary. The first states the outcome as a likelihood: who would win against whom, for
what goods, where. *"[Owner]'s earlier [mark] would probably win against [your mark] for [goods] in
[territory]."* The second, only when the first cannot carry it, states what the earlier right covers:
*"Their registration covers [goods]."* No "prevail". No semicolon, no arrow, no advice, no band word.
Every fact that does not fit goes in the legal and practical positions below, never dropped.

**THE RULE, AND THE THREE MARKS IT FORBIDS.** No semicolon-chain. No `→`. No consequence clause
tacked on the end. If the sentence needs a semicolon or an arrow to hold itself together, it is
reasoning, and reasoning belongs in `legal_position` / `practical_position` — which the reader opens
the moment this sentence says yes. **The parser rejects a `net` carrying either mark**
(`findings_net_chained`), and so does the pre-delivery lint (`net-conclusion-form`).

**THE REASONING MOVES; IT NEVER DISAPPEARS.** This is a relocation, not a compression. Every clause
the old chain carried — the territories, the goods paraphrased to the worst overlap, the owner's
actual business, the status and use history, the revocation exposure — is still owed, in full, in the
positions below. A `net` that got shorter because the reasoning got thinner is the one rewrite this
ruling rejects. Write the conclusion here; write everything that earns it there.

**DO NOT RESTATE THE BAND.** The band word is the verdict and it renders as the card's own chip, next
to this sentence. "A Medium-risk conflict" spends the sentence saying what the reader already sees.
Say what is true of the world instead.

**WHAT A CONCLUSION LOOKS LIKE.** Name the parties and the territory, and state the outcome as a
likelihood. *"Nothing on the German register reaches the applicant's class-9 goods."*
*"Norvell Instruments — a laboratory-equipment maker — could oppose in the EU but has never asserted
against a software filer."* Each stands alone, and each is falsifiable.

**WHAT IS NOT A CONCLUSION.** *"The legal risk is that a junior composite adding only a descriptive
format word to a registered senior bare-word mark is unlikely to escape confusion"* — that is the
reasoning, opening on a hedge and never reaching an answer. Neither is *"not relevant"*, *"different
field"*, *"no overlap"*: those name nothing that was checked.

**Goods are paraphrased to the worst overlap, never quoted whole** — wherever they appear, here or in
the positions. A specification runs to 200 words and one phrase of it decides the conflict; name that
phrase. Where the specification is broad and you have paraphrased to its sharpest edge, the
scope-limiter is **`(among broad goods)`** — it tells the reader you narrowed and that the rest is
wider.

### The grouped reasoned negative

Negatives render **grouped by the ground they share** — the group heading and its parenthetical ground
are supplied by code from the typed `disposition` / `off_field_ground` / `manageable.category`, and the
member line's jurisdictions and classes are read off the record. **The shared ground is therefore stated
once, by the renderer, and your `net` must not restate it.** Eight cards each re-deriving the same
clearing argument is exactly the shape this grouping replaced.

Each member line carries **only what is its own**: the goods paraphrase and the **specific** reason this
mark is not a conflict. Where the reason genuinely repeats across the group, **three words** — *"same
ground, pharmaceuticals"* — never a re-derivation. Where it does not repeat, that difference is the
whole value of the line: say it.

A negative is a reasoned negative or it is not in the report. *"Not relevant"*, *"different field"*,
*"no overlap"* name nothing that was checked.

### Section ordering

**Verdict first**, then **what was looked for and not found**, then **what was found**. A reader who
stops after the first paragraph should have the answer; a reader who stops after the second should know
the answer's coverage.

**The driver renders this order and you do not compose it.** You hand the sections back as values —
verdict, coverage, spine, calibration, the answers to the requester's instructions — and the driver
lays the document out in the order above. Your own stage dictation names the call that takes them; this
file does not, deliberately, because it is read by more than one seat and a tool named in shared
doctrine is ordered for every reader and granted to none.

This rule stays here because it is a rule about **what the reader needs**, and knowing it is what makes
each section the right length and the right thing: a verdict written as though the reader has already
read the spine is wrong even when the driver puts it first. You do not arrange them.

**Findings group by why they matter — never by jurisdiction or class.** Jurisdiction is the one thing
about a negative a reader does not need repeated, and a class number is a filing convention, not a
reason. Group by the ground: the conflicts that drive the verdict, the ones argued apart, the ones a
coexistence covers, the ones in another field.

**The four answers** (`four_answers`, top level): strength of third-party rights · likelihood of
objection · registrability · the client's own enforceability — each `{read, token, basis, ordinals}`, as the
decisions give them: write each read and its basis, and keep its token as decided. The answers decompose the
same judgment the verdict states — they must agree with the findings and bands they cite, and they never mint a
second risk statement.

## Grounding — a register finding cites its record (#8)

A finding sourced from a register (`source_type` = `register-vendor` / `register-euipo`) MUST carry at least
one grounding `owner.registrations[]` entry with a real record URI — it is the record the conflict rests on. A
mark known only from general knowledge — a famous one-keystroke neighbour with **no** fetched register record —
is **never** emitted as a register finding (an empty/fabricated registration is rejected by the findings
contract); it travels as a typed `context_notes[]` entry (`famous-neighbour-ungrounded`), exactly as
`clearance-register/digest.md` (A1) dictates. A register finding with no grounding registration is an **orphan** —
the driver's grading tripwire flags it; the cure is to ground it in the fetched record or move it to a context
note, never to ship it ungrounded.

## The record URL, and what to write when there is none

The record-URL contract lives in `clearance-register/status-rules.md`. **The half you need is here** because
you are the seat the validator refuses, and you do not open that file.

- Where the provider publishes a per-record page, `source.resolved_link` carries the **full composed
  URL** — that provider's record base host plus the record's `uri`.
- Where it publishes none — `clarivate`, `signa` — compose nothing and cite the office register in the
  text. **And "nothing" has a spelling:**

  **`source.resolved_link` is `""`** — the empty string. NOT the `uri`, not a fragment, not another vendor's host. "Leave the `uri` as it is" means do not MODIFY the record's own `uri` field; it does NOT mean carry that path into the link field.

Carrying `/mark/<cc>/<number>` into `resolved_link` is refused by `parseFindingsJson`
(`finding_record_url_not_a_link`), and that refusal has been the only place this value was written down.
A synthesis attempt that gets it wrong costs the run the whole attempt.

## Verify-or-defer — procedure, deadlines, registry statistics

Assert a procedural route, a deadline, or a registry statistic **only with a verification basis**; never
attach time-critical urgency to a mechanism you have not verified. Both verification channels are available
to the skill — use them:

- **Procedural / process knowledge is web-checkable.** Where a route or deadline informs the read, verify it
  (freely available legal process knowledge) rather than asserting from recall. If you cannot verify it this
  run, state the **objective** ("challenge on absolute grounds") and leave the **instrument unnamed** — do
  not name a route or a deadline you have not confirmed exists, and do not invent an instrument the
  jurisdiction lacks. **In prose the limit is a fact, stated once** ("the instrument turns on local
  examination practice this run could not reach"); the referral itself is a **typed action**
  (`counsel-opinion-required`) in the `actions` register, which code renders. A prose referral —
  "(local advice needed)", "defer to local counsel" — is a prescription and never reaches a reader
  ([report-prose.md](report-prose.md) → *Fact · assessment · prescription*).
- **Registry base rates are a mechanical query.** Where a base rate informs the read (e.g. how often marks in
  this class/office register vs. refuse in a window), run the provider's date-range / status filter and report
  the counts — *give the numbers, not an adjective*.

Here you *do the verification or defer*; the report's wording follows what you verified. The
`narrative-refutation` skeptic blocks urgency asserted on an unverified mechanism.

**A time-critical deadline is an ACTION, not a footnote (#6).** When — on the SAME verify-or-defer basis above —
you confirm a conflict imposes a date the CLIENT must act on (an **opposition window**, a **statement-of-use**
deadline, a **renewal** the client must contest/file), it cannot live only inside the risk narrative where it can
be missed until it lapses. Do two things: (1) carry it as the STRUCTURED `deadline: { kind, date }` on that
finding in `findings.json` (`kind` = opposition / statement-of-use / renewal / …; `date` = the ISO date the
action is due) so the driver surfaces it as a time-critical alert; and (2) carry it as a typed action with `deadline`; code renders it time-critical.
Only attach `deadline` to a date you VERIFIED (or expressly
defer the instrument per the rule above) — never an asserted-from-recall window. A finding with a near-term
`deadline` the deliverable does not surface as an action is flagged by the driver's grading tripwire.

## Common-law source attribution — never confabulate the owner/seller

This discipline is **vertical-agnostic**: it covers ANY common-law finding's source — a game title's developer/publisher, a retail/marketplace listing's seller or brand owner (Amazon, GNC, iHerb, Walmart), a social/web brand's operator. The attribution MUST come from the extracted record, never inferred from prior-frequent names in the field. Gaming is the worked example below because that is where the failure mode was first caught; apply the same rule to a beverage marketplace seller or any other source.

For every common-law game-title finding (Steam title, Microsoft Store title, App Store title, itch.io title), the developer / publisher attribution in the narrative MUST come from the `developer_of_record` / `publisher_of_record` fields in `common-law-findings.md`.

**Do NOT confabulate.** Inferring publishers from prior-frequent gaming companies (Bandai Namco, Tencent, Capcom, etc.) is exactly the failure mode the `developer_of_record` schema exists to prevent. If the common-law worker did not extract the attribution, the field will say `not extracted` or be empty.

**When the attribution is missing:**
- Narrative: write "(developer unverified)" or "(publisher unverified)" inline, rather than guessing
- Where the attribution is missing, set `owner.name` to "Unverified" — never populate with an inferred name
- An unverified-publisher game title is an open point: carry it in the actions as the paragraph below says

The `narrative-refutation` gate (Phase 2 Step 4.7) blocks delivery if the narrative contains a named publisher / developer not traceable to `common-law-findings.md`'s extraction.

**A conflict whose proprietor cannot be identified on the record searched has no band at all.** Not a low one: the framework rates a legal read, and a legal read needs a party — who holds the right, what they have done with it, whether they would act. With the owner unknown none of that can be reasoned, so a band placed anyway is a number standing in for the work of finding out, and it reads to the client as though somebody had looked. A delivered run rated such a conflict Low as "distinguished on the mark itself" while its own off-register pass had met the title four times without ever looking it up, and the pending family behind it was found later by the reviewing lawyer. Carry it in the actions as an open item that names the identification step — who the proprietor is, and what is pleaded — and leave it out of the rated findings and out of the reasoned negatives, which are the two places a reader takes as settled.

## Registration metadata — copy, never restate

Same anti-laundering discipline as common-law attribution above, applied to **register records**: a registration fact is **copied verbatim from the fetched record, never restated from memory.** This covers the **registration number, application/serial number, filing date, registration date, expiry date, Nice classes, and live/dead status.**

For every register finding, these fields MUST come from the fetched record as captured in `register-findings.md` (the normalised record fields the register layer extracted). **Do NOT generate, paraphrase, infer, or "round" them.** Re-typing a reg number, nudging a filing year, or assuming a 10-year expiry cycle is exactly the failure the `registry-record-match` guard catches — and on a verifiable numeric field the driver will now **overwrite your value with the record's true value and log the correction**, so a restated figure is both wrong and visibly so.

**When the record does not carry a field:** mark it **`(unverified)`** inline — never fill it in. The record is the *only* permitted source for a registry identifier; if a card cites a record URI the run never fetched, its registry values are unverified by construction.

The principle is the famous-mark URI guard at the metadata level: **no registry fact without a record behind it.**

## Synthesis output

### Distil for the reviewing lawyer — read in order of what she needs

The report is written for the reviewing lawyer, and her client reads its default-visible text too: the two levels in [report-prose.md](report-prose.md). Optimise for a fast, high-trust review (the `delivery-contract.md` shape encodes the layout — set it, don't re-explain it):
- **Bottom line first** — `overall_caption` is ≤3 sentences in plain words a client reads, none over 25 words: risk level + the one finding that drives it + **the fact that conditions reliance**. **Never the recommended action** (ruled 2026-07-30 — facts, evidence, assessment, weakest point, deadlines and process facts; no mitigation advice, no disclaimers): the forward asks are typed into the `actions` register and rendered by code, and a caption restating one as an instruction is a delivery defect. No engineering register ("Composite N" / "Level C" codes from the retired scale, "axes", "Option D", query/fetch counts) — the overall risk is stated in the framework in force’s band words.
- **Open external actions promoted** — the registry/renewal/owner-identity checks are typed into the `actions` register (the report's forward-ask section is code-built from it), never buried in coverage prose. Write each one in **lawyer English**, as something a lawyer would say aloud to a client — *"Investigate whether the owner is using the mark in Germany"*, never *"test for non-use"*, and never an engine mechanism as the ask (*"rerun the owner-by-owner screen"*, *"close the script gaps by the transliteration index route"*, *"read the unread registry documents"*). Reading this run's own records is the engine's job, owed before delivery — it is never printed as something the reader must do.
- **Telemetry + debug out of the body** — run counts, axis mechanics, and any internal calibration note (e.g. an A–E framing correction) live in the run-dir / audit.

Distillation is *removal and relocation*, not added prose.

### Prose

Every line a reader sees follows the prose rules in [report-prose.md](report-prose.md), which this stage
reads. They are not restated here.

The narrative is the cross-finding read; it does not retell each finding, and it must agree with the findings it relies on.

Inconsistency between narrative and Findings sheet is a delivery failure.

### Consistency contract — one record, one composed URL, everywhere

Every owner/mark mention in the deliverable that corresponds to a **register finding** MUST resolve to the **same register record** as that finding's row in the structured deliverable — the narrative bullet, the Findings-sheet row, and any other surface all point at one record, never at divergent ones. The single shared link target is the **composed record URL** from the **record-URL contract** (see [clearance-register/status-rules.md → Record-URL contract](../clearance-register/status-rules.md#record-url-contract) and the digest's findings format): the configured provider record **base-host** + the record's `uri` (`/mark/<cc>/<number>`) path. There is **exactly one URL per record**, composed from `uri` — no separately-maintained link sets, no per-surface URL variants, and no URL drift between the narrative and the sheet. If the narrative names a register conflict, the URL behind that name is the same composed URL carried in that conflict's findings row; a mismatch is a consistency failure the `narrative-refutation` gate flags.
