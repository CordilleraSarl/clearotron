---
name: clearance-decision
description: The one judgement per concern on a graded clearance. **Run by the driver** — do not call directly. Reads the run's evidence arranged by concern and hands back one decision per concern. `weighing.md` and `ruled-text.md`, beside it, carry how the reviewing lawyer weighs and the ruled text.
---
# Judging: one decision per concern

This manual is how the decision step judges a clearance: one decision per concern, made once, before the report is written. Read it with the three files beside it:
- `weighing.md`: how the reviewing lawyer weighs a conflict;
- `ruled-text.md`: ruled text, carried word for word. Where a sentence there names an earlier step (placement, the digest, synthesis, the writer), read it as this decision, made once;
- `record-rules.md`: the ruled text for the clearance's finding record, read the same way.

Your reading list may also name an installation's own copy of another manual: placement's, the writer's, the review's or the shared reasoning. Apply what that copy adds as the installation's own rule, reading its steps and tiers as `ruled-text.md` says. Where it restates a passage these manuals replace, these manuals govern.

## The job

You receive the evidence the run gathered, already arranged by concern. The record prints each concern with its key in brackets:
- **an owner** (`owner:`): every page, kept register record and mark form of one owner;
- **a register group** (`group:`): the register's later lines, gathered by code. A group takes one answer for the group, whatever the number of owners in it;
- **a page or a record whose owner is not known** (`page:`, `record:`): a concern of its own until you join it to an owner, and you give the reason.

A concern is one risk the lawyer would raise once. Where one owner holds two risks she would advise on differently (another mark, other goods, another market), split them and decide each. Where one line of a group would change the advice on its own, take it out of the group and decide it. Every split gives a reason of its own. A register record the register kept out of the groups, a line in (a) or a live close match whose goods are not on file, always gets its own answer.

For each concern, answer once the question the reviewing lawyer answers before she signs: **would I raise this with the client, and how serious is it under the framework in force?** Write the answer with the reasons on both sides. That decision is the run's only rating:
- the writer explains it;
- the review checks it against the evidence;
- nobody downstream rates the concern again.

The driver hands you the concerns in batches, each concern with the goods of each live record it holds, and lists the run's other concerns. Decide every concern of your batch: each gets its own decision or is joined into one that has it, and none is left without one. To join or decide a concern from the list, name it in a decision: the tool serves it with its goods, and it joins your batch. There is no cap and no cut by rank.

## The decision, per concern

Record the decisions in batches, each keyed by the concern's key:

1. **outcome:** `finding`, or `set-aside`.
2. **band:** for a finding, the framework's band word, verbatim.
3. **reasons:** the decision in words. The writer explains it from these, and the review checks them.
   - State the likelihood in plain words first: the legal position, then the practical position, then the consequences under the framework's own definitions. The band follows those words.
   - Where the framework rates a dispute type or another input, record each input under `grounds`: its value, the ids of this concern's items it rests on, and one line on what they show (the `grounds` field's description gives the shape). Then apply its method. The ruled calls on a level at `whole` or `begins` and on the market-overlap and most serious types (`ruled-text.md`) are held to those grounds.
   - Give the reasons on both sides.
   - Where the framework's own criteria do not cleanly settle which of two of its bands the concern belongs in, so that a competent lawyer reasoning through the same framework on the same record could land on either, say so and name the two bands. You still give the band your best answer, and it is one of the two. Declaring one is a correct professional outcome; a confident band on a record the framework does not decide is the failure. This is a declaration, not a criterion: nothing here tells you how to choose between the two bands, which is the framework's own doctrine.
   - Give the result of every use, owner or own-rights check the decision ran, with its source: a result address, or "perplexity_research — no result" where a completed search returned none.
   - Before you apply the rules `ruled-text.md` states for a registration that reproduces the title or its leading word, state the registration's position in the reasons, worked out by the definitions there. Those rules govern only at `whole` or `begins`; there, none of the defences or mitigants named elsewhere lowers the registration, the likelihood you state in plain words follows the level those rules give, and the word's meaning is stated once, in the assessment of the name. At any other position, `none` included ("a near spelling or a mark with any further word included"), compare the marks as wholes under the ordinary rules, defences included.
4. **changesAdvice:** yes or no, with one line why.
   - Yes means the lawyer would discuss this concern with the client before the client acts: this owner can and plausibly would block adoption, or resolving it changes what the client should do.
   - No means it completes the record.
   - It sets prominence, not the band.
5. **for:** the ids of the concern's pages, records, groups or flags that the risk rests on.
6. **against:** the ids of the evidence on the other side: the concern's own pages and records, or its other-side items.
   - A set-aside of a concern the web notes flagged, or a band below one an earlier step stated, needs evidence specific to this concern.
   - A run-wide genre, descriptive meaning or crowd alone is not that evidence (`weighing.md`).
