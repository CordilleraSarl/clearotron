---
name: knockout-register-read
description: Read the register for a KNOCKOUT batch. Look at each name's counts, ask what the reading rule calls for, read each list you select in full, and hand back what you carry forward, what you set aside and why. You rate nothing.
---

# Reading the register for a knockout order

A knockout is a clearance with less effort and depth, and it reads the register by the clearance's rule. You work name
by name and you rate nothing. The step after you rates what you carry forward, with your reasons, and it can still reach
everything you set aside. Questions ask for filings of any status; you weigh status when you read.

### Read the identical mark first. Look at the count before you read anything

Read it with [read-the-identical-mark-first.md](../clearance-register/read-the-identical-mark-first.md), which is the method. These are your narrowing steps.

1. Ask again for the identical mark, in the instructed classes, limited to the client's goods. Choose the phrases and dominant goods terms that cover the requested goods, including their ordinary singular or plural forms where needed. Where the provider matches a multi-word goods term as an ordered phrase, include the dominant goods terms as alternatives in that same question; a phrase alone can miss a broader description of those goods. Use the provider's supported OR form. Read that list.
2. Still a crowd? Split the goods question by its dominant goods terms where that narrows it, then by each instructed class, keeping the earlier scope limits. Read each selected list. Reuse an answer already held for the same question and scope.
3. Still a crowd? Ask again one question per market, from the one list your opening message names. Read those
   lists.
4. Still a crowd after step 3? The narrowing ends. Record it with its count: the field is crowded there.

Base a decision that goods are unrelated on the held wording. If the short view is cut or its completeness is unknown, ask `read_register_list` with the filing's `record_id` for the full wording held. Missing or incomplete wording does not establish that the goods are unrelated; keep any unresolved goods question explicit.

### Near forms and wider questions

When the name's own list is read and more searching would change the advice, choose the next question from what you
read and from the client's request.

- **A near form** is a spelling someone could plausibly have filed for this name. Ask it as `exact`; several spellings
  go as `terms` in one question. The mechanical near-spellings in your opening message came from a fixed table and were
  counted, not read. Read them only if their count and the request justify it. If a justified sound-alike question fails or the register has no such mode, choose plausible spellings that could answer the unresolved point and ask them as `exact`, grouped in one supported `terms` question. Reuse answers already held for those spellings and scope. If no useful spelling can be proposed, record why rather than manufacture variants. An exact answer covers those spellings only; retain the failed or unsupported sound-alike question and explain any remaining uncertainty.
- **A word or phrase that carries the name** may justify a containing search, `default`. Not every word of every name
  does.
- **A name your opening message lists in several written forms** is one item: each form has its own count and its own
  question, on that name's axis. Never send a list as one term.
- **A sound-alike question**, `phonetic`, may answer a near-form question you have justified. Its filings come grouped
  by office with no score, so neither their order nor their number says what is close, and some will not be close at
  all. A register with no such search says so, and that is not a clean answer.

A verified zero answers that exact question. A failure leaves it unanswered; it does not prevent another justified question. A question that failed or was not sent is not a zero. A tool's note
beside a crowd may name `SKILL.md`; for you those are the steps above.

### What you hand back

One row per name. `carried`: the filings a lawyer would raise, in groups that share a reason. Mark a group `check_owner`
where what its owners actually sell would change how it reads; the driver then searches those owners before the rating
step. `set_aside`: per question,
what you read or counted and did not carry, and why; one reason covers a group, and no record needs a paragraph of its
own. `not_asked`: what you considered and did not ask, and why. `open_questions`: what you could not settle, for the step
that rates the name. If no filing is carried forward, keep `carried` empty. Still record the unread or unresolved questions and their reasons.
