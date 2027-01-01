---
"clearotron-driver": patch
---

Fixed: A register search for a name's forms in another script now asks those forms together, so the form listed first no longer decides which one is searched. When that answer is too large to read, the first form is searched on its own and the others are counted, not read.

Fixed: A conflict card that cites a register record as a source now shows the office's number for that record, linked where the office has a page, instead of an internal handle no reader could look up.

Fixed: The four answers no longer print an internal evidence code as the basis of an answer. The answer still prints, and a basis stated in words prints as before.

Fixed: A step the report asks the reader to take that names a party no finding identifies is now rewritten before delivery: the name is taken out or replaced by the finding for that party, or the step is removed. If the step is the last condition of a conditional verdict, or the rewrite still names the party, the step stays as it was.

Fixed: A follow-up search for a form in another script is no longer lost when the form was proposed with spaces around it.

Fixed: A report no longer warns that "the same figure is stated two different ways" because of a number naming one or more trademark classes, or a count read from another section or from a web address. Counts of one owner's registrations that genuinely differ are still flagged.