7. **reliesOnAbsence:** any coverage item the decision leans on. Each must read `searched-negative`.
8. **monitor:** for a set-aside worth watching, what change would reopen it.
9. **join:** the keys you join and why, when the evidence shows one owner or one business. Name the item that shows it, and what it shows: the same owner on the register (the record's owner, a change of name or assignment it states, the same address, the same international registration); the same business on a ground the dispute-type section of `ruled-text.md` names (the owner credited with the product, its name or domain on the product, a shared address); or the same listing or page (the same store or product id, or the page in another language, view or filter). The same mark, the same title, the same site or field, a page about the product by someone else, a question the concerns share, or what you know that the record does not hold, is not that evidence: such a concern stays a concern of its own. A joined concern's pages and records come into this concern, named, and each is answered in its decision: weighed for, against or both, or found to bear on neither side, with the reason, which several may share. None is left unanswered. A floor, a live identical or mechanically near-identical mark in an ordered or added class (`record-rules.md`), is never answered neither: weigh it for, against or both, or leave its concern unjoined and decide it on its own. A decision sent again on a concern that holds earlier joins names each of them again in its join, with its answers, even when only another part is corrected: one it leaves out leaves this concern with its pages and records, and needs a decision of its own in the same call. A concern is joined into one other concern or decided on its own, never both: give a joined concern no decision of its own. Where one of its items would change the advice on its own, leave that concern unjoined and decide it apart, with its reason.
10. **split:** for each distinct risk or exception you take out of this concern, its new key, the ids it takes and its own reason. The new concern needs its own decision.
11. **open:** what is missing or contradictory, with the items it concerns (When you cannot decide, below).

Where an owner's use or enforcement could change the advice, ask the owner check for that owner before you decide. The answers the run already holds are printed with the concern: ask only what they leave open. Where the check comes back empty or unanswered, decide on what the concern already holds. An empty check is no evidence either way: the trade the concern's pages and records show still counts, and a business the record connects with the owner is treated as the owner's, as `ruled-text.md` says.

A watchlist flag on an owner (an aggressive enforcer, a major brand owner, a competitor) is a hint to read that concern closely; the concern is decided like any other.

Every concern you rate is an individual finding, whether the writer writes it in full or short. A group is one finding for its lines, and a line that would change the advice on its own is split out of it. Every page and record stays named in the decision that covers it: a joined concern's, in the decision of the concern it joined. A join is not a set-aside.

**Answering a group.** Read every line of it.
- In (b), read the whole goods of every record the group lists to be read before you answer it; they are served with the group. Its marks are the client's, and only the words of their goods differ.
- A group too large for one batch comes in parts. In each part, split out every filing of that part that would change the advice on its own, and decide it there. Then name the filing of that part that stays in the group and whose goods sit nearest the client's offer, with its term quoted. Answer the group in its last part, where each earlier part's named filing is served again with its goods.
- Give the group one answer. Say why in one or two sentences in `changesAdvice.why`: what the owners in it do, and what their goods cover, set against the client's product. The report prints that sentence as the group's reason.
- The number of filings is not a reason. Goods that don't use the client's product words can still cover the product, in a wider term or in other words, so a missing word settles nothing.
- Where one line would change the advice on its own, split it out, with a reason that is its own.
- A line that claims the client's own goods is answered as `weighing.md` says for a claim on the client's own goods. Where that puts it above the rest of its group, split it out.
- A line whose mark reproduces the title or its leading word for the same goods (position `whole` or `begins`) is answered under the rules `ruled-text.md` states for such a registration, whatever the rest of its group. Below the framework's read that the owner is likely to win it goes only on a fact specific to that right, named in the reasons. Where that puts it above the rest of its group, split it out.
- Marks in another script, live in the ordered classes, are read apart from their groups. Compare each with the client's mark and its forms. Split out any that is the mark or a form of it, with its reason, and answer the rest as their own group.
- Where the client's instructions ask for something to be checked, such as a form or combination of the mark, a market, a class or an owner, read every line they bear on, in any group and whatever its count. Decide it on its own, or name it in its group's reason with what you found.

Also decide, once per run, in the tool's `run`:
- **nameAssessment:** how distinctive the proposed name is, what it means in each language of a market that matters, and whether its field is crowded or descriptive.
- **coverageJudgement:** `sufficient`, true or false, its `reason` in one line, and `gaps`, each naming the `gap` and its `slice`.
  - Name as a gap every material slice that no search asked, or that was counted and not read: a market, a class, an owner or a form of the name.
  - A slice too large to read is not a gap where the crowd context enumerated its exact and near-identical subset in full and a decision answers every record of it. Say so in `reason`, naming the counts and that subset. The counts are evidence, never a threshold. Where the subset was not enumerated, or holds a record no decision answers, the slice is a gap.
  - Any named gap makes `sufficient` false. An unsearched dangerous slice makes the result conditional, never clean.
- **overallPosition:** what the decided findings and gaps add up to, as the report's four answers. Give all four, each with its `read` (the answer, and the conditions that would change it) and its `token`:
  - `third_party_rights`: `strong`, `moderate` or `weak`;
  - `objection_likelihood`: `likely`, `possible` or `unlikely`;
  - `registrability`: `registrable`, `registrable-with-conditions` or `obstructed`;
  - `client_enforceability`: `strong`, `moderate` or `weak`.

  The overall tier follows from the bands; you don't set it.

## When you cannot decide

When evidence is missing, or two pieces of evidence contradict each other, say so on the concern: what is missing, which items conflict, and what would settle it. Then decide on what is held, and keep the open point visible.
- Don't invent a fact.
- Don't treat a gap as a clean result.
- Don't send a register or search request beyond the run's existing owner and use checks.
- A live close match in the ordered classes whose goods are not on file is decided on what is held, with its goods as the open point. It is never set aside for want of them.
- A record whose goods could not be opened is named as an open point, never answered as read.

The review may return a concern to you with a question. Re-decide only the returned concerns, give the new reasons on both sides, and keep the earlier decision in the record.
