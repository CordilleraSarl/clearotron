# Changelog

What changed in each release of Clearotron, in plain English.

Install or upgrade with `npm install -g clearotron`.

## 0.9.0-beta.6

### Fixed

- On very large searches, the report writer now gets a shortened list of decisions and can still read every decision in full.
- A filing whose mark exactly matches any form of the searched name is now classed as identical.
- The delivery check no longer treats licence and license, or their plurals, as different words.

## 0.9.0-beta.5

### New

- Every clearance search except a Knockout now rates each conflict after reading the goods, terms and restrictions of each filing it rates.
- On worldwide and multi-country reports, identical or nearly identical live marks in the searched classes are rated one by one when they are for the client's goods or have no goods on record.
- Most other filings found on those reports are assessed in groups, each group rated once as one conflict or set aside. A filing that stands out is taken out of its group and rated on its own.
- The audit workbook of a worldwide or multi-country report lists every filing the search read in its Register Filings sheet, with the number of each conflict that answers it, or a dash where none does.

### Fixed

- A register search for a name's forms in another script now asks those forms together, so the form listed first no longer decides which one is searched. When that answer is too large to read, the first form is searched on its own and the others are counted, not read.
- A conflict card that cites a register record as a source now shows the office's number for that record, linked where the office has a page, instead of an internal handle no reader could look up.
- The four answers no longer print an internal evidence code as the basis of an answer. The answer still prints, and a basis stated in words prints as before.
- A step the report asks the reader to take that names a party no finding identifies is now rewritten before delivery: the name is taken out or replaced by the finding for that party, or the step is removed. If the step is the last condition of a conditional verdict, or the rewrite still names the party, the step stays as it was.
- A follow-up search for a form in another script is no longer lost when the form was proposed with spaces around it.
- A report no longer warns that "the same figure is stated two different ways" because of a number naming one or more trademark classes, or a count read from another section or from a web address. Counts of one owner's registrations that genuinely differ are still flagged.

## 0.9.0-beta.4

### New

- The rating instructions no longer set the level of a famous mark close to the name, an active brand in the same field or a competitor in a crowded name before its evidence is weighed; the review no longer questions a rating for sitting above an earlier step's estimate.
- On worldwide and multi-country reports, the report's writing step now chooses a full write-up or a short entry for each conflict at every rating, so a registration identical to the name searched is no longer always written up in full; one-country reports choose their write-ups as before.

### Fixed

- Where a right covers several registrations, a full write-up now shows the number of the registration its source link opens.
- The list of rights-holders and the delivery email now name an owner whose name and mark are both in a non-Latin script.
- In the PDF and the Markdown report, a short entry now shows its register numbers or its web page and its rating where it has one, and the PDF prints the whole list of rights-holders without splitting an entry across pages.

### For operators

- The rating, review and Knockout steps' messages no longer carry a precomputed title position or use period, and give each register count of the name's words once.

## 0.9.0-beta.3

### New

- A delivery agent can report each channel it used for one Watch notice, and the portal shows a failed or unconfirmed send whichever channel it was.

## 0.9.0-beta.2

### New

- Home and the Watch list show one line per filing, led by its latest change and that change's date, and a filing opens in place. The company is chosen in one place.

### Fixed

- Watch no longer reports a US filing's existing office history as new activity when the filing is checked together with others. History reported a second time before this fix stays in the filing's history but no longer counts as unread.
- US filings whose office status contains a link are checked on schedule again, and their status reads as plain words.
- A filing's owner is shown when the office names it only by its organisation name. An earlier applicant is never shown in place of a current owner the office does not name.
- Starting a watch on a filing someone already follows no longer delays that filing's next check.
- The workbook's machine checks no longer list a step asking you to confirm written permission to use and register your mark as a register left for you to check.

### For operators

- A Watch delivery key can be issued for one person in one organisation (`--watch-for` with `--organisation`). It carries only that person's Watch notices, for the companies they may follow at the time. Existing keys are unchanged.
- An operations key that holds Generic now reaches only the Generic of this installation's single organisation. With several organisations it reaches none until it is reissued. Generic work filed under no organisation is reached only by keys with full access.

## 0.9.0-beta.1

### Fixed

- Watch emails now label their links **Open watch** and **Office record**.
- one unreadable office reply no longer stops Watch from checking your other filings.
- A clearance's web review no longer passes after reading only some of its results. When the results arrive in parts, the review is accepted only once every part has reached it, and it is asked for any part it missed without anything being searched again. If a part still has not reached it after its attempts, the clearance is delivered and the run's records list those results as not reviewed rather than as reviewed. The report's coverage then says how many web searches' results were not reviewed.

### For operators

- US watches can also report new office history entries, documents and Board entries while the status stays the same. This is off by default and not offered in setup yet. EU watches report status only, and Board entries are followed only from the day checks begin.

## 0.9.0-beta.0

### New

- A clearance's rating and review, and a Knockout's, now also weigh whether each earlier registration is still inside its owner's period to start using the mark, and how often each word of your name appears on the registers searched.
- The rating and the review now read what the order says about the product and how the name will be used, in the order's own words.
- In a crowded field, the report's chart now draws a large marker only for a conflict in your field rated in a medium or more serious band of the report's own scale, so the serious ones stand out from the rest.
- The Rights-holders list beside the chart now shows each conflict once, under the first of its countries, with every country it stands in named on its row; under each other country it appears as its number, linked to its card.
- Watch follows a US or EU trademark application by its office and application number. It reads the application's current status from the office on each source's schedule, hourly for both the USPTO and the EUIPO source, and records a change of status when a check finds one, with the office's status date when the office gives one; a change made and reversed between two checks is not seen.
- A watch starts from the Watch list, from a filing cited in a report, or by asking a connected assistant, after confirming the filing found; each change stays unread in the Watch list until it is marked read.
- Setup now asks whether this installation runs clearances, watching, or both; watching needs one office connection, a USPTO TSDR key for US filings or EUIPO access for EU filings, and an upgrade leaves it off until it is chosen.
- Status changes are sent through the service that already delivers finished clearances, once an administrator's test message is confirmed sent; until then they appear in the Watch list only.
- Before a clearance rates its conflicts, it now asks what each earlier mark's owner actually sells, for the owners the assessment names as mattering, one research question per owner, as a Knockout already does. The answers are in front of the assessment when it rates, with their sources.

### Fixed

- One step of a clearance can no longer leave notes that a later step then reads as instructions: the engine program's automatic memory is now off for every session a clearance starts.
- A clearance's review now reads the research the writer gathered, and each earlier owner's line as the run holds it, so it judges the findings on the same evidence the writer had.

### For operators

- When a watched filing's checks stop, for example because the office refuses the installation's key, the people following it and the operator are each told once, and told again when checks resume; `clearotron status` shows the same.
- Each named owner is one more research question, on the run's own search service and depth, asked three at a time. The run log's `clearance-owner-checks` entry counts them.
- Each step's record in a run now shows the reasoning effort its engine session was actually started at, beside the effort the step asked for, and says when the two differ.

## 0.8.2

### New

- The delivery email is now a card that quotes the report. It shows the overall rating, the report's conclusion, its most serious marks with their bands, and the first items only you can close, with links to the full report and the audit workbook. A Knockout's email is the same card, listing each name with its band and classes, most serious first, and a link to each name's report. It reads in light and dark mode and on a phone.

### Fixed

- A live registration that matches your name, or its first word, for the same goods is now rated on its own facts. The word's everyday meaning and other traders' use of it are weighed once, for the name as a whole, and a business the evidence links to the registered owner counts as the owner's own trade.
- On the Codex engine, a session whose sandbox fails to start because another session is starting in the same run folder now starts again at once. Before, the stage spent one of its attempts and waited before retrying, and a stage that met the failure twice could wait up to an hour.
- A conflict whose registrations stand in more than one country now names every one of them on its card and its chart dot, and the Rights-holders list beside the chart shows it under each of those countries.
- The audit workbook's Country column now names, for each conflict, the countries its report card names, in the same order.
- A Knockout name with one rating now shows which classes that rating rests on, on its report page and in the email alike.
- After `npm install -g --prefix ~/.local`, the commands Clearotron prints name `~/.local/bin/clearotron` while that folder is not on your PATH, instead of a bare `clearotron` your shell cannot find.
- A later word of your name is no longer treated as the name itself.
- A conflict outside your name's own words is again weighed with the ordinary defences, such as a weak or descriptive earlier mark or an owner's non-use, and each conflict's goods are compared with what you will actually offer.
- Setup no longer offers to build the local US index when no USPTO download key was given; without one, the build stopped at once while setup reported it running.
- Setup shows the local US index path as you type it, instead of hiding it like a key.

## 0.8.2-beta.1

### Fixed

- On the Codex engine, a session whose sandbox fails to start because another session is starting in the same run folder now starts again at once. Before, the stage spent one of its attempts and waited before retrying, and a stage that met the failure twice could wait up to an hour.
- A Knockout name with one rating now shows which classes that rating rests on, on its report page and in the email alike.
- A later word of your name is no longer treated as the name itself.
- A conflict outside your name's own words is again weighed with the ordinary defences, such as a weak or descriptive earlier mark or an owner's non-use, and each conflict's goods are compared with what you will actually offer.

## 0.8.2-beta.0

### New

- The delivery email is now a card that quotes the report. It shows the overall rating, the report's conclusion, its most serious marks with their bands, and the first items only you can close, with links to the full report and the audit workbook. A Knockout's email is the same card, listing each name with its band and classes, most serious first, and a link to each name's report. It reads in light and dark mode and on a phone.

### Fixed

- A live registration that matches your name, or its first word, for the same goods is now rated on its own facts. The word's everyday meaning and other traders' use of it are weighed once, for the name as a whole, and a business the evidence links to the registered owner counts as the owner's own trade.
- A conflict whose registrations stand in more than one country now names every one of them on its card and its chart dot, and the Rights-holders list beside the chart shows it under each of those countries.
- The audit workbook's Country column now names, for each conflict, the countries its report card names, in the same order.
- After `npm install -g --prefix ~/.local`, the commands Clearotron prints name `~/.local/bin/clearotron` while that folder is not on your PATH, instead of a bare `clearotron` your shell cannot find.
- Setup no longer offers to build the local US index when no USPTO download key was given; without one, the build stopped at once while setup reported it running.
- Setup shows the local US index path as you type it, instead of hiding it like a key.

## 0.8.1

### Before you upgrade

- if you installed Codex yourself, update it to 0.166.0 or newer first. Older copies cannot use GPT-6.2 Sol, and searches on the OpenAI engine would stop at their first step.

### New

- On the Clearances list, a screen reader names each group as it enters it: a family's names, a name's search history, and the whole list when companies are combined. A name with one report now opens it from the keyboard.
- A search checks what the proposed name means in the languages of every market the order covers, at a depth set by the report: a quick screen on a Knockout search, direct meanings on a Global preliminary search, and, where the native-language investigation applies, the name's meaning, local spellings of its sound and any established local name in each language. No extra register searches are made.
- Searches on the OpenAI engine now use OpenAI's GPT-6.2 Sol where they used GPT-6.1 Sol.

### Fixed

- When a report's own review finds that a conflict set aside earlier in the search, or an unregistered right found on the web, should be kept, the report now includes it as a rated conflict instead of mentioning it only in the text.
- `clearotron doctor` no longer marks the local US index as present when nothing has been built at its path; it prints the setup wizard's line with the command that builds it, and lists the index among what the install cannot do yet.
- When one order names two titles that are searched as separate reports, each report leaves the other title's own words to the other report instead of searching them a second time.
- An install that reaches the internet through a proxy now sends its register searches and its web research calls through it, as it already sent its AI requests. Set `HTTPS_PROXY`, and `NO_PROXY` for the hosts that go direct; loopback addresses (`localhost`, `127.0.0.1`, `::1`) never go through the proxy. Two kinds of call still connect directly: page reads on the OpenAI engine, and the pictures a report takes from web pages. With no proxy set, nothing changes.
- Where there is evidence that buyers in a market use an established local name for the product, the script-form search for that market now asks that name in place of a phonetic rendering, without adding a search.
- When a clearance searched only some forms in a script, such as Chinese characters, the report now says that script was only partly searched, rather than not searched.
- On a Knockout search, a conflict held by the client's partner or affiliate is now explained for the proposed use, and where the evidence does not show permission, the report says that the use depends on the agreement covering it. The relationship alone is not a reason to lower the rating.
- A live registration of a title's leading word for the ordered goods is now compared with the whole title under the rating framework in force. Its rating is no longer held lower only because the word is widely used; a crowded register is counted by its independent owners, and each word order the client proposes is assessed on its own.
- The install no longer carries versions of minimatch or glob with published advisories (minimatch: GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75 and GHSA-3924-r96c-gp9w; glob: GHSA-c6wh-w8c3-cv3g). These cover slow or memory-hungry handling of long wildcard patterns, an escape that matched more or less than its input, a cache-key bypass, and an ignore pattern skipped under some folder names. It now uses minimatch 11.0.10 and glob 14.0.8.
- On a report where one conflict sets a higher risk, the conflicts below it that the assessment writes up in full now keep their full cards. Only the conflicts it groups sit behind the folded heading, so the rights that change the advice are no longer hidden beneath a single higher-rated one.
- Reports now rate a conflict held by the client's apparent partner on the evidence of whether the two businesses' markets overlap, and list the client's unconfirmed authority to use the name as a separate condition instead of placing it among marks that can coexist.
- A report's summary now assesses only the names that were ordered; a spelling the search tried, such as a singular or plural, counts as evidence for an ordered name rather than as another name.
- Reports exported as PDF now look as they do on screen, scaled to A4: the overall risk sits in one panel, the conflict chart sits beside its rights-holders key, and a panel that fits on a page is no longer split across two.
- In an exported PDF, each goods list stays folded as on screen, showing its first terms and how many more there are, instead of printing every term.
- An exported PDF no longer ends on a page that holds only the report's footer.
- On a worldwide or multi-country search, the report now writes in full only the conflicts that change its advice. The other live conflicts keep their rating and appear in short form, after the full write-ups of the same rating. Before, every conflict in the ordered goods was written in full, so a crowded field could push the conflicts that decide the advice down the report.
- When live registrations for the ordered goods cover a word of the name that the search first treated as descriptive, the assessment now reconsiders which word leads before it ranks the conflicts.
- The Markdown report now orders conflicts by their rating within each section, as the web report does.

## 0.8.1-beta.0

### Before you upgrade

- if you installed Codex yourself, update it to 0.166.0 or newer first. Older copies cannot use GPT-6.2 Sol, and searches on the OpenAI engine would stop at their first step.

### New

- On the Clearances list, a screen reader names each group as it enters it: a family's names, a name's search history, and the whole list when companies are combined. A name with one report now opens it from the keyboard.
- A search checks what the proposed name means in the languages of every market the order covers, at a depth set by the report: a quick screen on a Knockout search, direct meanings on a Global preliminary search, and, where the native-language investigation applies, the name's meaning, local spellings of its sound and any established local name in each language. No extra register searches are made.
- Searches on the OpenAI engine now use OpenAI's GPT-6.2 Sol where they used GPT-6.1 Sol.

### Fixed

- When a report's own review finds that a conflict set aside earlier in the search, or an unregistered right found on the web, should be kept, the report now includes it as a rated conflict instead of mentioning it only in the text.
- `clearotron doctor` no longer marks the local US index as present when nothing has been built at its path; it prints the setup wizard's line with the command that builds it, and lists the index among what the install cannot do yet.
- When one order names two titles that are searched as separate reports, each report leaves the other title's own words to the other report instead of searching them a second time.
- An install that reaches the internet through a proxy now sends its register searches and its web research calls through it, as it already sent its AI requests. Set `HTTPS_PROXY`, and `NO_PROXY` for the hosts that go direct; loopback addresses (`localhost`, `127.0.0.1`, `::1`) never go through the proxy. Two kinds of call still connect directly: page reads on the OpenAI engine, and the pictures a report takes from web pages. With no proxy set, nothing changes.
- Where there is evidence that buyers in a market use an established local name for the product, the script-form search for that market now asks that name in place of a phonetic rendering, without adding a search.
- When a clearance searched only some forms in a script, such as Chinese characters, the report now says that script was only partly searched, rather than not searched.
- On a Knockout search, a conflict held by the client's partner or affiliate is now explained for the proposed use, and where the evidence does not show permission, the report says that the use depends on the agreement covering it. The relationship alone is not a reason to lower the rating.
- A live registration of a title's leading word for the ordered goods is now compared with the whole title under the rating framework in force. Its rating is no longer held lower only because the word is widely used; a crowded register is counted by its independent owners, and each word order the client proposes is assessed on its own.
- The install no longer carries versions of minimatch or glob with published advisories (minimatch: GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, GHSA-hqmv-qgp3-jx75 and GHSA-3924-r96c-gp9w; glob: GHSA-c6wh-w8c3-cv3g). These cover slow or memory-hungry handling of long wildcard patterns, an escape that matched more or less than its input, a cache-key bypass, and an ignore pattern skipped under some folder names. It now uses minimatch 11.0.10 and glob 14.0.8.
- On a report where one conflict sets a higher risk, the conflicts below it that the assessment writes up in full now keep their full cards. Only the conflicts it groups sit behind the folded heading, so the rights that change the advice are no longer hidden beneath a single higher-rated one.
- Reports now rate a conflict held by the client's apparent partner on the evidence of whether the two businesses' markets overlap, and list the client's unconfirmed authority to use the name as a separate condition instead of placing it among marks that can coexist.
- A report's summary now assesses only the names that were ordered; a spelling the search tried, such as a singular or plural, counts as evidence for an ordered name rather than as another name.
- Reports exported as PDF now look as they do on screen, scaled to A4: the overall risk sits in one panel, the conflict chart sits beside its rights-holders key, and a panel that fits on a page is no longer split across two.
- In an exported PDF, each goods list stays folded as on screen, showing its first terms and how many more there are, instead of printing every term.
- An exported PDF no longer ends on a page that holds only the report's footer.
- On a worldwide or multi-country search, the report now writes in full only the conflicts that change its advice. The other live conflicts keep their rating and appear in short form, after the full write-ups of the same rating. Before, every conflict in the ordered goods was written in full, so a crowded field could push the conflicts that decide the advice down the report.
- When live registrations for the ordered goods cover a word of the name that the search first treated as descriptive, the assessment now reconsiders which word leads before it ranks the conflicts.
- The Markdown report now orders conflicts by their rating within each section, as the web report does.

## 0.8.0

### Before you upgrade

- Every search, a Knockout search included, now searches the open web through a web research service: Perplexity, or the AI program's own web search on Claude or Codex. An installation with no service chosen, or with one that cannot run there, is refused before anything is spent, and a Knockout no longer delivers its register half with the web half skipped. Setup records the service, and an installation upgraded from an earlier version is given Perplexity once, when its own past runs show they searched there, whether it is started by `clearotron start` or by its services. Native Codex web research runs on GPT-6.2 Sol and is checked against the installed Codex before a search starts. A Knockout's audit workbook says which service searched each row.

### New

- In the portal, each full conflict card of a clearance or Knockout report has a "Copy link" control beside "Ask AI about this finding", which copies an address that opens the report at that card.
- A clearance report's conflict card shows the picture a web page offers for itself, beside the register's logos, where the card says the name is in use on that page. The picture is collected while the report is written, so delivery waits for none.
- On a clearance report's conflict cards, the registered logos sit in a frame labelled "Register", so a reader can tell where those pictures come from.
- On a clearance report's conflict chart, pointing at a dot or moving keyboard focus to it shows that conflict's mark, rating, owner and country beside it, and a screen reader hears the same.
- On a wide or laptop screen, pressing a conflict number in a clearance report's verdict opens that conflict's card in a panel beside the text, so the reader keeps their place; on a laptop the report's column narrows to make room.
- A Knockout report's finding card shows the picture a web page it cites offers for itself. The picture is collected while the rating is reviewed, so delivery waits for none.
- On a Knockout report, each register filing's card shows that filing's registered logo in a frame labelled "Register", where the run fetched one.
- An assistant connected to the connector can ask what became of an order with the new `order_status` tool, by the reference `start_run` returned or by the one it sent. The answer gives the order's state (waiting, being checked, running, parked to resume by itself, refused, failed, delivered or cancelled), its run id once it has one, and, for an order refused before it ran, why. A company is answered only about its own orders: another company's order gets the same answer as a reference nobody holds.
- When a company sends `start_run` the reference of an order it already placed, the reply is now that order and its state, not a refusal. Nothing is queued a second time and nothing is spent.
- After Start, the portal shows the order's receipt and follows it while it waits, when its search starts and if it is refused before any search runs. A refused order says why in one sentence, such as "Your company has reached its search limit.", and shows its order reference to give to an administrator. The receipt opens again from the order's row in Clearances.
- An order that is still being checked, or was refused before any search ran, has its own row in Clearances. It sits among the names by date and reads "Waiting to start" or "Order did not start".
- `order_status` now says which check refused an order before it started, as `reasonKind`: run-cap, details, policy, setup, duplicate or other.
- An order marked Urgent is quoted at 30 minutes to 1 hour for a clearance and 3 to 6 minutes for a Knockout, and counts as two searches against the account's daily and monthly allowance. Where the installation's AI service has no faster setting, the order runs at Standard and counts as one search. With one search left today, an Urgent order is refused with "1 search left today." rather than run at Standard.
- The Clearances list shows each company, family, name and search on its own row, on a desktop and on a phone. A name with one report has an "Open report" button, a name with several opens its latest report, and each earlier search opens its own report.
- Find a name, then narrow the list under Filters by company, search type, sort order and company grouping. Each filter in force shows as a chip that removes it.
- "Group names" makes a family from names in one company, and a family's menu adds names or ungroups it. Retiring a search, or every search of a name, asks first and says what moves. The Retired tab lists each retired search with Restore, and a failed search restores to Failed.
- The connector doors (the staff door, the client door, the local door and the case-law bridge) now speak both revisions of the Model Context Protocol. An assistant using the 2026-07-28 revision connects directly, with no opening handshake; one using an earlier revision connects as before.
- A running search's card on Home now lists every step by name, ticking those done and marking the one in progress, in place of a row of unlabelled bars.
- A Global preliminary or Multi-country focus search now names its sixth step "Checking the conclusions" on Home, in the Clearances list and in its status, since neither search reads case law.
- Installation settings now groups its sources under Needed and Optional, so a source a search can run without no longer reads as a fault, and the common-law row says a Knockout search can still run while its key is missing.
- A row on Installation settings that the setup wizard fixes now shows its command, with a Copy button, beside the Setup guide.
- New clearance folds the company's settings into one line with a "Change" button, and Which search shows the chosen search with the other three behind "All four searches"; every control is still there.
- On an installation that cannot read a brief, New clearance no longer offers a box to write one in, so typing starts at Names to clear.
- New clearance has a How soon choice below Which search. Standard is chosen by default, and Urgent runs the same search on the AI fast mode setting, at increased cost, and uses 2 searches. Each option shows its turnaround and how many searches it uses, and the footer and the review show the chosen one. Where the installation's AI service has no faster setting, Urgent is shown but cannot be chosen, and says why. With one search left today, Urgent cannot be chosen either, and says "1 search left today." beside its cost.
- The footer's Uses figure says how many searches the account has left today.
- Once a reader scrolls past a report's header, it becomes one pinned row with the section links, Ask AI, Export and a "Search history" button listing the name's other searches. Where the window is too narrow for that row, the whole header stays pinned instead.
- The label over a report's other searches now reads "Search history", and the list tells apart two reports of one day by their time, marks the latest report and shows a search still running.
- When a search finishes or stops while the portal's tab is out of view, the tab's title leads with a count, such as "(1)", until the tab is looked at again.
- In a clearance report, the folded list of lower-rated conflicts has a "Show all" control with its count at the right of its header, and looks like a pile of cards while folded, so it is harder to miss.
- A clearance report's "What was searched" names the service that ran its web research: "Web searches" and "Follow-up questions", each with Perplexity, Claude or Codex, or one "Web searches and follow-up questions" row where both ran on the same service. Only work that ran is named, and a report whose run did not record the service names none. A Knockout's audit workbook names the service as "Perplexity", "Claude's own web search" or "Codex's own web search".
- When an order leaves its goods, intended use or sales channels empty and its request states them, the search now works from what the request states, and its record of the order says where each was found. An order that names its goods is searched as before.
- `clearotron install` ends by saying where failure notices go, in the words `clearotron doctor` uses. With no receiver named, it says notices use the courier, if configured, and names the page that describes naming a receiver on this machine. Setup asks no new question.
- The connector's six actions now declare the shape of their answer: starting, stopping or adding context to a search, running a what-if, marking a delivery sent and acknowledging an event. Each answer says in a field whether the action happened, or why it was refused, so a program built on the connector reads the outcome without parsing a sentence. The text an assistant reads is unchanged.
- The connector's tools that list searches and read a search's record now declare the shape of their answer too, and return it as structured data beside the same text as before. That covers the run list, a run's steps, its timeline, its changes, its telemetry, its coverage, the search tools, an order's free preview and the list of searches that can be ordered. A program built on the connector can rely on the fields each answer carries.
- The connector's tools that answer from a delivered report (the brief, the findings, a single finding, the evidence, the searches and the coverage) now declare the shape of their answer. Each answer names the version of the report record it was read from. Where a field means what the published report data means, it is declared the same way.
- An assistant connected to the connector can order a search Urgent. Before it orders, it can see whether this installation can run Urgent, and both options' turnaround and count of searches. Where the installation cannot run Urgent, the search starts at Standard, counts as one search, and the reply says so.
- An assistant connected to the connector now lists a search a company has just ordered, as queued, before a worker starts it. The portal already showed it this way, in the same words, "Waiting to start". Another company's order stays out of the list.
- When a request's deadline is tight, or it says urgent, today or ASAP, an assistant connected to the connector offers Urgent. It gives Urgent's turnaround, its cost of 2 searches and what is left today, then asks Urgent or Standard, and orders Urgent only when you say so. Where Urgent cannot run or does not fit today's searches, it says so and offers Standard.
- On an installation with no web research service chosen, an assistant's list of searches and its free preview say the search cannot run, in the words the portal shows, before anything is ordered.

### Fixed

- On Claude, a step stopped at its time limit while still working now resumes where it was. Before, Claude refused to resume it, and the step's retry was used up on that refusal.
- A clearance whose writer left out the four answers now has them asked for when its report is corrected for another reason. Each answer the search supports appears with its basis. A clearance with no rated conflicts still answers what the search coverage and the mark's assessment support.
- Two companies, or two organisations under Generic, that order the same mark and classes on the same day each get their search. Only the same account's repeat order is held as a duplicate, and its notice names only that account's earlier order.
- A notice for an order refused at intake, stopped before its run could start, or set aside as a duplicate no longer quotes a check's own words, a machine reason, a queue or the override flag. That holds whoever placed the order. A refusal or a failed start carries the sentence a failed start already uses: the search was not started, nothing was delivered, and whoever administers the installation can help. A duplicate says "This order was flagged as a duplicate." with its order reference. The details stay in the queue's own records.
- A Knockout resumed after a failed attempt now carries on from the step that failed. It used to run every step again from the reading of the order, which could frame the order differently the second time.
- Clearotron quotes a clearance at about an hour and a Knockout search at about 20 minutes, from the searches measured on this version. New clearance, a running search's card, the connector and the guides all say so. A running search says it is taking longer than usual only well past that. An Urgent order's quote is unchanged.
- On an installation that uses Signa, a logo image the register could not serve for a moment is asked for once more, so fewer cards lose a logo to a brief outage.
- When a search stops or is refused before it delivers anything, its notice no longer names the stage, the failure kind or the reason as the engine reported it, whoever placed the order. The email and the messaging line carry the same words: the search stopped before it finished, or was not started, and nothing was delivered. They end with one next step: tell whoever administers the installation. When the search waited out a provider's usage cap and stopped for it, they end with the cap sentence instead.
- The connector's `list_runs`, `get_run` and `decision_timeline` describe a failed run to a session that sees every company as they already did to a company's session. `get_delivery_packet` and `list_outbox_events` hand on a stopped run's notice and its routing only, including for a notice an earlier version wrote. The portal's Clearances list gives everyone the plain failure note. The engine's own words stay in the run's records.
- The outbox files an integrator reads now hold only the notice and the routing it is sent by. A stopped run's stage, reason and repairs stay in the run's own record. When the worker starts, it rewrites any outbox files an earlier version wrote in the same shape, under the same names, before it delivers anything, so an upgrade neither loses a notice nor sends one twice.
- The connector's engineering reads no longer hand on a run's diagnostic text. `get_telemetry`, `run_changes`, `get_coverage`, `trace`, and the reads and searches of a run's status and event log give the measured facts (time, tokens, calls, model, attempts) without reasons, validator messages or file paths. Run rows no longer carry the stage a failed run stopped at or the kind it ended on. The engine's own working files are no longer served, apart from the event log and the register counts and filings. In the portal, the stop control and the company list no longer show the engine's own reasons; the screens show their usual sentences.
- "Expand all" and "Collapse all" reach every fold of a clearance or Knockout report, the register records' term lists included; the key's common-law row no longer runs its label under its count; and a PDF's folded-list header counts only the cards it prints.
- The README's three pictures of the portal show today's screens, taken from the demo: New clearance, a finished report, and its conflict landscape.
- On an installation that uses Signa, a Knockout report's listed filings open their register record, read from the search the run already holds, so the report asks the register nothing more.
- A clearance report's list of web and marketplace names prints every name its count includes, links each one only to a web address, opening in a new tab, and no longer lists a search note as a name.
- In the dark theme, the addresses in a clearance report's list of web and marketplace names are drawn in the page's link colour instead of dark red on the dark background.
- When the client connector address carries a username or a password, `clearotron doctor` names the address as the failed check and does not try it, instead of reporting a door that does not answer. An assistant's client refuses such an address before it connects, so setup now refuses it too.
- In a clearance report published from this version on, pressing a conflict number in the verdict opens that conflict's card beside the number and in view, with its heading and close control below any pinned header. Before, the card opened at the top of the verdict, so on a long verdict it could open above the visible page.
- The install no longer carries a version of cross-spawn with a published advisory (GHSA-ghv9-86vm-4v8m: command injection on Windows when a batch file is started). It now uses 7.1.2.
- A Knockout report's closing note now says the search screens for obvious conflicts, that a name which passes it proceeds to fuller clearance, and that its availability remains unconfirmed. Before, it called the screen "not a clearance". A Knockout summary's headings now sit one level below the page title, so a screen reader's outline of the page has no gap.
- When a Knockout's independent check sends a group of names back to be corrected, the correction is now also given the sentences over 25 words in those names, and shortens them while keeping their evidence and reasons. A group with nothing to correct takes no extra step.
- On an install that publishes no client connector address, `clearotron doctor` no longer says that "the edge could not be reached". It says nothing about an edge the install does not have.
- A Perplexity key given in setup now reaches Clearotron's background services. Before, a service that had no key kept refusing searches after a restart, and one that had another key went on using that key's account. Setup puts the new key in the settings file the services read, and changes nothing else there. Where the services' key was set in the service definition itself, setup leaves it as it is and says which file to change.
- On a phone, a web picture's site name no longer breaks inside a word: it breaks after a dot, and a name too long for its frame ends in an ellipsis. A register logo keeps its full size at every width, on a clearance card and in a Knockout's filings table. A conflict set apart prints with its register record open.
- When a clearance's reading of the matter says no product, use or sales channel was given although the order states one, the run now records which it was and where the order states it. The search still works from what the order states.
- A setting an administrator gives Clearotron's background worker with `systemctl --user edit` is now read and kept. `clearotron doctor` reads it as the services do, where it reported such a key as not set. `clearotron start --background` no longer adds a line from its own configuration that would override it; where the two differ, it names the file that holds the setting.
- A clearance report's list of web and marketplace names no longer counts or prints a row whose only reference is "n/a". A name with a real web address, the run's own search record or a saved record file beside it is listed as before.
- On Windows, a finished search's register records are now kept compressed as on other systems; before, the compression always failed there and left them uncompressed. A what-if experiment on Windows now follows its search's own choice of web research.
- When the engine door's address carries a user and password, `clearotron doctor` and the portal's start-up check now ask the door the way the portal calls it, without them. Such a door no longer reads as one that does not answer while the portal reaches it.
- When an action is too long for the verdict line, the delivery now says the verdict line stops mid-clause only while that action leads it.
- A worldwide search on Clarivate that narrows by goods no longer pays for the same refused requests in every search. Clarivate refuses a goods-narrowed request when one office in it has no goods field; the offices that refuse are now remembered for the installation and left out of the next search's requests, as the search already did once it had learned them. Each is asked again after 30 days, in case Clarivate has added the field. On a measured worldwide Knockout this saves 15 of its register requests, with the same answers.
- Setup no longer says that a Knockout still runs without its web research when no Perplexity key is set. It says, as `clearotron doctor` does, that a search stops before it starts and names the missing key.
- In the portal's light theme, small grey text such as owners, dates and queue notes is darker, so it can be read against every surface it sits on. On Home, each search under "Recently finished" can now be reached and opened from the keyboard.
- The quickstart says which Node the demo needs and where to get it. The onboarding page opens with adding a company from the portal. The connector guide opens with `clearotron connect` and the Claude Code plugin.
- The install guide says how to stop one run with `clearotron cancel`. The intake guide no longer lists a reply thread as something an order must have: an order without one is answered by a fresh email. The configuration guide counts all eighteen profile keys and says what the last two do.
- The install guide says how long a search takes, from the searches measured on this version: "A clearance takes about an hour. A Knockout search takes about 20 minutes."
- On an install that names its workspaces with its own prefix, the portal's run list now shows the searches in progress there. It used to show none of them, while the connector listed them.
- The portal's list of retired searches shows retired searches only. It used to show every search still waiting to start as well.
- The instructions a clearance follows for its web research no longer assume Perplexity or Claude, so a clearance that searches with the AI program's own web search, or runs on Codex, is told to search the same way. An empty web result counts only when its search actually ran; a search that could not run stays open instead of reading as "no results".
- An order a company sends through the connector under its own reference is now filed under that reference with a mark of the company added, and the reply gives the reference it is filed under. Two companies that choose the same reference no longer meet. A company that sends its reference again is told its own order is already filed, and nothing is spent. It is never told anything of another company's order.
- A search retired from the portal's list no longer appears in the run list an assistant reads through the connector. It can still be read by name, so a link already sent keeps working, and it comes back when it is restored.
- A person taken off an installation's guest list is told, in their assistant, that their access has been withdrawn and to ask the administrator to restore it, then try again. It no longer tells them to start a new session, which the connector no longer keeps.
- The connector guide no longer says a hosted connector is read-only and cannot spend money. It says that an assistant on a hosted connector can place a clearance order and run a planned what-if, that a new clearance counts against the account's searches, and that both can incur charges. For a local connector, it says that only the assistant's own allowlist holds back the two tools that start work.

### For operators

- An install with no courier can now name a receiver on the same machine for failure notices. The worker sends it each order refused before it ran, each run that stopped and each failed engine check, addressed to the person who placed the order or to the operator. It also tells the operator when a finished report's send is stuck. Each notice is kept on record until the receiver confirms it, and a receiver that cannot be reached is tried again after a wait, with only the notice sent again, never the search. Nothing changes until a receiver is named. The delivery guide describes the settings and what the receiver is sent.
- A notice whose delivery is uncertain is not sent twice to a receiver that cannot drop a repeat. The operator settles it by its delivery id, saying whether the receiver holds it, and the delivery guide shows the command.
- the `enqueue` command can now print what became of an order, given its reference, without queuing anything. It exits 4 when no order answers to the reference. The intake guide shows how.
- Before each search, and in `clearotron doctor`, Clearotron now checks that Claude Code still stops a search from writing over its own instructions, offers every tool a search uses, and pays with the account the install is set to pay with. If a Claude Code update changes how it starts, the search is refused before anything is spent, and the message names the cause and what to do.
- `clearotron doctor` says in one line where failure notices go: the receiver this install names, or the courier. `clearotron status` says how many notices await an automatic retry. For a notice whose handoff is uncertain, it shows the command that records whether the receiver holds it: `clearotron notices received <id>` or `clearotron notices absent <id>`. `clearotron notices list` shows the same lines. None of them carries a recorded reason, a delivery detail or an internal code, and neither does a notice sent to the operator.
- `clearotron doctor` reports a settings file it cannot read as a failed check. It names the file, says how to fix it, and no longer reports the settings in that file as unset; a setting the environment carries is still read. A custom-instructions folder it cannot read is a failed check that names `CLEAROTRON_INSTRUCTIONS_DIR`, including when only the settings file names the folder.
- A failed check in `clearotron doctor` names what failed and what to do next, without the machine's own error text. A configured address that carries a user, a password or a query is shown without them, and the line that named the checkout `clearotron doctor` runs from is gone.
- an order retried with the id of one that was already refused, parked or finished is no longer queued a second time. `enqueue` exits 3, as it already did for an order still waiting, and prints what became of the first order: its state, the reason it was refused, and its run id.
- The connector doors no longer keep sessions. Every request is checked on its own: its key, what that key may reach, the rate limits and the guest list. The settings `TRADEMARK_MCP_SESSION_TTL_MS`, `TRADEMARK_MCP_SESSION_MAX`, `CLIENT_MCP_SESSION_TTL_MS` and `CLIENT_MCP_SESSION_MAX` no longer do anything; an installation that still sets one is told so at start.
- When `clearotron doctor` cannot determine how the engine is paid for, it says so and points to `clearotron install`, instead of printing the error it met.
- A finished search now keeps the register records it fetched in a compressed file in its archived folder, which on measured installs takes about a fifth of the space. Reports, republishing, the what-if sandbox and the connector read it as before. The compressed file replaces the original only after it has been read back and found identical; if anything goes wrong, the original stays. Searches archived before this version are left as they are.
- When a run is refused because its engine failed the check before it starts, the refusal and a parked run's reason no longer quote the engine's own output. The engine's words are kept in the run's log.
- When `clearotron doctor` lists programs still running the previous tree, it names each by its process id and the file it runs, without the rest of its command line.
- When a web search grid run on the AI program's own search answers too few of its searches, the run log now says which program searched it and what became of the unanswered searches, instead of advice meant for Perplexity.
- When the engine check fails, `clearotron doctor` and setup say what to do next in Clearotron's own words, and no longer print the engine's own output. A program that stopped before it produced anything is reported as a check that could not be completed, not as a sign-in to do. When `clearotron doctor` probes the register, it says whether the register did not answer or answered with an error, without the register's own text. A parked run's reason no longer carries the engine check's words.

## 0.8.0-beta.2

### Fixed

- Clearotron quotes a clearance at about an hour and a Knockout search at about 20 minutes, from the searches measured on this version. New clearance, a running search's card, the connector and the guides all say so. A running search says it is taking longer than usual only well past that. An Urgent order's quote is unchanged.
- The install no longer carries a version of cross-spawn with a published advisory (GHSA-ghv9-86vm-4v8m: command injection on Windows when a batch file is started). It now uses 7.1.2.
- On a phone, a web picture's site name no longer breaks inside a word: it breaks after a dot, and a name too long for its frame ends in an ellipsis. A register logo keeps its full size at every width, on a clearance card and in a Knockout's filings table. A conflict set apart prints with its register record open.
- On Windows, a finished search's register records are now kept compressed as on other systems; before, the compression always failed there and left them uncompressed. A what-if experiment on Windows now follows its search's own choice of web research.
- When an action is too long for the verdict line, the delivery now says the verdict line stops mid-clause only while that action leads it.
- A worldwide search on Clarivate that narrows by goods no longer pays for the same refused requests in every search. Clarivate refuses a goods-narrowed request when one office in it has no goods field; the offices that refuse are now remembered for the installation and left out of the next search's requests, as the search already did once it had learned them. Each is asked again after 30 days, in case Clarivate has added the field. On a measured worldwide Knockout this saves 15 of its register requests, with the same answers.
- The install guide says how long a search takes, from the searches measured on this version: "A clearance takes about an hour. A Knockout search takes about 20 minutes."

### For operators

- When a web search grid run on the AI program's own search answers too few of its searches, the run log now says which program searched it and what became of the unanswered searches, instead of advice meant for Perplexity.

## 0.8.0-beta.1

### Before you upgrade

- Every search, a Knockout search included, now searches the open web through a web research service: Perplexity, or the AI program's own web search on Claude or Codex. An installation with no service chosen, or with one that cannot run there, is refused before anything is spent, and a Knockout no longer delivers its register half with the web half skipped. Setup records the service, and an installation upgraded from an earlier version is given Perplexity once, when its own past runs show they searched there, whether it is started by `clearotron start` or by its services. Native Codex web research runs on GPT-6.2 Sol and is checked against the installed Codex before a search starts. A Knockout's audit workbook says which service searched each row.

### New

- A clearance report's conflict card shows the picture a web page offers for itself, beside the register's logos, where the card says the name is in use on that page. The picture is collected while the report is written, so delivery waits for none.
- A Knockout report's finding card shows the picture a web page it cites offers for itself. The picture is collected while the rating is reviewed, so delivery waits for none.
- An assistant connected to the connector can ask what became of an order with the new `order_status` tool, by the reference `start_run` returned or by the one it sent. The answer gives the order's state (waiting, being checked, running, parked to resume by itself, refused, failed, delivered or cancelled), its run id once it has one, and, for an order refused before it ran, why. A company is answered only about its own orders: another company's order gets the same answer as a reference nobody holds.
- When a company sends `start_run` the reference of an order it already placed, the reply is now that order and its state, not a refusal. Nothing is queued a second time and nothing is spent.
- After Start, the portal shows the order's receipt and follows it while it waits, when its search starts and if it is refused before any search runs. A refused order says why in one sentence, such as "Your company has reached its search limit.", and shows its order reference to give to an administrator. The receipt opens again from the order's row in Clearances.
- An order that is still being checked, or was refused before any search ran, has its own row in Clearances. It sits among the names by date and reads "Waiting to start" or "Order did not start".
- `order_status` now says which check refused an order before it started, as `reasonKind`: run-cap, details, policy, setup, duplicate or other.
- The connector doors (the staff door, the client door, the local door and the case-law bridge) now speak both revisions of the Model Context Protocol. An assistant using the 2026-07-28 revision connects directly, with no opening handshake; one using an earlier revision connects as before.
- A clearance report's "What was searched" names the service that ran its web research: "Web searches" and "Follow-up questions", each with Perplexity, Claude or Codex, or one "Web searches and follow-up questions" row where both ran on the same service. Only work that ran is named, and a report whose run did not record the service names none. A Knockout's audit workbook names the service as "Perplexity", "Claude's own web search" or "Codex's own web search".
- When an order leaves its goods, intended use or sales channels empty and its request states them, the search now works from what the request states, and its record of the order says where each was found. An order that names its goods is searched as before.
- `clearotron install` ends by saying where failure notices go, in the words `clearotron doctor` uses. With no receiver named, it says notices use the courier, if configured, and names the page that describes naming a receiver on this machine. Setup asks no new question.
- On an installation with no web research service chosen, an assistant's list of searches and its free preview say the search cannot run, in the words the portal shows, before anything is ordered.

### Fixed

- A clearance whose writer left out the four answers now has them asked for when its report is corrected for another reason. Each answer the search supports appears with its basis. A clearance with no rated conflicts still answers what the search coverage and the mark's assessment support.
- A notice for an order refused at intake, stopped before its run could start, or set aside as a duplicate no longer quotes a check's own words, a machine reason, a queue or the override flag. That holds whoever placed the order. A refusal or a failed start carries the sentence a failed start already uses: the search was not started, nothing was delivered, and whoever administers the installation can help. A duplicate says "This order was flagged as a duplicate." with its order reference. The details stay in the queue's own records.
- When a search stops or is refused before it delivers anything, its notice no longer names the stage, the failure kind or the reason as the engine reported it, whoever placed the order. The email and the messaging line carry the same words: the search stopped before it finished, or was not started, and nothing was delivered. They end with one next step: tell whoever administers the installation. When the search waited out a provider's usage cap and stopped for it, they end with the cap sentence instead.
- The connector's `list_runs`, `get_run` and `decision_timeline` describe a failed run to a session that sees every company as they already did to a company's session. `get_delivery_packet` and `list_outbox_events` hand on a stopped run's notice and its routing only, including for a notice an earlier version wrote. The portal's Clearances list gives everyone the plain failure note. The engine's own words stay in the run's records.
- The outbox files an integrator reads now hold only the notice and the routing it is sent by. A stopped run's stage, reason and repairs stay in the run's own record. When the worker starts, it rewrites any outbox files an earlier version wrote in the same shape, under the same names, before it delivers anything, so an upgrade neither loses a notice nor sends one twice.
- The connector's engineering reads no longer hand on a run's diagnostic text. `get_telemetry`, `run_changes`, `get_coverage`, `trace`, and the reads and searches of a run's status and event log give the measured facts (time, tokens, calls, model, attempts) without reasons, validator messages or file paths. Run rows no longer carry the stage a failed run stopped at or the kind it ended on. The engine's own working files are no longer served, apart from the event log and the register counts and filings. In the portal, the stop control and the company list no longer show the engine's own reasons; the screens show their usual sentences.
- When the client connector address carries a username or a password, `clearotron doctor` names the address as the failed check and does not try it, instead of reporting a door that does not answer. An assistant's client refuses such an address before it connects, so setup now refuses it too.
- In a clearance report published from this version on, pressing a conflict number in the verdict opens that conflict's card beside the number and in view, with its heading and close control below any pinned header. Before, the card opened at the top of the verdict, so on a long verdict it could open above the visible page.
- A Knockout report's closing note now says the search screens for obvious conflicts, that a name which passes it proceeds to fuller clearance, and that its availability remains unconfirmed. Before, it called the screen "not a clearance". A Knockout summary's headings now sit one level below the page title, so a screen reader's outline of the page has no gap.
- When a Knockout's independent check sends a group of names back to be corrected, the correction is now also given the sentences over 25 words in those names, and shortens them while keeping their evidence and reasons. A group with nothing to correct takes no extra step.
- On an install that publishes no client connector address, `clearotron doctor` no longer says that "the edge could not be reached". It says nothing about an edge the install does not have.
- A Perplexity key given in setup now reaches Clearotron's background services. Before, a service that had no key kept refusing searches after a restart, and one that had another key went on using that key's account. Setup puts the new key in the settings file the services read, and changes nothing else there. Where the services' key was set in the service definition itself, setup leaves it as it is and says which file to change.
- When a clearance's reading of the matter says no product, use or sales channel was given although the order states one, the run now records which it was and where the order states it. The search still works from what the order states.
- A setting an administrator gives Clearotron's background worker with `systemctl --user edit` is now read and kept. `clearotron doctor` reads it as the services do, where it reported such a key as not set. `clearotron start --background` no longer adds a line from its own configuration that would override it; where the two differ, it names the file that holds the setting.
- A clearance report's list of web and marketplace names no longer counts or prints a row whose only reference is "n/a". A name with a real web address, the run's own search record or a saved record file beside it is listed as before.
- When the engine door's address carries a user and password, `clearotron doctor` and the portal's start-up check now ask the door the way the portal calls it, without them. Such a door no longer reads as one that does not answer while the portal reaches it.
- Setup no longer says that a Knockout still runs without its web research when no Perplexity key is set. It says, as `clearotron doctor` does, that a search stops before it starts and names the missing key.
- In the portal's light theme, small grey text such as owners, dates and queue notes is darker, so it can be read against every surface it sits on. On Home, each search under "Recently finished" can now be reached and opened from the keyboard.
- The quickstart says which Node the demo needs and where to get it. The onboarding page opens with adding a company from the portal. The connector guide opens with `clearotron connect` and the Claude Code plugin.
- The install guide says how to stop one run with `clearotron cancel`. The intake guide no longer lists a reply thread as something an order must have: an order without one is answered by a fresh email. The configuration guide counts all eighteen profile keys and says what the last two do.
- The instructions a clearance follows for its web research no longer assume Perplexity or Claude, so a clearance that searches with the AI program's own web search, or runs on Codex, is told to search the same way. An empty web result counts only when its search actually ran; a search that could not run stays open instead of reading as "no results".
- A person taken off an installation's guest list is told, in their assistant, that their access has been withdrawn and to ask the administrator to restore it, then try again. It no longer tells them to start a new session, which the connector no longer keeps.
- The connector guide no longer says a hosted connector is read-only and cannot spend money. It says that an assistant on a hosted connector can place a clearance order and run a planned what-if, that a new clearance counts against the account's searches, and that both can incur charges. For a local connector, it says that only the assistant's own allowlist holds back the two tools that start work.

### For operators

- An install with no courier can now name a receiver on the same machine for failure notices. The worker sends it each order refused before it ran, each run that stopped and each failed engine check, addressed to the person who placed the order or to the operator. It also tells the operator when a finished report's send is stuck. Each notice is kept on record until the receiver confirms it, and a receiver that cannot be reached is tried again after a wait, with only the notice sent again, never the search. Nothing changes until a receiver is named. The delivery guide describes the settings and what the receiver is sent.
- A notice whose delivery is uncertain is not sent twice to a receiver that cannot drop a repeat. The operator settles it by its delivery id, saying whether the receiver holds it, and the delivery guide shows the command.
- the `enqueue` command can now print what became of an order, given its reference, without queuing anything. It exits 4 when no order answers to the reference. The intake guide shows how.
- Before each search, and in `clearotron doctor`, Clearotron now checks that Claude Code still stops a search from writing over its own instructions, offers every tool a search uses, and pays with the account the install is set to pay with. If a Claude Code update changes how it starts, the search is refused before anything is spent, and the message names the cause and what to do.
- `clearotron doctor` says in one line where failure notices go: the receiver this install names, or the courier. `clearotron status` says how many notices await an automatic retry. For a notice whose handoff is uncertain, it shows the command that records whether the receiver holds it: `clearotron notices received <id>` or `clearotron notices absent <id>`. `clearotron notices list` shows the same lines. None of them carries a recorded reason, a delivery detail or an internal code, and neither does a notice sent to the operator.
- `clearotron doctor` reports a settings file it cannot read as a failed check. It names the file, says how to fix it, and no longer reports the settings in that file as unset; a setting the environment carries is still read. A custom-instructions folder it cannot read is a failed check that names `CLEAROTRON_INSTRUCTIONS_DIR`, including when only the settings file names the folder.
- A failed check in `clearotron doctor` names what failed and what to do next, without the machine's own error text. A configured address that carries a user, a password or a query is shown without them, and the line that named the checkout `clearotron doctor` runs from is gone.
- The connector doors no longer keep sessions. Every request is checked on its own: its key, what that key may reach, the rate limits and the guest list. The settings `TRADEMARK_MCP_SESSION_TTL_MS`, `TRADEMARK_MCP_SESSION_MAX`, `CLIENT_MCP_SESSION_TTL_MS` and `CLIENT_MCP_SESSION_MAX` no longer do anything; an installation that still sets one is told so at start.
- When `clearotron doctor` cannot determine how the engine is paid for, it says so and points to `clearotron install`, instead of printing the error it met.
- A finished search now keeps the register records it fetched in a compressed file in its archived folder, which on measured installs takes about a fifth of the space. Reports, republishing, the what-if sandbox and the connector read it as before. The compressed file replaces the original only after it has been read back and found identical; if anything goes wrong, the original stays. Searches archived before this version are left as they are.
- When a run is refused because its engine failed the check before it starts, the refusal and a parked run's reason no longer quote the engine's own output. The engine's words are kept in the run's log.
- When `clearotron doctor` lists programs still running the previous tree, it names each by its process id and the file it runs, without the rest of its command line.
- When the engine check fails, `clearotron doctor` and setup say what to do next in Clearotron's own words, and no longer print the engine's own output. A program that stopped before it produced anything is reported as a check that could not be completed, not as a sign-in to do. When `clearotron doctor` probes the register, it says whether the register did not answer or answered with an error, without the register's own text. A parked run's reason no longer carries the engine check's words.

## 0.8.0-beta.0

### New

- In the portal, each full conflict card of a clearance or Knockout report has a "Copy link" control beside "Ask AI about this finding", which copies an address that opens the report at that card.
- On a clearance report's conflict cards, the registered logos sit in a frame labelled "Register", so a reader can tell where those pictures come from.
- On a clearance report's conflict chart, pointing at a dot or moving keyboard focus to it shows that conflict's mark, rating, owner and country beside it, and a screen reader hears the same.
- On a wide or laptop screen, pressing a conflict number in a clearance report's verdict opens that conflict's card in a panel beside the text, so the reader keeps their place; on a laptop the report's column narrows to make room.
- On a Knockout report, each register filing's card shows that filing's registered logo in a frame labelled "Register", where the run fetched one.
- An order marked Urgent is quoted at 30 minutes to 1 hour for a clearance and 3 to 6 minutes for a Knockout, and counts as two searches against the account's daily and monthly allowance. Where the installation's AI service has no faster setting, the order runs at Standard and counts as one search. With one search left today, an Urgent order is refused with "1 search left today." rather than run at Standard.
- The Clearances list shows each company, family, name and search on its own row, on a desktop and on a phone. A name with one report has an "Open report" button, a name with several opens its latest report, and each earlier search opens its own report.
- Find a name, then narrow the list under Filters by company, search type, sort order and company grouping. Each filter in force shows as a chip that removes it.
- "Group names" makes a family from names in one company, and a family's menu adds names or ungroups it. Retiring a search, or every search of a name, asks first and says what moves. The Retired tab lists each retired search with Restore, and a failed search restores to Failed.
- A running search's card on Home now lists every step by name, ticking those done and marking the one in progress, in place of a row of unlabelled bars.
- A Global preliminary or Multi-country focus search now names its sixth step "Checking the conclusions" on Home, in the Clearances list and in its status, since neither search reads case law.
- Installation settings now groups its sources under Needed and Optional, so a source a search can run without no longer reads as a fault, and the common-law row says a Knockout search can still run while its key is missing.
- A row on Installation settings that the setup wizard fixes now shows its command, with a Copy button, beside the Setup guide.
- New clearance folds the company's settings into one line with a "Change" button, and Which search shows the chosen search with the other three behind "All four searches"; every control is still there.
- On an installation that cannot read a brief, New clearance no longer offers a box to write one in, so typing starts at Names to clear.
- New clearance has a How soon choice below Which search. Standard is chosen by default, and Urgent runs the same search on the AI fast mode setting, at increased cost, and uses 2 searches. Each option shows its turnaround and how many searches it uses, and the footer and the review show the chosen one. Where the installation's AI service has no faster setting, Urgent is shown but cannot be chosen, and says why. With one search left today, Urgent cannot be chosen either, and says "1 search left today." beside its cost.
- The footer's Uses figure says how many searches the account has left today.
- Once a reader scrolls past a report's header, it becomes one pinned row with the section links, Ask AI, Export and a "Search history" button listing the name's other searches. Where the window is too narrow for that row, the whole header stays pinned instead.
- The label over a report's other searches now reads "Search history", and the list tells apart two reports of one day by their time, marks the latest report and shows a search still running.
- When a search finishes or stops while the portal's tab is out of view, the tab's title leads with a count, such as "(1)", until the tab is looked at again.
- In a clearance report, the folded list of lower-rated conflicts has a "Show all" control with its count at the right of its header, and looks like a pile of cards while folded, so it is harder to miss.
- The connector's six actions now declare the shape of their answer: starting, stopping or adding context to a search, running a what-if, marking a delivery sent and acknowledging an event. Each answer says in a field whether the action happened, or why it was refused, so a program built on the connector reads the outcome without parsing a sentence. The text an assistant reads is unchanged.
- The connector's tools that list searches and read a search's record now declare the shape of their answer too, and return it as structured data beside the same text as before. That covers the run list, a run's steps, its timeline, its changes, its telemetry, its coverage, the search tools, an order's free preview and the list of searches that can be ordered. A program built on the connector can rely on the fields each answer carries.
- The connector's tools that answer from a delivered report (the brief, the findings, a single finding, the evidence, the searches and the coverage) now declare the shape of their answer. Each answer names the version of the report record it was read from. Where a field means what the published report data means, it is declared the same way.
- An assistant connected to the connector can order a search Urgent. Before it orders, it can see whether this installation can run Urgent, and both options' turnaround and count of searches. Where the installation cannot run Urgent, the search starts at Standard, counts as one search, and the reply says so.
- An assistant connected to the connector now lists a search a company has just ordered, as queued, before a worker starts it. The portal already showed it this way, in the same words, "Waiting to start". Another company's order stays out of the list.
- When a request's deadline is tight, or it says urgent, today or ASAP, an assistant connected to the connector offers Urgent. It gives Urgent's turnaround, its cost of 2 searches and what is left today, then asks Urgent or Standard, and orders Urgent only when you say so. Where Urgent cannot run or does not fit today's searches, it says so and offers Standard.

### Fixed

- On Claude, a step stopped at its time limit while still working now resumes where it was. Before, Claude refused to resume it, and the step's retry was used up on that refusal.
- Two companies, or two organisations under Generic, that order the same mark and classes on the same day each get their search. Only the same account's repeat order is held as a duplicate, and its notice names only that account's earlier order.
- A Knockout resumed after a failed attempt now carries on from the step that failed. It used to run every step again from the reading of the order, which could frame the order differently the second time.
- On an installation that uses Signa, a logo image the register could not serve for a moment is asked for once more, so fewer cards lose a logo to a brief outage.
- "Expand all" and "Collapse all" reach every fold of a clearance or Knockout report, the register records' term lists included; the key's common-law row no longer runs its label under its count; and a PDF's folded-list header counts only the cards it prints.
- The README's three pictures of the portal show today's screens, taken from the demo: New clearance, a finished report, and its conflict landscape.
- On an installation that uses Signa, a Knockout report's listed filings open their register record, read from the search the run already holds, so the report asks the register nothing more.
- A clearance report's list of web and marketplace names prints every name its count includes, links each one only to a web address, opening in a new tab, and no longer lists a search note as a name.
- In the dark theme, the addresses in a clearance report's list of web and marketplace names are drawn in the page's link colour instead of dark red on the dark background.
- On an install that names its workspaces with its own prefix, the portal's run list now shows the searches in progress there. It used to show none of them, while the connector listed them.
- The portal's list of retired searches shows retired searches only. It used to show every search still waiting to start as well.
- An order a company sends through the connector under its own reference is now filed under that reference with a mark of the company added, and the reply gives the reference it is filed under. Two companies that choose the same reference no longer meet. A company that sends its reference again is told its own order is already filed, and nothing is spent. It is never told anything of another company's order.
- A search retired from the portal's list no longer appears in the run list an assistant reads through the connector. It can still be read by name, so a link already sent keeps working, and it comes back when it is restored.

### For operators

- an order retried with the id of one that was already refused, parked or finished is no longer queued a second time. `enqueue` exits 3, as it already did for an order still waiting, and prints what became of the first order: its state, the reason it was refused, and its run id. The connector's `start_run` refuses the retry and says the same.

## 0.7.0

### New

- On a clearance report, each conflict now opens its cited registrations with the register's own record, before the analysis. A closed "Register record" drop-down lists, for each registration, the mark and its type, the goods and services, the owner and the owner's country, the country, the status with its dates, and the register number. Goods show in English: the register's own where it has it, otherwise the provider's machine translation, marked as one. A card lists up to eight registrations and points to the audit workbook for the rest. Drop-down titles now read clearly in the dark theme.
- A clearance report shows the logo of each cited registration that has one, on a line of its own under the owner, captioned with its register. The logo is saved with the search and carried inside the report. A row in "Marks that can coexist" shows up to three small logos.
- On a Knockout report, each listed filing whose record the search saved opens it in a "Register record" drop-down under its row, with the same facts a clearance report shows. A filing with a logo shows it under the mark name.
- On a clearance report, full cards stay for the conflicts that set the report's risk. The conflicts rated lower become short cards behind one closed heading, such as "7 more conflicts rated Manageable", and are left out of the exported PDF unless you tick them. Each short card still opens to its full detail.
- The data file published beside each report now names which of its two shapes it is: `report-data/clearance-1` for a clearance, `report-data/knockout-1` for a Knockout. Each shape has a JSON Schema in the documentation, so a firm building its own screens on the data can check a file against it. Reports published before this keep `report-data/1`: a published file is never rewritten.
- An exported clearance PDF now prints each ticked conflict whole, with its register record and reasoning, and every other part of the report as it reads on screen: a section you left closed prints its heading only. A Knockout PDF still prints everything open.
- The Clearances list shows which kind of search is behind each name: a tag under the name for each kind it has (KO, Prelim, Multi or Full), with the search's full name on hover. A new filter beside the status filter shows one kind of search at a time, and each name then shows the result of that kind of search.
- Under "What was searched", "Local-script spellings" names the non-Latin scripts in which a search of the name completed. Under "Left open", the report names any planned script in which no search completed.
- When a connected assistant asks for a clearance report, the report text it receives now lists what the search left open under "Left open", as the report page does. That includes an earlier right that could not be rated, and a script in which no search completed. New reports no longer carry a separate Methodology note, which the page never showed. Reports already delivered keep theirs.
- The four sample reports the demo serves are fresh runs on this version, so they show a report as it reads today: each cited registration opens with its register record, and its logo where the register holds one, and the sample Knockout lists the register filings it found.

### Fixed

- An assistant connected to a clearance, asked what was searched, now gets the searches the report lists under "Left open", and only those. It listed a follow-up search that the report leaves out because another open row already reports that search. It left out the native-script searches the report lists as not completed, and now names them with the places they count.
- A client's assistant connected to Clearotron now gets instructions that match what the connector does. It reads a report's own product and coverage before describing the work, and no longer calls every search a preliminary one. It is no longer asked for a requester key or offered a model choice that its account cannot set, and no longer claims a native-language reading on searches that never run one. A report link for a Knockout screen is now pointed to the brief and the report for its findings, which the findings list there cannot show. The reader of an order's brief is now told to leave the choice of search to the person ordering it when more than one would fit.
- When an order fails before its search starts, or is refused before it runs, the notice now reaches an integration whose access is limited to that order's company, as notices about started searches already did. A client who placed the order is told that the search was not started, without the technical reason.
- The connector's evidence list now says a register record was retrieved when the search fetched and saved it. A finding that named its registration but carried no link of its own was listed as not retrieved, as though it rested on the write-up alone, although the record had been fetched. A link now counts only when it names the saved record exactly: a registration whose number merely begins with a saved one's no longer reads as retrieved. On the sample searches, 17 records now read as retrieved.
- A Knockout of close variations no longer risks rating each name alone. The intake must now say which names belong together, listing unrelated names on their own, before its plan is saved. Before, a plan that left the groups out was accepted, and every name was then rated in isolation. Once a plan is saved, a correction to one of its fields or one of its names is now accepted on its own, where before it was refused.
- A Knockout report now lists, under "Left open" on a name's page, a register search for that name that got no answer. Before, the failure showed only as "not available" in the counts table, and a name whose other searches found filings read as if it had been searched in full. A register count that gets no answer is now asked once more before it is left open, so a dropped connection no longer leaves a gap on its own.
- Each name in a Knockout now opens with its overall rating and the goods or services the rating is for, and says how the advice differs for other goods. Before, a name's first paragraphs could describe the name and its market without giving the rating, so a reader could not tell which of the requested goods the rating applied to.
- A Knockout search of several names is rated sooner. Close variations of one name are rated together, and every other name on its own, all at the same time, rather than all in one long step.
- An assistant opened on a Knockout report link now reads the name's findings in the brief and the delivered report. It no longer asks for finding cards that a Knockout does not have.
- A Knockout is delivered sooner. Its review now checks the report's facts against their sources and how its findings on registered marks are rated. A report the review corrected is not reviewed a second time. A passing web mention with no sign of trade no longer gets a card of its own.
- An assistant connected to a Knockout now gets the report's own answers. Asked what was searched, it now lists what each name's report lists under "Left open", in the same words and for that name. It no longer calls searched a register reading that stopped part-way, or a name whose automated research was unavailable. Asked for a finding by an identifier the list of findings gave it, it was told the finding did not exist. It now gets the finding, the register filing with its record, or the search that found nothing. Both answers describe the report as it was published, until it is published again.
- On a Knockout report, a listed filing whose register record shows a logo now shows that logo under the mark name, where the installation's register serves logos. Before, the search never fetched a logo for a Knockout's filings: it looked for their records only where a clearance keeps them.
- A Knockout of the same order now asks the market the same questions every time it runs. Each name is searched as written, with its words joined, and with its words hyphenated, together with one use phrase taken from the request. A name the client gives a different use keeps its own phrase. Before, the spellings and the use words were chosen afresh on every run, so a listing found only under the hyphenated spelling could be missed.
- Where a logo could not be fetched, the report no longer draws a dashed "Logo not retrieved" box in its place. It shows nothing there, on a clearance report's cards and rows and in a Knockout's filings table. The card's "Register record" still gives the mark's type and register number.
- On a clearance for named countries, the audit workbook's register searches were headed "vendor register, worldwide". They are now headed "REGISTER", and the rows beneath say where each search ran.
- A search ordered while the worker is idle now starts within a few seconds. It used to wait for the worker's next check, up to 90 seconds later, wherever the worker is started by `clearotron start` rather than by systemd, which includes every Mac.
- A large search no longer slows down each time a step looks up a register record the search has already fetched. On the largest searches these lookups could add several minutes, and a search that had fetched a very large number of records could fail to find them at all.
- On a large clearance, a register record's text could show a garbled character (�) where the record holds an accented or non-Latin letter. Records now keep every letter as the register holds it.
- A register search that stops answering partway through a clearance is no longer run again at full cost; the searches it could not finish are delivered as left open.
- The steps that write a report now follow one set of writing rules. The summary and every line a reader sees first are asked for in plain words a client reads, with no sentence over 25 words, while the detail behind a fold keeps its legal language. Before, the same rules were stated several times and disagreed about who the reader was.
- On a phone, a report's labelled rows now put each label above its text, so the verdict, the reasons, the request details and the searched lists use the full width of the screen instead of a narrow column. Wider screens and the exported PDF are unchanged.
- A clearance report no longer names a local script as searched without saying where its search did not complete. When a script was searched in some territories and not in others, Left open names those territories, or counts them with the full list when there are four or more. It also says when a planned worldwide search in that script did not complete, and when a planned search in it did not complete and its territory was not recorded.
- A local-script search that named no territory of its own is now read with the matter's territories, as it was sent to the register. Left open no longer says its territory was not recorded when the matter records it.
- Logos now reach the report on both registers. A cited registration on a clearance report, and a listed filing on a Knockout report, shows its logo where its register record shows one. Before, an installation on Clarivate had its logo requests refused, so a logo's place read "Logo not retrieved", and an installation on Signa never fetched a logo.
- Stopping a search now stops its spending. A Knockout stopped while it read the register went on to search its filings' owners on the web, a paid search each, until the service itself was stopped. Now a stopped search, Knockout or clearance, starts no further register request, web search or record fetch, and ends as stopped. A request already under way still finishes, and a stop pressed once the report is being published does not prevent its delivery, as before.
- An order now searches the same register office however it spells a territory, on Signa, Corsearch and Clarivate. "UK" searches the UK register as "GB" and "United Kingdom" do, "INT" searches WIPO's international register, and "EM" searches the EU register on Signa as it already did on the other two. Names such as "England", "Holland" and "Czech Republic" are recognised instead of being reported as an unknown territory. Before, a Signa installation reported a "UK" or "EM" order as not searched, a Corsearch installation sent "UK" where the other spellings sent "GB", and a Clarivate search could refuse a name such as "Singapore".
- When an order's id is too long, the refusal now states the 128-character limit and the id's own length. Before, it named only the allowed characters, so a caller could not tell what to fix.
- A what-if memo is now offered only on a delivered clearance report whose findings can be read, never on a search still running, one stopped or never delivered, or a Knockout screen. A request outside that is declined when it is asked rather than after it was accepted. Asking to re-run a step of a delivered report now points to the memo instead of only refusing.
- When the review withdraws a finding, an open coverage row that still cites it is now sent back to the writer for correction before delivery. Such a row could otherwise print under "Left open" with the withdrawn finding's owner, though the report carries no card for that finding.
- The portal's About page now names the bracket mark, the product's own mark, in its trade-mark notice. It used to name a mountain mark that the product does not carry.
- An assistant placing an order through the connector now tells the requester the search is submitted, not that it is starting, and confirms it only once the order has been accepted. It reports a start only once the search has a status of its own, and checks that status rather than reading silence as progress.
- An earlier right that could not be rated, because its record does not show which goods it covers, no longer drops out of the report. It is listed under "Left open" on the report page and in the audit workbook, with the right named and the reason it could not be rated, and it is not counted among the rated conflicts.
- When a report's overall assessment could not be completed, its "Left open" list states a shared reason once, followed by the searches it covers. It printed the same sentence once for every search.
- On clearance and Knockout reports, the band word on a risk pill and the small grey labels now meet the WCAG AA contrast minimum, in both themes and in print. Pills on the lighter bands print dark text, where they printed white.
- A clearance's "conditional on" list no longer includes three notes the search wrote about its own steps, such as "the lawyer judged a material slice not fully cleared" or "follow-ups left open this run". Those notes stay in the run's own record. Nothing is written in their place, and the report, the portal, the email and the assistant's summary all leave them out.
- A clearance report now names a country where it printed a bare code, such as AR, CO or CZ. The names show in the rows of where the mark stands and when you point at a country's chip. The register counts also read EU and UK where they printed the register's own EM and GB, and two counts for one country show as one.
- Wherever a register search is told how to narrow a crowded result, it is now pointed to the section that holds those steps. The register guides now say that the coverage record is where a market the register cannot reach is recorded and disclosed.
- In the dark theme, the section link for the part of the report you are reading can now be read. It printed near-black on the dark bar, on clearance and Knockout reports alike.
- When nothing on an install can search yet, `clearotron doctor` now ends as it opens: with the sentence that says what is missing and the command that sets it up, before its list of what is still unfinished.
- Each step of a clearance is now given only the instructions for its own part of the work. A register or marketplace step no longer receives instructions written for another step, and the review that checks the gathered findings is given its instructions directly instead of being told to open a file.
- In a clearance report, every link to a finding now leads to it. Links from the rights-holders key, the chart and the rating's finding numbers reach findings shown as a one-line row or ruled out, and the link to the common-law findings reaches them. The rating no longer cites a withdrawn finding the report does not show.
- A Knockout conflict card now cites a register filing by its office and number, such as EU 018765432, linked to the office's own page where it has one. It printed the register service's internal record path, which opens nothing, while the filings table on the same page already named the filing this way.
- A Knockout report labels things as a clearance report does. The links under a conflict read "Sources:", where they read "Evidence:", which the clearance uses only for how well a value is evidenced. The fold that argues a rating is "Risk assessment", and the rating line reads "Overall risk" followed by the framework's name.
- A Knockout report now lists under "Left open" each register search that did not complete, and each name whose automated research was unavailable, as a clearance report does. A name whose register search failed no longer reads as a clean name.
- A Knockout report's export menu offers "Download full audit (Excel)", as a clearance report's does. The page referred readers to the audit workbook and gave no way to open it.
- On a phone, a Knockout report's risk scale no longer prints its band words on top of one another. It shows the scale's two end words, and the pill above the needle names the name's own band.
- "Left open" no longer lists an unfinished register search twice when the search records which kind of search it was and one open row already reports it. Where the record cannot say which search a row is, both rows stay.
- A clearance report no longer says "the name searched in local script" in its summary. Under "What was searched", "Local-script spellings" now rests on searches of the name in a non-Latin script that completed, and reads Not searched when the search's record shows none did. A report without that record makes no claim either way.
- A clearance now fetches logos only for the registrations its report draws, at most eight per finding. A finding citing more registrations no longer pays the register for logos that no page shows.
- A link the assessment writes into a report now shows as a link, not as bracketed text with its address. This covers the ruled-out names, the coverage notes left open and the mark assessment on a clearance report, the Knockout's assessment, and the same paragraphs in the portal. Bold, italic and code read the same way on both reports.
- A worldwide clearance report lists the Chinese-, Japanese- and Korean-script register equivalents it did not search as one item under "Left open", with the offer of the native-language investigation once. It listed three near-identical items.
- On a clearance report, "What happens next" now comes directly after the verdict, before the conflicts, so a reader who forwards the first pages forwards the actions too. Its words are unchanged, and the section links at the top follow the new order.
- On a clearance report, a single conflict rated below the report's risk now sits behind its own closed heading, "1 more conflict rated Manageable", like several do, where it printed as a full card.
- On New clearance, taking a company's places down to one country no longer drops that country too. Where showed Worldwide while the bar below still named the company's full list, and the search could not be ordered until the reader added back a country they had kept. The country left now stays, and Where and the bar name it.
- A clearance report's "Left open" list groups its items under their state, such as "Partially covered" or "Open item", with a count for each group. Every item is still listed.
- A report's "Left open" list reads in plain words. A search not run is "Not searched", the list's heading is "Next steps & monitoring" alone, and a question from the client's request is headed "Question from the request", not by an internal label. A source left unsearched, and a full native-language search that ran only its first step, each say so in one plain sentence. Under a conflict, "If enforced:" no longer ends "for the client to consider", and the client's own marks are cited as "Search of the client's own marks."
- On a Knockout of several names, each name's page no longer repeats its full assessment in a "Read the full assessment" fold under the one it opens with.
- A register record now names the language of the goods it holds for registrations from Signa, and for Clarivate's Chinese, Greek and Swedish records. On a phone, a Knockout filing's register record and the counts card's close-variations line now fit the screen without scrolling sideways.
- On clearance and Knockout reports, each finding's title is now a heading, so a screen reader can move from finding to finding, and the report's content is marked as the page's main region. A report also stops scrolling smoothly when the reader's system asks for reduced motion. The page looks the same.
- A clearance report's footer no longer ends with the "Rated under" and "Run under project" lines. They showed only when the report file was opened outside the portal. The run keeps both facts in its own record.
- On a clearance report, the section links at the top now use each heading's own words: Summary, What happens next, Conflicts, Also considered and What was searched. Conflicts opens the list of conflicts, not the chart above it. The fold under the answer is labelled "What this depends on", and the section of marks that can sit beside yours is headed "Marks that can coexist".
- On a worldwide clearance report, "Where searched" in About this request gives the number of focus territories, and the full list moves to "What was searched". Places where nothing was found read as one list of names, not a chip each with codes past twelve. "XS" reads "US state registers", and the unspecified code "ZZ" no longer appears in these lists. Each conflict's export checkbox and the conflict chart now have names a screen reader announces.
- A printed or exported report no longer ends a page on a section heading whose content starts the next page. A report's page source also no longer carries the developers' stylesheet notes, which made each report about 17 KB larger.
- A report exported to PDF now prints on A4 paper. It followed the browser's own paper setting, which could be Letter.
- Setup now picks the one AI it finds ready on the machine as the default. When the free tier's EU credential is skipped, it offers the US-only register instead of leaving none. It asks for the USPTO download key before offering to build the US index, and says a US index not built yet is only present, not that its check passed. It says nothing about the EU register when the chosen register has no EU half. `clearotron run` with nothing after it, or with `--help`, now says how to run a clearance from a job file. In the portal, a suggested search names the project when the places came from the project, and removing all of a company's places shows Worldwide. A project that lists fewer marketplaces than its company can now be saved; the company's marketplaces are still searched. A company's run limits read "Runs a day" and "Waiting at once".
- Setup that ends with no AI chosen now says so at the end, as it does for a missing register, with the one command that adds one. Pressing Enter at every question still installs nothing.
- Setup's closing lines now suggest a knockout search on the EU register as the first real clearance, as the Quickstart does, in place of a multi-country search that takes hours. The example job it names ships with the package.
- On a clearance report, the Similarity meter no longer prints an evidence word under it, matching the audit workbook. The other meters keep theirs.
- A link written into the opening paragraphs of the report's assessment of the mark now shows as a link, as it already did in the rows below them, instead of as markup.
- The audit workbook's Coverage & gaps sheet now lists every gap the report leaves open. A local script that was not searched in some territories is listed with those territories, and the Summary's count of open coverage includes it.
- An unfinished search the report lists once is now one row on the audit workbook's Coverage & gaps sheet, not two, and that row keeps the reason the search did not complete.
- In the audit workbooks, the Knockout's long text columns are now wide enough to read. A search left over its limit no longer shows an internal identifier in its note. The Use column no longer says a website's evidence was checked against the register, and a value nobody checked now reads "not checked", as the report says.
- The audit workbook now uses the report's words. Each driver says how its value is evidenced as the report does: "verified", "not yet verified", "inferred" or "not checked", with no evidence word under Similarity. Coverage notes open with "Partially covered" or "Not searched", the main search is "main register search", and the coverage block is headed "How coverage was judged". The Knockout workbook's Audit Trail no longer shows the engine's call number, timing and OK/Degraded columns.
- On New clearance, removing every one of a company's places now leaves the bar below saying what Where says. Where read Worldwide while the bar still named the places the reader had removed.
- The Chinese-language review now reads the Chinese register records the search found, with their goods where held, so a conflict it spots in them can reach the report instead of only a suggestion to search further.
- The configuration reference now has a row for every setting the product reads. It used to leave out about one setting in two, among them the portal, profile and recipe services' ports and sign-in settings and the delivery retry timings, so a reader who looked one up there could conclude it did not exist.
- An assistant connected to a clearance now gets the report's own answers about a finding and about what was searched. Asked about a finding, it was given the owner, status and classes the assessment wrote, even where the report showed different ones from the register's saved record. It now gets the ones the report shows, with each registration the finding cites listed separately. Asked what was searched, it listed a row twice that the report shows once. A Knockout's answer about what was searched now uses the register results the report was published with.
- A clearance's cover email now states the same rating as its report. Where the assessment did not complete, the report states no rating, but the email still gave one, and the "Only you can close these" box that goes with a conditional rating. Both came from a verdict saved by the unfinished assessment. The email now gives no rating, and lists what the report lists under "Before you can rely on this result", under that heading, where the report lists anything there. On a report whose saved verdict predates the derived rating, the email used the label written into the report and now uses the rating the report derives. A Knockout's cover email now states the same register counts as its report: a Knockout resumed after its report was published could email counts the report showed as not available.
- In the dark theme, the outline that shows which control has keyboard focus was a dark red that was hard to see against the page, menus and dialogs. It is now a lighter red that stands out on all of them. The portal also marks its main content area, so a screen reader can jump straight to it.
- When the engine is refused over its billing setting, `clearotron doctor` names the setting and no longer prints its value, which could be a pasted key.
- The Knockout audit workbook heads each conflict's links "Sources", the word its page uses for the same list, in place of "Evidence".
- Every text column in the Knockout audit workbook is now wide enough to read, including what each search returned and each conflict's mark, owner and risk band. The clearance workbook's owner and result columns widen with them.
- A Knockout report published without a public address, such as the sample report the demo ships, now offers its audit workbook from the export menu, as the clearance reports do.
- A clearance's exported PDF prints its verdict caption whole again, without the "What this depends on" label. With the print option that opens only the ticked cards, the caption had printed only its first sentence.
- A worldwide report now names ARIPO, OAPI and Kosovo where its list of places where nothing was found printed the codes AP, OA and XK.
- When a search's record cannot confirm whether the full-depth native-language search ran, the report's "Left open" list now says so in one plain sentence and treats that search as not done. The sentence used to be written in the engine's internal terms.
- On a worldwide clearance, the coverage line now states how many offices the register service searched and names the ordered markets it does not cover, such as "Japan, the Philippines, Indonesia and Vietnam not covered". Each of those markets is listed as not searched. The line read "registers: worldwide", whatever the service reached.
- A worldwide search now lists the Chinese-, Japanese- and Korean-script register searches it did not run under "Left open". It did not when the account's default territories included none of those markets.
- A client's assistant is now told, in the description of the tool that returns one finding, that it carries a cited register record's goods and services in the register's own wording, with the provider's English translation where one exists.

### For operators

- A step that starts a fresh model session now receives its manuals in its opening message, on both engines. It used to be told which manual files to read, and opened each one itself. A resumed session is not sent them again. Each attempt's record in the run log lists the manuals it carried.
- `clearotron doctor` now makes one real call to the configured AI engine, on its cheapest model, and fails when the engine refuses it. An install whose engine sign-in had stopped working passed the check while every new search was refused.
- The background service now checks its AI engine when it starts and after seven days without a successful engine call, and `clearotron status` shows a check that failed. `CLEAROTRON_ENGINE_CHECK_ROUTINE` sets that interval, such as 12h or 30d, or turns it off.
- A failed engine check also leaves one event in the outbox for the installation's operator, with no order and no requester. An integration that delivers outbox events should leave it pending; the next passing check removes it.
- An installation given its own name in the brand-name setting now shows that name throughout the portal: in the logo, in the browser tab, and in every sentence that names the installation, such as "Remove from …" on the access screens. An installation that sets no name still shows Clearotron, and the sentences that said "this Clearotron" now say "Clearotron".

## 0.7.0-beta.4

### Fixed

- Where a logo could not be fetched, the report no longer draws a dashed "Logo not retrieved" box in its place. It shows nothing there, on a clearance report's cards and rows and in a Knockout's filings table. The card's "Register record" still gives the mark's type and register number.
- When the engine is refused over its billing setting, `clearotron doctor` names the setting and no longer prints its value, which could be a pasted key.

### For operators

- `clearotron doctor` now makes one real call to the configured AI engine, on its cheapest model, and fails when the engine refuses it. An install whose engine sign-in had stopped working passed the check while every new search was refused.
- The background service now checks its AI engine when it starts and after seven days without a successful engine call, and `clearotron status` shows a check that failed. `CLEAROTRON_ENGINE_CHECK_ROUTINE` sets that interval, such as 12h or 30d, or turns it off.
- A failed engine check also leaves one event in the outbox for the installation's operator, with no order and no requester. An integration that delivers outbox events should leave it pending; the next passing check removes it.

## 0.7.0-beta.3

### Fixed

- A client's assistant connected to Clearotron now gets instructions that match what the connector does. It reads a report's own product and coverage before describing the work, and no longer calls every search a preliminary one. It is no longer asked for a requester key or offered a model choice that its account cannot set, and no longer claims a native-language reading on searches that never run one. A report link for a Knockout screen is now pointed to the brief and the report for its findings, which the findings list there cannot show. The reader of an order's brief is now told to leave the choice of search to the person ordering it when more than one would fit.
- When an order fails before its search starts, or is refused before it runs, the notice now reaches an integration whose access is limited to that order's company, as notices about started searches already did. A client who placed the order is told that the search was not started, without the technical reason.
- A Knockout of close variations no longer risks rating each name alone. The intake must now say which names belong together, listing unrelated names on their own, before its plan is saved. Before, a plan that left the groups out was accepted, and every name was then rated in isolation. Once a plan is saved, a correction to one of its fields or one of its names is now accepted on its own, where before it was refused.
- Each name in a Knockout now opens with its overall rating and the goods or services the rating is for, and says how the advice differs for other goods. Before, a name's first paragraphs could describe the name and its market without giving the rating, so a reader could not tell which of the requested goods the rating applied to.
- An assistant opened on a Knockout report link now reads the name's findings in the brief and the delivered report. It no longer asks for finding cards that a Knockout does not have.
- A register search that stops answering partway through a clearance is no longer run again at full cost; the searches it could not finish are delivered as left open.
- The steps that write a report now follow one set of writing rules. The summary and every line a reader sees first are asked for in plain words a client reads, with no sentence over 25 words, while the detail behind a fold keeps its legal language. Before, the same rules were stated several times and disagreed about who the reader was.
- When an order's id is too long, the refusal now states the 128-character limit and the id's own length. Before, it named only the allowed characters, so a caller could not tell what to fix.
- A what-if memo is now offered only on a delivered clearance report whose findings can be read, never on a search still running, one stopped or never delivered, or a Knockout screen. A request outside that is declined when it is asked rather than after it was accepted. Asking to re-run a step of a delivered report now points to the memo instead of only refusing.
- When the review withdraws a finding, an open coverage row that still cites it is now sent back to the writer for correction before delivery. Such a row could otherwise print under "Left open" with the withdrawn finding's owner, though the report carries no card for that finding.
- An assistant placing an order through the connector now tells the requester the search is submitted, not that it is starting, and confirms it only once the order has been accepted. It reports a start only once the search has a status of its own, and checks that status rather than reading silence as progress.
- Wherever a register search is told how to narrow a crowded result, it is now pointed to the section that holds those steps. The register guides now say that the coverage record is where a market the register cannot reach is recorded and disclosed.
- Each step of a clearance is now given only the instructions for its own part of the work. A register or marketplace step no longer receives instructions written for another step, and the review that checks the gathered findings is given its instructions directly instead of being told to open a file.
- A clearance now fetches logos only for the registrations its report draws, at most eight per finding. A finding citing more registrations no longer pays the register for logos that no page shows.
- A link written into the opening paragraphs of the report's assessment of the mark now shows as a link, as it already did in the rows below them, instead of as markup.
- The Chinese-language review now reads the Chinese register records the search found, with their goods where held, so a conflict it spots in them can reach the report instead of only a suggestion to search further.

## 0.7.0-beta.2

### New

- When a connected assistant asks for a clearance report, the report text it receives now lists what the search left open under "Left open", as the report page does. That includes an earlier right that could not be rated, and a script in which no search completed. New reports no longer carry a separate Methodology note, which the page never showed. Reports already delivered keep theirs.
- The four sample reports the demo serves are fresh runs on this version, so they show a report as it reads today: each cited registration opens with its register record, and its logo where the register holds one, and the sample Knockout lists the register filings it found.

### Fixed

- An assistant connected to a clearance, asked what was searched, now gets the searches the report lists under "Left open", and only those. It listed a follow-up search that the report leaves out because another open row already reports that search. It left out the native-script searches the report lists as not completed, and now names them with the places they count.
- A Knockout report now lists, under "Left open" on a name's page, a register search for that name that got no answer. Before, the failure showed only as "not available" in the counts table, and a name whose other searches found filings read as if it had been searched in full. A register count that gets no answer is now asked once more before it is left open, so a dropped connection no longer leaves a gap on its own.
- A Knockout search of several names is rated sooner. Close variations of one name are rated together, and every other name on its own, all at the same time, rather than all in one long step.
- A Knockout is delivered sooner. Its review now checks the report's facts against their sources and how its findings on registered marks are rated. A report the review corrected is not reviewed a second time. A passing web mention with no sign of trade no longer gets a card of its own.
- An assistant connected to a Knockout now gets the report's own answers. Asked what was searched, it now lists what each name's report lists under "Left open", in the same words and for that name. It no longer calls searched a register reading that stopped part-way, or a name whose automated research was unavailable. Asked for a finding by an identifier the list of findings gave it, it was told the finding did not exist. It now gets the finding, the register filing with its record, or the search that found nothing. Both answers describe the report as it was published, until it is published again.
- On a Knockout report, a listed filing whose register record shows a logo now shows that logo under the mark name, where the installation's register serves logos. Before, the search never fetched a logo for a Knockout's filings: it looked for their records only where a clearance keeps them.
- A Knockout of the same order now asks the market the same questions every time it runs. Each name is searched as written, with its words joined, and with its words hyphenated, together with one use phrase taken from the request. A name the client gives a different use keeps its own phrase. Before, the spellings and the use words were chosen afresh on every run, so a listing found only under the hyphenated spelling could be missed.
- On a phone, a report's labelled rows now put each label above its text, so the verdict, the reasons, the request details and the searched lists use the full width of the screen instead of a narrow column. Wider screens and the exported PDF are unchanged.
- A local-script search that named no territory of its own is now read with the matter's territories, as it was sent to the register. Left open no longer says its territory was not recorded when the matter records it.
- Logos now reach the report on both registers. A cited registration on a clearance report, and a listed filing on a Knockout report, shows its logo where its register record shows one. Before, an installation on Clarivate had its logo requests refused, so a logo's place read "Logo not retrieved", and an installation on Signa never fetched a logo.
- An order now searches the same register office however it spells a territory, on Signa, Corsearch and Clarivate. "UK" searches the UK register as "GB" and "United Kingdom" do, "INT" searches WIPO's international register, and "EM" searches the EU register on Signa as it already did on the other two. Names such as "England", "Holland" and "Czech Republic" are recognised instead of being reported as an unknown territory. Before, a Signa installation reported a "UK" or "EM" order as not searched, a Corsearch installation sent "UK" where the other spellings sent "GB", and a Clarivate search could refuse a name such as "Singapore".
- When nothing on an install can search yet, `clearotron doctor` now ends as it opens: with the sentence that says what is missing and the command that sets it up, before its list of what is still unfinished.
- Setup that ends with no AI chosen now says so at the end, as it does for a missing register, with the one command that adds one. Pressing Enter at every question still installs nothing.
- Setup's closing lines now suggest a knockout search on the EU register as the first real clearance, as the Quickstart does, in place of a multi-country search that takes hours. The example job it names ships with the package.
- The audit workbook's Coverage & gaps sheet now lists every gap the report leaves open. A local script that was not searched in some territories is listed with those territories, and the Summary's count of open coverage includes it.
- An unfinished search the report lists once is now one row on the audit workbook's Coverage & gaps sheet, not two, and that row keeps the reason the search did not complete.
- The Knockout audit workbook heads each conflict's links "Sources", the word its page uses for the same list, in place of "Evidence".
- Every text column in the Knockout audit workbook is now wide enough to read, including what each search returned and each conflict's mark, owner and risk band. The clearance workbook's owner and result columns widen with them.
- A Knockout report published without a public address, such as the sample report the demo ships, now offers its audit workbook from the export menu, as the clearance reports do.
- A client's assistant is now told, in the description of the tool that returns one finding, that it carries a cited register record's goods and services in the register's own wording, with the provider's English translation where one exists.

## 0.7.0-beta.1

### New

- On a clearance report, each conflict now opens its cited registrations with the register's own record, before the analysis. A closed "Register record" drop-down lists, for each registration, the mark and its type, the goods and services, the owner and the owner's country, the country, the status with its dates, and the register number. Goods show in English: the register's own where it has it, otherwise the provider's machine translation, marked as one. A card lists up to eight registrations and points to the audit workbook for the rest. Drop-down titles now read clearly in the dark theme.
- A clearance report shows the logo of each cited registration that has one, on a line of its own under the owner, captioned with its register. The logo is saved with the search and carried inside the report. Where a logo could not be fetched, its place reads "Logo not retrieved" and opens the register's record. A row in "Marks that can coexist" shows up to three small logos.
- On a Knockout report, each listed filing whose record the search saved opens it in a "Register record" drop-down under its row, with the same facts a clearance report shows. A filing with a logo shows it under the mark name.
- On a clearance report, full cards stay for the conflicts that set the report's risk. The conflicts rated lower become short cards behind one closed heading, such as "7 more conflicts rated Manageable", and are left out of the exported PDF unless you tick them. Each short card still opens to its full detail.
- An exported clearance PDF now prints each ticked conflict whole, with its register record and reasoning, and every other part of the report as it reads on screen: a section you left closed prints its heading only. A Knockout PDF still prints everything open.
- Under "What was searched", "Local-script spellings" names the non-Latin scripts in which a search of the name completed. Under "Left open", the report names any planned script in which no search completed.

### Fixed

- The connector's evidence list now says a register record was retrieved when the search fetched and saved it. A finding that named its registration but carried no link of its own was listed as not retrieved, as though it rested on the write-up alone, although the record had been fetched. A link now counts only when it names the saved record exactly: a registration whose number merely begins with a saved one's no longer reads as retrieved. On the sample searches, 17 records now read as retrieved.
- On a clearance for named countries, the audit workbook's register searches were headed "vendor register, worldwide". They are now headed "REGISTER", and the rows beneath say where each search ran.
- On a large clearance, a register record's text could show a garbled character (�) where the record holds an accented or non-Latin letter. Records now keep every letter as the register holds it.
- A clearance report no longer names a local script as searched without saying where its search did not complete. When a script was searched in some territories and not in others, Left open names those territories, or counts them with the full list when there are four or more. It also says when a planned worldwide search in that script did not complete, and when a planned search in it did not complete and its territory was not recorded.
- Stopping a search now stops its spending. A Knockout stopped while it read the register went on to search its filings' owners on the web, a paid search each, until the service itself was stopped. Now a stopped search, Knockout or clearance, starts no further register request, web search or record fetch, and ends as stopped. A request already under way still finishes, and a stop pressed once the report is being published does not prevent its delivery, as before.
- The portal's About page now names the bracket mark, the product's own mark, in its trade-mark notice. It used to name a mountain mark that the product does not carry.
- An earlier right that could not be rated, because its record does not show which goods it covers, no longer drops out of the report. It is listed under "Left open" on the report page and in the audit workbook, with the right named and the reason it could not be rated, and it is not counted among the rated conflicts.
- In the dark theme, the section link for the part of the report you are reading can now be read. It printed near-black on the dark bar, on clearance and Knockout reports alike.
- In a clearance report, every link to a finding now leads to it. Links from the rights-holders key, the chart and the rating's finding numbers reach findings shown as a one-line row or ruled out, and the link to the common-law findings reaches them. The rating no longer cites a withdrawn finding the report does not show.
- On a phone, a Knockout report's risk scale no longer prints its band words on top of one another. It shows the scale's two end words, and the pill above the needle names the name's own band.
- "Left open" no longer lists an unfinished register search twice when the search records which kind of search it was and one open row already reports it. Where the record cannot say which search a row is, both rows stay.
- A clearance report no longer says "the name searched in local script" in its summary. Under "What was searched", "Local-script spellings" now rests on searches of the name in a non-Latin script that completed, and reads Not searched when the search's record shows none did. A report without that record makes no claim either way.
- On a clearance report, a single conflict rated below the report's risk now sits behind its own closed heading, "1 more conflict rated Manageable", like several do, where it printed as a full card.
- On New clearance, taking a company's places down to one country no longer drops that country too. Where showed Worldwide while the bar below still named the company's full list, and the search could not be ordered until the reader added back a country they had kept. The country left now stays, and Where and the bar name it.
- A register record now names the language of the goods it holds for registrations from Signa, and for Clarivate's Chinese, Greek and Swedish records. On a phone, a Knockout filing's register record and the counts card's close-variations line now fit the screen without scrolling sideways.
- On a clearance report, the section links at the top now use each heading's own words: Summary, What happens next, Conflicts, Also considered and What was searched. Conflicts opens the list of conflicts, not the chart above it. The fold under the answer is labelled "What this depends on", and the section of marks that can sit beside yours is headed "Marks that can coexist".
- On New clearance, removing every one of a company's places now leaves the bar below saying what Where says. Where read Worldwide while the bar still named the places the reader had removed.
- The configuration reference now has a row for every setting the product reads. It used to leave out about one setting in two, among them the portal, profile and recipe services' ports and sign-in settings and the delivery retry timings, so a reader who looked one up there could conclude it did not exist.
- An assistant connected to a clearance now gets the report's own answers about a finding and about what was searched. Asked about a finding, it was given the owner, status and classes the assessment wrote, even where the report showed different ones from the register's saved record. It now gets the ones the report shows, with each registration the finding cites listed separately. Asked what was searched, it listed a row twice that the report shows once. A Knockout's answer about what was searched now uses the register results the report was published with.
- A clearance's cover email now states the same rating as its report. Where the assessment did not complete, the report states no rating, but the email still gave one, and the "Only you can close these" box that goes with a conditional rating. Both came from a verdict saved by the unfinished assessment. The email now gives no rating, and lists what the report lists under "Before you can rely on this result", under that heading, where the report lists anything there. On a report whose saved verdict predates the derived rating, the email used the label written into the report and now uses the rating the report derives. A Knockout's cover email now states the same register counts as its report: a Knockout resumed after its report was published could email counts the report showed as not available.
- A clearance's exported PDF prints its verdict caption whole again, without the "What this depends on" label. With the print option that opens only the ticked cards, the caption had printed only its first sentence.
- A worldwide report now names ARIPO, OAPI and Kosovo where its list of places where nothing was found printed the codes AP, OA and XK.
- A worldwide search now lists the Chinese-, Japanese- and Korean-script register searches it did not run under "Left open". It did not when the account's default territories included none of those markets.

### For operators

- A step that starts a fresh model session now receives its manuals in its opening message, on both engines. It used to be told which manual files to read, and opened each one itself. A resumed session is not sent them again. Each attempt's record in the run log lists the manuals it carried.

## 0.7.0-beta.0

### New

- The data file published beside each report now names which of its two shapes it is: `report-data/clearance-1` for a clearance, `report-data/knockout-1` for a Knockout. Each shape has a JSON Schema in the documentation, so a firm building its own screens on the data can check a file against it. Reports published before this keep `report-data/1`: a published file is never rewritten.
- The Clearances list shows which kind of search is behind each name: a tag under the name for each kind it has (KO, Prelim, Multi or Full), with the search's full name on hover. A new filter beside the status filter shows one kind of search at a time, and each name then shows the result of that kind of search.

### Fixed

- A search ordered while the worker is idle now starts within a few seconds. It used to wait for the worker's next check, up to 90 seconds later, wherever the worker is started by `clearotron start` rather than by systemd, which includes every Mac.
- A large search no longer slows down each time a step looks up a register record the search has already fetched. On the largest searches these lookups could add several minutes, and a search that had fetched a very large number of records could fail to find them at all.
- When a report's overall assessment could not be completed, its "Left open" list states a shared reason once, followed by the searches it covers. It printed the same sentence once for every search.
- On clearance and Knockout reports, the band word on a risk pill and the small grey labels now meet the WCAG AA contrast minimum, in both themes and in print. Pills on the lighter bands print dark text, where they printed white.
- A clearance's "conditional on" list no longer includes three notes the search wrote about its own steps, such as "the lawyer judged a material slice not fully cleared" or "follow-ups left open this run". Those notes stay in the run's own record. Nothing is written in their place, and the report, the portal, the email and the assistant's summary all leave them out.
- A clearance report now names a country where it printed a bare code, such as AR, CO or CZ. The names show in the rows of where the mark stands and when you point at a country's chip. The register counts also read EU and UK where they printed the register's own EM and GB, and two counts for one country show as one.
- A Knockout conflict card now cites a register filing by its office and number, such as EU 018765432, linked to the office's own page where it has one. It printed the register service's internal record path, which opens nothing, while the filings table on the same page already named the filing this way.
- A Knockout report labels things as a clearance report does. The links under a conflict read "Sources:", where they read "Evidence:", which the clearance uses only for how well a value is evidenced. The fold that argues a rating is "Risk assessment", and the rating line reads "Overall risk" followed by the framework's name.
- A Knockout report now lists under "Left open" each register search that did not complete, and each name whose automated research was unavailable, as a clearance report does. A name whose register search failed no longer reads as a clean name.
- A Knockout report's export menu offers "Download full audit (Excel)", as a clearance report's does. The page referred readers to the audit workbook and gave no way to open it.
- A link the assessment writes into a report now shows as a link, not as bracketed text with its address. This covers the ruled-out names, the coverage notes left open and the mark assessment on a clearance report, the Knockout's assessment, and the same paragraphs in the portal. Bold, italic and code read the same way on both reports.
- A worldwide clearance report lists the Chinese-, Japanese- and Korean-script register equivalents it did not search as one item under "Left open", with the offer of the native-language investigation once. It listed three near-identical items.
- On a clearance report, "What happens next" now comes directly after the verdict, before the conflicts, so a reader who forwards the first pages forwards the actions too. Its words are unchanged, and the section links at the top follow the new order.
- A clearance report's "Left open" list groups its items under their state, such as "Partially covered" or "Open item", with a count for each group. Every item is still listed.
- A report's "Left open" list reads in plain words. A search not run is "Not searched", the list's heading is "Next steps & monitoring" alone, and a question from the client's request is headed "Question from the request", not by an internal label. A source left unsearched, and a full native-language search that ran only its first step, each say so in one plain sentence. Under a conflict, "If enforced:" no longer ends "for the client to consider", and the client's own marks are cited as "Search of the client's own marks."
- On a Knockout of several names, each name's page no longer repeats its full assessment in a "Read the full assessment" fold under the one it opens with.
- On clearance and Knockout reports, each finding's title is now a heading, so a screen reader can move from finding to finding, and the report's content is marked as the page's main region. A report also stops scrolling smoothly when the reader's system asks for reduced motion. The page looks the same.
- A clearance report's footer no longer ends with the "Rated under" and "Run under project" lines. They showed only when the report file was opened outside the portal. The run keeps both facts in its own record.
- On a worldwide clearance report, "Where searched" in About this request gives the number of focus territories, and the full list moves to "What was searched". Places where nothing was found read as one list of names, not a chip each with codes past twelve. "XS" reads "US state registers", and the unspecified code "ZZ" no longer appears in these lists. Each conflict's export checkbox and the conflict chart now have names a screen reader announces.
- A printed or exported report no longer ends a page on a section heading whose content starts the next page. A report's page source also no longer carries the developers' stylesheet notes, which made each report about 17 KB larger.
- A report exported to PDF now prints on A4 paper. It followed the browser's own paper setting, which could be Letter.
- Setup now picks the one AI it finds ready on the machine as the default. When the free tier's EU credential is skipped, it offers the US-only register instead of leaving none. It asks for the USPTO download key before offering to build the US index, and says a US index not built yet is only present, not that its check passed. It says nothing about the EU register when the chosen register has no EU half. `clearotron run` with nothing after it, or with `--help`, now says how to run a clearance from a job file. In the portal, a suggested search names the project when the places came from the project, and removing all of a company's places shows Worldwide. A project that lists fewer marketplaces than its company can now be saved; the company's marketplaces are still searched. A company's run limits read "Runs a day" and "Waiting at once".
- On a clearance report, the Similarity meter no longer prints an evidence word under it, matching the audit workbook. The other meters keep theirs.
- In the audit workbooks, the Knockout's long text columns are now wide enough to read. A search left over its limit no longer shows an internal identifier in its note. The Use column no longer says a website's evidence was checked against the register, and a value nobody checked now reads "not checked", as the report says.
- The audit workbook now uses the report's words. Each driver says how its value is evidenced as the report does: "verified", "not yet verified", "inferred" or "not checked", with no evidence word under Similarity. Coverage notes open with "Partially covered" or "Not searched", the main search is "main register search", and the coverage block is headed "How coverage was judged". The Knockout workbook's Audit Trail no longer shows the engine's call number, timing and OK/Degraded columns.
- In the dark theme, the outline that shows which control has keyboard focus was a dark red that was hard to see against the page, menus and dialogs. It is now a lighter red that stands out on all of them. The portal also marks its main content area, so a screen reader can jump straight to it.
- When a search's record cannot confirm whether the full-depth native-language search ran, the report's "Left open" list now says so in one plain sentence and treats that search as not done. The sentence used to be written in the engine's internal terms.
- On a worldwide clearance, the coverage line now states how many offices the register service searched and names the ordered markets it does not cover, such as "Japan, the Philippines, Indonesia and Vietnam not covered". Each of those markets is listed as not searched. The line read "registers: worldwide", whatever the service reached.

### For operators

- An installation given its own name in the brand-name setting now shows that name throughout the portal: in the logo, in the browser tab, and in every sentence that names the installation, such as "Remove from …" on the access screens. An installation that sets no name still shows Clearotron, and the sentences that said "this Clearotron" now say "Clearotron".

## 0.6.0

### New

- Searches on the Signa register now reach Brazil and Italy, so an order naming either country is searched there rather than reported as not covered.
- A Spanish or Mexican registration found on the Signa register now links to the office's own page for that registration. Brazilian and Italian registrations are cited by number.

### Fixed

- When setup stops at a refused register credential, it now says what it had already installed, instead of saying nothing was written.
- A summary panel citing a finding the search does not have, or a recommended step resting on a finding that is gone, is now sent back for correction before delivery.
- The report link in the assistant's summary of a clearance now opens the report in the portal. It used to point at an address the portal does not serve.
- In the demo, a search ordered under the default company now opens that search's finished example instead of being refused.
- The first `clearotron start` on a new install no longer warns that the reports folder is not set. It records its configuration with the folders it creates, as it already did for its services.
- A follow-up register search that fails temporarily is retried before the clearance continues. If it still fails, the report identifies the unsearched work and its recorded cause.
- When a client asks for a full-depth Japanese- or Korean-language search that this version cannot run, the report now says so in plain words.
- The assistant's summary of a Knockout batch now lists every name screened, with its report link, including a name whose data could not be saved.
- A Knockout correction can now update another screened name when the same finding or a dependent answer requires it. Those changes go to review instead of causing the correction to be discarded.
- A Knockout search now delivers each name's report when the audit workbook or one name's data file cannot be written, where before it delivered nothing. The run records which file is missing, and the report, its email and the run's record offer only the files that exist.
- A Knockout search's email now names the product as its report does. Its subject and first line say "Knockout search", where they said "Knockout trademark review".
- A Knockout search paused to recover from a failure now retains the information needed to resume automatically. Previously, missing information could leave it waiting for someone to restart it.
- A Knockout search that reaches the AI provider's usage limit while reading the register or correcting now pauses and resumes, as a clearance does. It no longer finishes without that step.
- When a Knockout search fails during a stage because a credential or configuration is invalid, it now stops retrying and sends the same failure notice as a clearance.
- Installed from a package file inside a project folder, setup and `clearotron doctor` no longer warn that a different `clearotron` is earlier on your PATH when it is the same install, and the commands they print use the plain `clearotron` name.
- The report and its email no longer flag a party named in a recommended step as unexplained when the report already shows that party among its open coverage items or its web and marketplace names.
- A recommended step that names one of your own product tiers, such as "Tier 1", no longer leads the covering email and the audit workbook to say that the action list names a party no finding identifies.
- A recheck can now flag a previously excluded record that a correction added to the report, so that flag no longer leaves the delivery marked as unchecked.
- A report no longer reads as clear when a repeated review says so while an open point found by a check still stands; it now lists that point.
- Where a web or marketplace name rests on the run's own common-law search record, the report now says so in words. It used to print that record's file name as a link that opened nothing.
- A clearance that resumes after its register cross-checks were added keeps them in its audit record.
- A clearance search that resumes now runs a step again when its saved work has no record of what it was made from. Running a register step again no longer pays again for answers the search already holds.
- A clearance interrupted just after its report was published now sends the same covering email when it resumes, with the link to download the audit workbook. Before, the resumed email left that link out.
- A Knockout search resumed without its original order now keeps each name's own classes and reference as the order gave them. Before, the resume could search a name across all the batch's classes instead.
- A Knockout search that resumes no longer searches the web again for what a filing's owner sells when it already holds that answer. Before, every resume paid for that search again.
- A Knockout search interrupted just after its report was published no longer publishes it a second time when it resumes; it delivers the report it already published, as a clearance does.
- A Knockout search that resumes after something a step read has changed, such as its plan, now runs that step again, as a clearance does. Before, it could deliver a rating of the earlier plan.
- A search that stops and resumes now continues on the register it started on, even if the register setting changed in between. If this server cannot use that register or AI engine, the search waits and resumes by itself on one that can.
- A search that stopped before its search type was settled now resumes as the search that was ordered, Knockout search included. Before, it could be delivered under the name of a search type no longer offered, or refused.
- A search that stops and resumes now finishes on the AI engine it started on, even if the engine setting changed in between. Before, a resumed search switched to whichever engine was set at the time, and its record did not say so.
- When the review flags a coverage line, a recommended step or a summary section, the correction now goes to that part by its address, not by matching words. A flag that names a finding the review was not given is sent back to the reviewer at once.
- `clearotron run` on an install with no AI or register chosen now says what is missing and how to set it up, as `clearotron doctor` does. It used to name a program nobody had chosen.
- A search gap that a run recorded twice is now listed once in its report.
- A search step that runs again, after a retry or a resume, no longer sends a web research question it already has the answer to. Before, every rerun paid for those questions again.
- Closing the terminal window that runs `clearotron start` or `clearotron demo` now stops it completely, as its banner says. It used to keep running at full processor use and leave the demo's folder behind.
- With no AI chosen, `clearotron doctor` no longer lists a program's path among what a search needs.
- When no AI is chosen, `clearotron doctor` now prints where setup installed the AI program and how to sign it in, as the guides say it does.
- When findings for the same conflict are grouped, each court decision now appears under its own finding.
- Installation settings now show the setup command for a missing engine program as a command, without the backticks around it.
- Knockout reports now call their scale the Knockout risk scale and its middle level Moderate, as clearance reports do, and clearance reports call theirs the Standard risk scale.
- Leaving New clearance before changing anything no longer asks whether to discard unsaved changes.
- New clearance now stops a search that a company's own territories cannot fill, as it already did for territories typed into the form.
- In the demo, New clearance now says that new searches are unavailable and that the example report, its audit trail and the assistant connection need no engine, instead of saying they are live right now.
- With no company store set, the assistant connection now says at start how many companies it reads from the folder that ships with the install, and which are refused, instead of warning that every real customer will be refused.

### For operators

- A run on Signa now reuses an answer it already holds instead of asking the register the same question again. Set `CLEAROTRON_SIGNA_ANSWER_MEMORY=off` to ask every time.
- When a Knockout search fails after retrying on its own, its failure notice now says how many automatic recovery attempts it made, as a clearance's does.
- When a Knockout search fails, its failure notice now says why it stopped and whether retrying can help, in the sentences a clearance's notice already uses. The requester's copy is unchanged.
- A Knockout search now keeps the order it was accepted on, as a clearance does. A batch of several marks can then be resumed from the command line without its job file; before, that resume was refused as a different matter.
- Re-rendering a published report now refuses one made by a different version of Clearotron, and leaves its saved report as it was.
- A run resumed outside the queue that pauses for an automatic retry after its report is published now resumes on its own. It used to stay paused until someone resumed it again.
- A stopped clearance now records what it spent up to the stop in the account's usage and refreshes the run list, as a Knockout search does.
- A search stopped by request now reads as stopped in the staff run list, with the reason its stop recorded. Before, it read as running until newer searches pushed it off the list.
- `clearotron update` now waits while a search is parked, as it already waited for one that is running. A search started before an update is no longer resumed after it: it ends with the usual failure notice, and nothing is asked of the register again.
- Startup messages explain which bundled profile and framework files are in use and how to select a separate configuration store.

## 0.6.0-beta.1

### Fixed

- A follow-up register search that fails temporarily is retried before the clearance continues. If it still fails, the report identifies the unsearched work and its recorded cause.
- A recommended step that names one of your own product tiers, such as "Tier 1", no longer leads the covering email and the audit workbook to say that the action list names a party no finding identifies.
- With no company store set, the assistant connection now says at start how many companies it reads from the folder that ships with the install, and which are refused, instead of warning that every real customer will be refused.

### For operators

- Startup messages explain which bundled profile and framework files are in use and how to select a separate configuration store.

## 0.6.0-beta.0

### New

- Searches on the Signa register now reach Brazil and Italy, so an order naming either country is searched there rather than reported as not covered.
- A Spanish or Mexican registration found on the Signa register now links to the office's own page for that registration. Brazilian and Italian registrations are cited by number.

### Fixed

- When setup stops at a refused register credential, it now says what it had already installed, instead of saying nothing was written.
- A summary panel citing a finding the search does not have, or a recommended step resting on a finding that is gone, is now sent back for correction before delivery.
- The report link in the assistant's summary of a clearance now opens the report in the portal. It used to point at an address the portal does not serve.
- In the demo, a search ordered under the default company now opens that search's finished example instead of being refused.
- The first `clearotron start` on a new install no longer warns that the reports folder is not set. It records its configuration with the folders it creates, as it already did for its services.
- When a client asks for a full-depth Japanese- or Korean-language search that this version cannot run, the report now says so in plain words.
- The assistant's summary of a Knockout batch now lists every name screened, with its report link, including a name whose data could not be saved.
- A Knockout correction can now update another screened name when the same finding or a dependent answer requires it. Those changes go to review instead of causing the correction to be discarded.
- A Knockout search now delivers each name's report when the audit workbook or one name's data file cannot be written, where before it delivered nothing. The run records which file is missing, and the report, its email and the run's record offer only the files that exist.
- A Knockout search's email now names the product as its report does. Its subject and first line say "Knockout search", where they said "Knockout trademark review".
- A Knockout search paused to recover from a failure now retains the information needed to resume automatically. Previously, missing information could leave it waiting for someone to restart it.
- A Knockout search that reaches the AI provider's usage limit while reading the register or correcting now pauses and resumes, as a clearance does. It no longer finishes without that step.
- When a Knockout search fails during a stage because a credential or configuration is invalid, it now stops retrying and sends the same failure notice as a clearance.
- Installed from a package file inside a project folder, setup and `clearotron doctor` no longer warn that a different `clearotron` is earlier on your PATH when it is the same install, and the commands they print use the plain `clearotron` name.
- The report and its email no longer flag a party named in a recommended step as unexplained when the report already shows that party among its open coverage items or its web and marketplace names.
- A recheck can now flag a previously excluded record that a correction added to the report, so that flag no longer leaves the delivery marked as unchecked.
- A report no longer reads as clear when a repeated review says so while an open point found by a check still stands; it now lists that point.
- Where a web or marketplace name rests on the run's own common-law search record, the report now says so in words. It used to print that record's file name as a link that opened nothing.
- A clearance that resumes after its register cross-checks were added keeps them in its audit record.
- A clearance search that resumes now runs a step again when its saved work has no record of what it was made from. Running a register step again no longer pays again for answers the search already holds.
- A clearance interrupted just after its report was published now sends the same covering email when it resumes, with the link to download the audit workbook. Before, the resumed email left that link out.
- A Knockout search resumed without its original order now keeps each name's own classes and reference as the order gave them. Before, the resume could search a name across all the batch's classes instead.
- A Knockout search that resumes no longer searches the web again for what a filing's owner sells when it already holds that answer. Before, every resume paid for that search again.
- A Knockout search interrupted just after its report was published no longer publishes it a second time when it resumes; it delivers the report it already published, as a clearance does.
- A Knockout search that resumes after something a step read has changed, such as its plan, now runs that step again, as a clearance does. Before, it could deliver a rating of the earlier plan.
- A search that stops and resumes now continues on the register it started on, even if the register setting changed in between. If this server cannot use that register or AI engine, the search waits and resumes by itself on one that can.
- A search that stopped before its search type was settled now resumes as the search that was ordered, Knockout search included. Before, it could be delivered under the name of a search type no longer offered, or refused.
- A search that stops and resumes now finishes on the AI engine it started on, even if the engine setting changed in between. Before, a resumed search switched to whichever engine was set at the time, and its record did not say so.
- When the review flags a coverage line, a recommended step or a summary section, the correction now goes to that part by its address, not by matching words. A flag that names a finding the review was not given is sent back to the reviewer at once.
- `clearotron run` on an install with no AI or register chosen now says what is missing and how to set it up, as `clearotron doctor` does. It used to name a program nobody had chosen.
- A search gap that a run recorded twice is now listed once in its report.
- A search step that runs again, after a retry or a resume, no longer sends a web research question it already has the answer to. Before, every rerun paid for those questions again.
- Closing the terminal window that runs `clearotron start` or `clearotron demo` now stops it completely, as its banner says. It used to keep running at full processor use and leave the demo's folder behind.
- With no AI chosen, `clearotron doctor` no longer lists a program's path among what a search needs.
- When no AI is chosen, `clearotron doctor` now prints where setup installed the AI program and how to sign it in, as the guides say it does.
- When findings for the same conflict are grouped, each court decision now appears under its own finding.
- Installation settings now show the setup command for a missing engine program as a command, without the backticks around it.
- Knockout reports now call their scale the Knockout risk scale and its middle level Moderate, as clearance reports do, and clearance reports call theirs the Standard risk scale.
- Leaving New clearance before changing anything no longer asks whether to discard unsaved changes.
- New clearance now stops a search that a company's own territories cannot fill, as it already did for territories typed into the form.
- In the demo, New clearance now says that new searches are unavailable and that the example report, its audit trail and the assistant connection need no engine, instead of saying they are live right now.

### For operators

- A run on Signa now reuses an answer it already holds instead of asking the register the same question again. Set `CLEAROTRON_SIGNA_ANSWER_MEMORY=off` to ask every time.
- When a Knockout search fails after retrying on its own, its failure notice now says how many automatic recovery attempts it made, as a clearance's does.
- When a Knockout search fails, its failure notice now says why it stopped and whether retrying can help, in the sentences a clearance's notice already uses. The requester's copy is unchanged.
- A Knockout search now keeps the order it was accepted on, as a clearance does. A batch of several marks can then be resumed from the command line without its job file; before, that resume was refused as a different matter.
- Re-rendering a published report now refuses one made by a different version of Clearotron, and leaves its saved report as it was.
- A run resumed outside the queue that pauses for an automatic retry after its report is published now resumes on its own. It used to stay paused until someone resumed it again.
- A stopped clearance now records what it spent up to the stop in the account's usage and refreshes the run list, as a Knockout search does.
- A search stopped by request now reads as stopped in the staff run list, with the reason its stop recorded. Before, it read as running until newer searches pushed it off the list.
- `clearotron update` now waits while a search is parked, as it already waited for one that is running. A search started before an update is no longer resumed after it: it ends with the usual failure notice, and nothing is asked of the register again.

## 0.5.1

### New

- A demo now names the command that connects an assistant other than Claude Code. Run it in a second terminal and pick the assistant.

### Fixed

- On a beta, the setup and check commands the portal names now install and run the beta, not the stable release.
- The README and the quickstart now give the beta's own install and demo commands, and the README no longer says `npx` asks only once before downloading.
- With no AI chosen, the portal no longer offers to read a brief with an AI nobody chose, and `clearotron start` says why it is off.
- Cancelling setup now says what it had already installed, instead of saying nothing was written.
- For the Legal Data Hunter case-law source, `clearotron doctor` no longer says to ask whoever provisioned it; it says the source is optional and a Full country search runs without it.
- Before the first `clearotron start`, `clearotron doctor` no longer says the install did not finish; it says `clearotron start` starts the client connector and `clearotron start --background` sets it up as a service.
- When a report's correction fixes a wrong statement about what was searched, it now keeps the true results that shared that passage.
- An assistant connected to a demo can read and explain its sample reports and can no longer start work. The connection has its own name, uses only that demo's folder, and stops working when the folder is gone.
- A demo started after `demo --once` or `demo --keep` now keeps the folder and reports those left, and says how to remove it, instead of deleting them when it closes.
- In a demo, the free preview no longer tells a connected assistant to start the search, which a demo cannot do.
- On a machine without Claude Code, the demo now says so before its connect line, which needs it.
- In a demo, the descriptions and guidance a connected assistant reads no longer tell it to start a search, which a demo cannot do.
- A demo's first screen no longer lists its services' startup details. They go to a file in the demo's folder, which the screen names. Warnings and failures still show.
- A Knockout again checks the web use of at most three owners per name, instead of every owner it marks.
- A knockout search now reads the client's own request and the goods of each filing it fetched when it rates a name.
- A Knockout search now reads the register the way a clearance does, instead of taking an equal share of 100 filings in the register's order. It looks at each name's counts and reads each list it selects in full. It narrows a crowd by the client's goods, classes and markets. It chooses near spellings, wider searches and sound-alike searches from what it read. An independent check can now send a material defect back to the rating step, and reads the corrected record again. The report lists a name's filings before its web use, and can give different risk bands to different groups of classes where the evidence divides.
- A Knockout started before a register is chosen now stops at once and names the setting it needs, instead of waiting to retry on its own.
- Setup no longer tells an install from npm to take updates with `git pull`, and the settings file it writes names the command that wrote it.
- A port chosen with `clearotron start --port` is now refused when it is busy, as a port set by its variable is, instead of being moved.
- A report now prints the search and issue dates from its own record. Republishing a report, or opening a demo's example, no longer shows today as the day it was searched or issued.
- A running search's second and third steps now read "Searching registers and common law" and "Investigating and exploring findings".
- A `clearotron start` that fails after starting its doors now stops them, instead of leaving them running.
- A run that stops now prints a `clearotron run` command to resume it, and one that waits names `clearotron run-queue --watch`, in place of a `node` path.
- A name containing AND, OR or NOT is now searched on Clarivate instead of being set aside, by searching its words in order.
- After `clearotron start --background`, `clearotron doctor` no longer warns about an unset deployment name; it says that only Clearotron's own servers set one.
- Right after setup, `clearotron doctor` no longer warns that the key revocation list cannot be read or that portal saves are refused; it says the first `clearotron start` sets both up.
- On a machine with background services, `clearotron doctor` now reports the AI, the program and the billing those services use, not what your shell happens to set.
- `clearotron doctor` now opens with whether a search can run and what stops one. Before, that answer came about halfway down its output.
- With no AI chosen, `clearotron doctor` no longer reports the program, billing or sign-in of an AI nobody chose, and `--probe-engine` spends no turn.
- `clearotron doctor` and `clearotron start` now say that a revocation list the client door cannot read makes it refuse every key; they said the opposite.
- Setup and `doctor` no longer tell you to set a register on the Installation settings page, which shows each setting but cannot change one. They tell you to re-run setup.
- Setup's opening now says that a paid register key is written on your word, because checking it would cost you. It also says that your organisation's name is the one answer you cannot skip. With no register chosen, setup's closing lines no longer suggest a first real clearance that would be refused.
- After `doctor --probe-engine` runs a test turn, its last line no longer says that nothing was written: the AI program keeps its own files from that turn.
- Setup's figure for the disk space the AI's program takes now matches what it installs.
- After a declined or failed test turn, setup now asks whether to go on without an AI. If you go back to the AI question instead, the AI you picked is the default.
- Setup's messages now name the AI as Claude or Codex, and the portal's pages by the names the portal uses, instead of the program's internal names.
- On an npm install, setup's refusal of a configuration folder inside the program no longer speaks of a checkout and `git pull`.
- Setup and the portal's settings list now say what the SerpAPI key is for: the Chinese marketplace search.
- Before its test turn, setup now says the AI is saved only once the turn works, and that the turn costs nothing while the AI is not signed in.
- Setup's sign-in steps now say to use a second terminal and which question to answer yes to, and a missing Codex sign-in is reported in plain words.
- Setup's test turn now names your AI and says how the turn is paid for, in the words of the question before it.
- `clearotron --help` and setup's closing screen now name the four processes `clearotron start` runs.
- `clearotron start` no longer says that ordering starts a search when the install cannot run one yet. It says what is missing and the command that sets it up.
- The audit workbook now lists a part as not completed when the run could not add a coverage row. It does the same when the run could not finish a machine check, or its check of the official records behind the cards. Before, the report shipped without that part and nothing said so.
- When setup installed Claude itself, the line `clearotron start` prints to connect an assistant now names that copy by its full path, so the command is found.
- The portal's connect page and `clearotron connect` now name the Claude program setup installed, so the command they give runs on a machine with no other copy.
- Installing with `npx` no longer ends with a false warning that a different `clearotron` comes earlier on the PATH.
- The demo no longer reads a pasted brief with the AI engine and no longer runs queued searches, so its portal makes no paid call; its closing lines no longer say an order commits money.
- In the demo, New clearance offers Review search again, and an order opens the finished example without asking whether to leave the page.
- Setup's closing summary now names the AI, and when no AI or register is chosen it no longer says that nothing needs running again.
- With no AI chosen, `clearotron doctor` no longer names a default AI; it says a search is refused until one is chosen, as its search check already did.
- The install guide now says, where it offers the free US register, that downloading it needs a free USPTO.gov account with ID.me identity verification.
- The install guide now gives an npm install its own commands to update, resume a run and connect an assistant, and marks the steps meant only for the source code.
- The install guide now gives the beta's global install, a removal command that removes the program, and the folder Codex's turns leave behind.
- The install guide's removal list now names the folder a tarball install creates, npm's download cache and Claude Code's own cache.
- The install guide now lists an AI among the settings a search requires, and no longer calls one AI the default.
- The install guide now takes a new reader from install and setup through the free demo to the portal, where they order their first search.
- The install guide now gives how long the sample runs in the demo took, about an hour for each clearance, instead of a figure from an older sample.
- The install guide now says that `clearotron start` runs the portal, the engine door, the client door and the worker, and that Ctrl-C stops all of them.
- The install guide now names all three ports `clearotron start` opens, says that `--port` moves all three, and says when a port in use is moved rather than refused; the README says which ports the demo opens.
- The install guide now says a demo can be signed in to and ordered from, and the README says what a demo leaves: npm's own copy of the package, and any folder `--once` or `--keep` kept.
- The README, the quickstart and the install guide now say what the SerpAPI key is for: it searches Chinese marketplaces for the native-language investigation of China, Hong Kong, Taiwan or Macau.
- The README, the quickstart and the install guide now agree that a Knockout search runs without a Perplexity key, and that the three clearance searches need one.
- Starting Clearotron or the demo no longer logs the portal's own check of the engine connection as a rejected request.
- On a first start in a terminal, the log no longer says the passphrase is not printed just above the box that prints it.
- An install that cannot run a search yet now says so on Home and on New clearance, before a search is filled in. The person who runs the install is told what is missing and the command that sets it up.
- The Installation settings page now shows an AI that was never chosen as not set, instead of showing the default as configured.
- The quickstart's link to the four searches now leads to a page that describes them.
- When an install cannot search yet, the portal, `clearotron start` and the run's log now say where the missing settings go and what to restart.
- Setup's register question no longer says there is no default beside the answer Enter picks.
- The install guide's removal list now names the folder setup installs the AI program into, the files that program keeps for itself, and the copy `npx` keeps; it no longer says the demo leaves the program behind.
- The install guide's sample settings now select Signa, the register the guide recommends, and list each register's key once.
- While a search stops, its card and the stop dialog no longer put the step's name inside a sentence. The dialog names the current step on a line of its own.
- The portal no longer shows "[object Object]" on a company's profile, sends requests that fail before a company is picked, or prints its address hint twice.
- On an npm install, `clearotron update` now says what it does there and no longer speaks of `git pull` and `npm ci`. Where it names an npm command, a beta install stays on the beta.

## 0.5.1-beta.2

### Fixed

- A Knockout again checks the web use of at most three owners per name, instead of every owner it marks.

## 0.5.1-beta.1

### Fixed

- On a beta, the setup and check commands the portal names now install and run the beta, not the stable release.
- With no AI chosen, the portal no longer offers to read a brief with an AI nobody chose, and `clearotron start` says why it is off.
- Cancelling setup now says what it had already installed, instead of saying nothing was written.
- With no AI chosen, `clearotron doctor` no longer reports the program, billing or sign-in of an AI nobody chose, and `--probe-engine` spends no turn.
- In the demo, New clearance offers Review search again, and an order opens the finished example without asking whether to leave the page.
- The install guide now gives the beta's global install, a removal command that removes the program, and the folder Codex's turns leave behind.
- When an install cannot search yet, the portal, `clearotron start` and the run's log now say where the missing settings go and what to restart.
- Setup's register question no longer says there is no default beside the answer Enter picks.
- The portal no longer shows "[object Object]" on a company's profile, sends requests that fail before a company is picked, or prints its address hint twice.

## 0.5.1-beta.0

### New

- A demo now names the command that connects an assistant other than Claude Code. Run it in a second terminal and pick the assistant.

### Fixed

- The README and the quickstart now give the beta's own install and demo commands, and the README no longer says `npx` asks only once before downloading.
- For the Legal Data Hunter case-law source, `clearotron doctor` no longer says to ask whoever provisioned it; it says the source is optional and a Full country search runs without it.
- Before the first `clearotron start`, `clearotron doctor` no longer says the install did not finish; it says `clearotron start` starts the client connector and `clearotron start --background` sets it up as a service.
- When a report's correction fixes a wrong statement about what was searched, it now keeps the true results that shared that passage.
- An assistant connected to a demo can read and explain its sample reports and can no longer start work. The connection has its own name, uses only that demo's folder, and stops working when the folder is gone.
- A demo started after `demo --once` or `demo --keep` now keeps the folder and reports those left, and says how to remove it, instead of deleting them when it closes.
- In a demo, the free preview no longer tells a connected assistant to start the search, which a demo cannot do.
- On a machine without Claude Code, the demo now says so before its connect line, which needs it.
- In a demo, the descriptions and guidance a connected assistant reads no longer tell it to start a search, which a demo cannot do.
- A demo's first screen no longer lists its services' startup details. They go to a file in the demo's folder, which the screen names. Warnings and failures still show.
- A knockout search now reads the client's own request and the goods of each filing it fetched when it rates a name.
- A Knockout search now reads the register the way a clearance does, instead of taking an equal share of 100 filings in the register's order. It looks at each name's counts and reads each list it selects in full. It narrows a crowd by the client's goods, classes and markets. It chooses near spellings, wider searches and sound-alike searches from what it read. An independent check can now send a material defect back to the rating step, and reads the corrected record again. The report lists a name's filings before its web use, and can give different risk bands to different groups of classes where the evidence divides.
- A Knockout started before a register is chosen now stops at once and names the setting it needs, instead of waiting to retry on its own.
- Setup no longer tells an install from npm to take updates with `git pull`, and the settings file it writes names the command that wrote it.
- A port chosen with `clearotron start --port` is now refused when it is busy, as a port set by its variable is, instead of being moved.
- A report now prints the search and issue dates from its own record. Republishing a report, or opening a demo's example, no longer shows today as the day it was searched or issued.
- A running search's second and third steps now read "Searching registers and common law" and "Investigating and exploring findings".
- A `clearotron start` that fails after starting its doors now stops them, instead of leaving them running.
- A run that stops now prints a `clearotron run` command to resume it, and one that waits names `clearotron run-queue --watch`, in place of a `node` path.
- A name containing AND, OR or NOT is now searched on Clarivate instead of being set aside, by searching its words in order.
- After `clearotron start --background`, `clearotron doctor` no longer warns about an unset deployment name; it says that only Clearotron's own servers set one.
- Right after setup, `clearotron doctor` no longer warns that the key revocation list cannot be read or that portal saves are refused; it says the first `clearotron start` sets both up.
- On a machine with background services, `clearotron doctor` now reports the AI, the program and the billing those services use, not what your shell happens to set.
- `clearotron doctor` now opens with whether a search can run and what stops one. Before, that answer came about halfway down its output.
- `clearotron doctor` and `clearotron start` now say that a revocation list the client door cannot read makes it refuse every key; they said the opposite.
- Setup and `doctor` no longer tell you to set a register on the Installation settings page, which shows each setting but cannot change one. They tell you to re-run setup.
- Setup's opening now says that a paid register key is written on your word, because checking it would cost you. It also says that your organisation's name is the one answer you cannot skip. With no register chosen, setup's closing lines no longer suggest a first real clearance that would be refused.
- After `doctor --probe-engine` runs a test turn, its last line no longer says that nothing was written: the AI program keeps its own files from that turn.
- Setup's figure for the disk space the AI's program takes now matches what it installs.
- After a declined or failed test turn, setup now asks whether to go on without an AI. If you go back to the AI question instead, the AI you picked is the default.
- Setup's messages now name the AI as Claude or Codex, and the portal's pages by the names the portal uses, instead of the program's internal names.
- On an npm install, setup's refusal of a configuration folder inside the program no longer speaks of a checkout and `git pull`.
- Setup and the portal's settings list now say what the SerpAPI key is for: the Chinese marketplace search.
- Before its test turn, setup now says the AI is saved only once the turn works, and that the turn costs nothing while the AI is not signed in.
- Setup's sign-in steps now say to use a second terminal and which question to answer yes to, and a missing Codex sign-in is reported in plain words.
- Setup's test turn now names your AI and says how the turn is paid for, in the words of the question before it.
- `clearotron --help` and setup's closing screen now name the four processes `clearotron start` runs.
- `clearotron start` no longer says that ordering starts a search when the install cannot run one yet. It says what is missing and the command that sets it up.
- The audit workbook now lists a part as not completed when the run could not add a coverage row. It does the same when the run could not finish a machine check, or its check of the official records behind the cards. Before, the report shipped without that part and nothing said so.
- When setup installed Claude itself, the line `clearotron start` prints to connect an assistant now names that copy by its full path, so the command is found.
- The portal's connect page and `clearotron connect` now name the Claude program setup installed, so the command they give runs on a machine with no other copy.
- Installing with `npx` no longer ends with a false warning that a different `clearotron` comes earlier on the PATH.
- The demo no longer reads a pasted brief with the AI engine and no longer runs queued searches, so its portal makes no paid call; its closing lines no longer say an order commits money.
- Setup's closing summary now names the AI, and when no AI or register is chosen it no longer says that nothing needs running again.
- With no AI chosen, `clearotron doctor` no longer names a default AI; it says a search is refused until one is chosen, as its search check already did.
- The install guide now says, where it offers the free US register, that downloading it needs a free USPTO.gov account with ID.me identity verification.
- The install guide now gives an npm install its own commands to update, resume a run and connect an assistant, and marks the steps meant only for the source code.
- The install guide's removal list now names the folder a tarball install creates, npm's download cache and Claude Code's own cache.
- The install guide now lists an AI among the settings a search requires, and no longer calls one AI the default.
- The install guide now takes a new reader from install and setup through the free demo to the portal, where they order their first search.
- The install guide now gives how long the sample runs in the demo took, about an hour for each clearance, instead of a figure from an older sample.
- The install guide now says that `clearotron start` runs the portal, the engine door, the client door and the worker, and that Ctrl-C stops all of them.
- The install guide now names all three ports `clearotron start` opens, says that `--port` moves all three, and says when a port in use is moved rather than refused; the README says which ports the demo opens.
- The install guide now says a demo can be signed in to and ordered from, and the README says what a demo leaves: npm's own copy of the package, and any folder `--once` or `--keep` kept.
- The README, the quickstart and the install guide now say what the SerpAPI key is for: it searches Chinese marketplaces for the native-language investigation of China, Hong Kong, Taiwan or Macau.
- The README, the quickstart and the install guide now agree that a Knockout search runs without a Perplexity key, and that the three clearance searches need one.
- Starting Clearotron or the demo no longer logs the portal's own check of the engine connection as a rejected request.
- On a first start in a terminal, the log no longer says the passphrase is not printed just above the box that prints it.
- An install that cannot run a search yet now says so on Home and on New clearance, before a search is filled in. The person who runs the install is told what is missing and the command that sets it up.
- The Installation settings page now shows an AI that was never chosen as not set, instead of showing the default as configured.
- The quickstart's link to the four searches now leads to a page that describes them.
- The install guide's removal list now names the folder setup installs the AI program into, the files that program keeps for itself, and the copy `npx` keeps; it no longer says the demo leaves the program behind.
- The install guide's sample settings now select Signa, the register the guide recommends, and list each register's key once.
- While a search stops, its card and the stop dialog no longer put the step's name inside a sentence. The dialog names the current step on a line of its own.
- On an npm install, `clearotron update` now says what it does there and no longer speaks of `git pull` and `npm ci`. Where it names an npm command, a beta install stays on the beta.

## 0.5.0

### New

- A clearance now stops running follow-up searches after 120, and delivers its report with what it has read.
- Searches now also use OpenAI's GPT-6.1 Terra.
- Searches on the Signa register now reach Spain and Mexico, so an order naming either country is searched there rather than reported as not covered.

### Fixed

- Faults the final checks find in a finding's own summary sentence, a short entry, or a grouped line are now corrected before delivery. Before, they shipped as found.
- The delivery email for a result the review could not sign off now lists the report's "Only you can close these" items.
- A clearance on the Signa register no longer loses searches to a brief rate limit; it waits as long as the register asks and searches again.
- A clearance on the Claude engine no longer stops with a false "not signed in" message before the search begins, while the Claude sign-in is being renewed.
- On the Codex engine, a clearance no longer sees temporary files that another clearance left on the same machine.
- A report's copy for the client is no longer held back when a live finding shares its mark and owner with a finding the review withdrew.
- A clearance on the Codex engine no longer stops as if signed out when the Codex sign-in fails to renew for a moment.
- The engine's strongest model now decides whether a wider register search is worth running, so a conflict only a wider search finds is less likely to be skipped.
- Reports no longer show "Nothing found" in "Where it stands" for a country the register could not search; that country is left out.
- A search with more similar marks than can be read now narrows step by step, and stops once the lists it has read answer it.
- A record whose register lookup failed or came back empty no longer counts as retrieved; the clearance fetches the record again, or says it could not.
- When a register search fails, the report's coverage still lists the other crowded searches whose results were not all read, instead of leaving them out.
- When a clearance fails, its chat notice now goes to the person who asked for it, with a copy to the operator.
- A finding added by a late correction now appears with its own card in the delivered report.
- A finding registered in several countries now shows under each of them in "Where it stands". Before, only its first country showed it, and the others could read "Nothing found".
- A clearance no longer repeats a finished step because a web lookup inside it timed out.
- When a report groups filings of one conflict into one finding, the final checks now ask for a wrong goods claim to be corrected in the text the finding shows.
- When a repeated search re-ranks register records after the report is written, the report now says how many and makes a clear result conditional; the audit trail gives their final ranking.
- A report no longer counts a main market as read in a crowded search when the narrower search by goods left that market's register out.
- The audit workbook no longer calls a name an unidentified party when the report identifies it, or when it is a territory such as the UAE.
- The audit workbook no longer says that a machine check on the report did not pass when no check had failed.
- The audit workbook no longer records a correction as checked when the review after it did not complete, and shows that review as not completed.
- The report and the audit workbook now say a record was "retrieved from the register" rather than "read". The workbook's summary explains what that means.
- A search the register refused is now recorded with the register's own reason, and a search the engine itself declined to send is no longer reported as a register error.
- A register record the engine decided to keep as background now appears in the report's context table, instead of being left out of it.
- A clearance whose register search cannot finish, such as one that keeps timing out, now delivers its report instead of ending with none.
- A clearance repaired after a failure now keeps the original order, including who sent it and their instructions, instead of rebuilding a partial one.
- A clearance that resumes after a pause is now held to the same standard as one that never paused: a live registration identical or near-identical to the mark makes its result conditional, and the report says so, only when the report it delivers leaves that registration unaddressed.
- A clearance resumed after an interruption now searches the territories the order named, not the account's default markets.
- A search that cannot be shown to have run is now listed as not searched, and the report is still delivered.
- When the search for an owner's use of a mark could not run, the report no longer says that search found nothing.
- A conflict the review sends back for correction can now be reported as a finding; the correction could previously change only findings already in the report.
- A register record the engine placed on the watchlist now appears in the audit trail with its reason, instead of being left out.
- A wider register search is no longer set aside because a narrower search returned a short list; the engine now weighs what each waiting search could add to the advice and records the reason for each.
- A citation of a finding the review withdrew, in the report's summary panel or methodology, is now sent back for correction before delivery.
- A result made conditional only by legal steps that a later correction withdraws now reads clear again, once the review of that correction accepts it and nothing else is outstanding.
- A result is no longer held at conditional because a wider search that was rightly withheld was asked for again; such a result can now read clear, and its goods category reads as searched.
- A crowded search already answered by the lists read so far no longer appears among the report's coverage limits; its count is still recorded.
- When the report's writing step is interrupted, the next attempt continues from the findings it had already finished instead of starting again.
- An overview that cites a finding no longer in the report is now sent back for correction before delivery, and flagged for the reviewing lawyer if the citation remains.
- Reports can set aside an identical mark registered for unrelated goods, recording the reason in the audit workbook instead of listing it as a finding.
- A clearance that searched common law or the United Kingdom is no longer flagged as claiming a search it did not run.
- A report's list of conditions now shows each legal step as the last correction before delivery left the step, not as first written.
- `clearotron doctor` no longer suggests deployment names to copy, and no longer warns about an unset one on a machine that runs no services.
- The audit workbook no longer lists the same open search twice, once in the report's words and once as a follow-up row with a shortened title.
- Knockout ratings now weigh the earlier filings found for the mark itself, and a clearance's register review now follows the ranking of results made before it, so some ratings change.
- Knockout reports no longer carry two standing caveats. The caveat on a conditional result stays.
- A resumed clearance no longer shows the false line "A machine check on the report did not pass".
- A register record that a repeated search finds after the results were ranked is now ranked and reviewed before the report is written. If that cannot be done, the report is still delivered, and it counts the record among those left open. Before, such a record could be left out of the ranking, the review, and the report.
- A clearance no longer stops without a report when register records it retrieved are still unaddressed at the end; the report is delivered, states once how many remain unaddressed, and makes a clear result conditional.
- The reviewing lawyer's open questions no longer say a coverage line was removed when a correction gave it the new title the review asked for.
- Searches on the Signa register now ask for each goods statement in full, so a report weighs an owner's whole goods rather than the first 280 characters.
- When a late correction adds, changes, or withdraws a finding, the answers in the report's summary panel are now checked against that finding and updated where they rest on it.
- The Audit Trail now says in plain words why a search was not carried out.
- After a late correction, the Audit Trail delivered with the report is rebuilt to match the corrected result, open questions included; if the Audit Trail cannot be rebuilt, the earlier one is withheld, and the audit workbook is still built from the current findings.
- The Audit Trail now lists each register record set aside while the results were ranked, with the reason given.
- The install guide now says that `clearotron start` uses the passphrase sign-in. It no longer says that the command refuses to start without a sign-in provider.
- The package now includes the quickstart guide that the README and the install guide link to.
- On a crowded field, the report is written from the work the clearance has already done, without reading every register record again.
- The lawyer's report now says why a search was not carried out: the register refused it for the day and a later clearance can repeat it, or the register cannot run that kind of search at all.
- The review now sees every conflict set aside while the report was written, with the reason given, and can send one back for correction.
- When two parties use the same name without a registration, the report keeps a finding for each, instead of keeping only the last one saved.
- For a European Union order, the audit workbook now names every national register that was not searched, instead of only the first few.

### For operators

- On the Signa register, follow-up searches now send spellings as lists, so a clearance makes fewer requests.
- When a client door is not up, `clearotron start` now says why, and that the portal and the engine door are unaffected.

## 0.5.0-beta.10

### Fixed

- When a report groups filings of one conflict into one finding, the final checks now ask for a wrong goods claim to be corrected in the text the finding shows.
- A report no longer counts a main market as read in a crowded search when the narrower search by goods left that market's register out.
- The audit workbook no longer calls a name an unidentified party when the report identifies it, or when it is a territory such as the UAE.
- The audit workbook no longer says that a machine check on the report did not pass when no check had failed.
- The audit workbook no longer records a correction as checked when the review after it did not complete, and shows that review as not completed.
- A result made conditional only by legal steps that a later correction withdraws now reads clear again, once the review of that correction accepts it and nothing else is outstanding.
- `clearotron doctor` no longer suggests deployment names to copy, and no longer warns about an unset one on a machine that runs no services.
- The install guide now says that `clearotron start` uses the passphrase sign-in. It no longer says that the command refuses to start without a sign-in provider.
- The package now includes the quickstart guide that the README and the install guide link to.

## 0.5.0-beta.9

### Fixed

- A clearance on the Claude engine no longer stops with a false "not signed in" message before the search begins, while the Claude sign-in is being renewed.
- A clearance on the Codex engine no longer stops as if signed out when the Codex sign-in fails to renew for a moment.
- A report's list of conditions now shows each legal step as the last correction before delivery left the step, not as first written.
- The audit workbook no longer lists the same open search twice, once in the report's words and once as a follow-up row with a shortened title.
- The reviewing lawyer's open questions no longer say a coverage line was removed when a correction gave it the new title the review asked for.
- Searches on the Signa register now ask for each goods statement in full, so a report weighs an owner's whole goods rather than the first 280 characters.
- When a late correction adds, changes, or withdraws a finding, the answers in the report's summary panel are now checked against that finding and updated where they rest on it.
- For a European Union order, the audit workbook now names every national register that was not searched, instead of only the first few.

## 0.5.0-beta.8

### New

- Searches on the Signa register now reach Spain and Mexico, so an order naming either country is searched there rather than reported as not covered.

### Fixed

- A conflict the reviewing step sends back for correction can now be reported as a finding; the correction could previously change only findings already in the report.

## 0.5.0-beta.7

### Fixed

- When deciding whether a wider register search is worth running, the engine now uses its strongest model, so a conflict found only by a wider search is no longer skipped.
- A search the register refused is now recorded with the register's own reason, and a search the engine itself declined to send is no longer reported as a register error.
- A run repaired after a failure now keeps the original order, including who sent it and their instructions, instead of rebuilding a partial one.
- An overview that cites a finding no longer in the report is now sent back for correction before delivery, and flagged for the reviewing lawyer if the citation remains.
- The audit now states in plain words why each unsearched question was not carried out.
- The reviewing step now sees every conflict the writer set aside, with the writer's reason, and can send one back for correction.

## 0.5.0-beta.6

### Fixed

- A clearance on the Signa register no longer loses searches to a brief rate limit; it waits as long as the register asks and searches again.
- A clearance resumed after an interruption now searches the territories the order named, not the account's default markets.
- A wider register search is no longer set aside because a narrower search returned a short list; the engine now weighs what each waiting search could add to the advice and records its reason.
- The lawyer's report now says why a search was not carried out: the register refused it for the day and a later run can repeat it, or the register cannot run that kind of search at all.

## 0.5.0-beta.5

### New

- Searches now use the latest models: Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5, and OpenAI's GPT-6.1 Sol, GPT-6.1 Terra and GPT-6 Luna.

### Fixed

- When a register search fails, the report's coverage still accounts for the unread searches beside it, instead of leaving them out.
- When the search for an owner's use of a mark could not run, the report no longer says that search found nothing.
- A register entry the engine placed on the watchlist now appears in the audit trail with its reason, instead of being left out.
- A citation of a finding the review withdrew, in the report's summary panel or methodology, is now sent back for correction before delivery.
- A clearance that searched common law or the United Kingdom is no longer flagged as claiming a search it did not run.
- When two parties use the same name without a registration, the report keeps a finding for each, instead of keeping only the last one saved.

## 0.5.0-beta.4

### Fixed

- On the Codex engine, a clearance no longer sees temporary files that another clearance left on the same machine.
- A report's copy for the client is no longer held back when a live finding shares its mark and owner with a finding the review withdrew.
- A register entry the engine decided to keep as background now appears in the report's context table, instead of being left out of it.
- When the report's writing step is interrupted, the next attempt continues from the findings it had already finished instead of starting again.
- On a crowded field, the report is written from the work the clearance has already done, without reading every register result again.

## 0.5.0-beta.3

### Fixed

- The delivery email for a result the review could not sign off now lists the report's "Only you can close these" items.
- When a clearance fails, its chat notice now goes to the person who asked for it, with a copy to the operator.
- A clearance no longer repeats a finished step because a web lookup inside it timed out.
- A clearance whose register search cannot finish, such as one that keeps timing out, now delivers its report instead of ending with none.
- A search that cannot be shown to have run is now listed as not searched, and the report is still delivered.
- Reports can set aside an identical mark registered for unrelated goods, recording the reason in the audit workbook instead of listing it as a finding.

## 0.5.0-beta.2

### Fixed

- Reports no longer show "Nothing found" in "Where it stands" for a country the register could not search; that country is left out.
- A finding registered in several countries now shows under each of them in "Where it stands". Before, only its first country showed it, and the others could read "Nothing found".

## 0.5.0-beta.1

### Fixed

- A search with more similar marks than can be read now narrows step by step, and stops once the lists it has read answer it. Before, it could keep searching far past what the advice needed.
- A crowded search that the lists already read have answered no longer appears among the report's coverage limits. Its count is still recorded.

### For operators

- A clearance now stops asking further follow-up searches after 120, and delivers its report with what it has read.
- On the Signa register, follow-up searches now send spellings as lists, so a clearance makes fewer requests.

## 0.5.0-beta.0

### Fixed

- Faults the final checks find in a finding's own summary sentence, a short entry or a grouped line are now corrected before delivery. Before, they shipped as found.
- A record whose register lookup failed, or came back empty, no longer counts as retrieved. The clearance now fetches it again, or says it could not.
- A finding added by a late correction now appears with its own card in the delivered report.
- A repeated search can change the ranking after the report was written, too late to rewrite the report. The report now says how many register records were re-ranked, and that the audit trail gives their final ranking. A clear result becomes conditional.
- The report and the audit workbook now say a record was "retrieved from the register" rather than "read". The workbook's summary explains what that means.
- A clearance that resumes after a pause is now held to the same standard as one that never paused. The conditions on its result are those that apply to the report it delivers. A live registration identical or near-identical to the mark that the report leaves unaddressed makes the result conditional, and the report says so. One the clearance's own final pass answers no longer does.
- A result is no longer held at conditional just because a wider search that was rightly withheld was asked for again. Such a result can now read clear, and its goods category reads as searched.
- Knockout ratings now weigh the earlier filings found for the mark itself. The register review follows the same ranking of results as the step before it, so some ratings change.
- Knockout reports no longer carry two standing caveats. The caveat on a conditional result stays.
- A resumed clearance no longer shows the false line "A machine check on the report did not pass".
- A register record that a repeated search finds after the results were ranked is now ranked and reviewed before the report is written. If that cannot be done, the report is still delivered, and it counts the record among those left open. Before, such a record could be left out of the ranking, the review and the report.
- A clearance no longer stops without a report when register records it retrieved are still unaddressed at the end. The report is delivered, a clear result becomes conditional, and the report states once how many records remain open.
- After a late correction, the Audit Trail delivered with the report describes the corrected result, and its open questions agree with it. If it cannot be rebuilt, the earlier Audit Trail is withheld rather than shown as current. The audit workbook is still built from the current findings.
- The Audit Trail now lists each register record set aside while the results were ranked, with the reason given.

### For operators

- When a client door is not up, `clearotron start` now says what is true of it. Before, it gave the queue worker's advice, or pointed to output it never printed.

## 0.4.1

### Before you upgrade

- if you installed Codex yourself, update it to 0.159.0 or newer first. Older copies cannot use GPT-6.1 Sol, and searches on the OpenAI engine would stop at their first step.

### New

- `npx clearotron mcp` starts Clearotron's MCP server for an assistant; with no install it answers from the demo's sample runs, and says so.
- Searches now use the latest models: Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5, and OpenAI's GPT-6.1 Sol and GPT-6 Luna. Installing or updating Clearotron brings the Claude and Codex programs up to versions that can use them.

### Fixed

- On a crowded register search, the step that writes the findings no longer runs out of time and stops the search without a report.
- A connection library is updated to close a reported weakness in how sign-in details could be sent.
- A clearance started from a connected assistant under the Generic default now appears on Clearances when you choose Generic. Before, it showed only under All companies.
- A crowded clearance on the Codex engine no longer stops before its report.
- A register count or record that could not be fetched no longer shows the program's error message to a client. This covers the knockout workbook's count notes, the knockout report and a clearance finding card. Each shows the line the report already uses for something left open.
- A knockout's completion message and email now give its rating, or the highest rating when several names were screened. They no longer use the term 'worst band'.
- A client whose mark is written in another script, such as Greek, Cyrillic or Chinese, now receives the link to the report. Before, the email arrived without one.
- In rare cases, a report repaired just before delivery listed one conflict as two findings. Its last finding also lost its full write-up. The conflict now stays one finding, and every finding keeps its write-up.
- A clearance no longer stops before its report when findings link to an office's own page instead of the register record.
- A report repaired just before delivery keeps its coverage notes, such as a script that was not searched, in the report and the audit workbook.
- A report's conditions no longer include an internal note about the search's own checking steps.
- A clearance no longer reports a search as missing, or lowers a clear result, when the same search had already run under another entry.
- A search too broad for the register to count is no longer reported as one that could not be run. The report shows it as too large to read, with the register's own figure.
- Reports no longer say a search "did not finish and must be re-run" when a name's non-Latin form was in fact searched. They no longer make a conclusion depend on reviewing records the search had already read in full. Knockout reports now list every territory you ordered.
- The audit workbook no longer warns that the depth rules were applied to nothing on a clearance whose narrative is written in sections. Those rules govern per-finding write-ups, and such a narrative has none.
- An order for the European Union now also searches each member state's own trade mark register, at no extra search cost. A national registration — in France, for example — is now found by an EU search.
- On Signa, a crowded search over several spellings now counts each spelling alone, so a rare spelling is no longer reported as crowded.
- Every clearance uses the same web search whichever engine runs it; the engines' own web search is switched off.
- Every live identical or near-identical mark a register search finds is now placed in the report or set aside with its reason.
- The account connector's decision timeline no longer lists the engine's internal bookkeeping events.
- The address `clearotron start` and `clearotron demo` print for a client's assistant now answers as soon as it is printed.
- The account connector now lists a knockout search's review step, and no longer says the search makes two research calls per name.
- The audit workbook's coverage summary names each area in words, not the engine's identifiers.
- Two different names written in Greek, Cyrillic or Chinese characters, or differing only in an accented letter, can now be screened in one knockout. Before, they were refused as duplicates.
- Findings rated medium risk or higher are now checked for the owner's actual use in the same way on every company's risk ladder. That same search looks for the owner's record of oppositions and disputes, so "Likely to enforce" carries a rating instead of "not checked".

### For operators

- A stopped run no longer leaves behind a working folder linked to the Codex sign-in; leftovers are removed the next time Codex runs.

## 0.4.1-beta.6

### Fixed

- A clearance no longer reports a search as missing, or lowers a clear result, when the same search had already run under another entry.
- The account connector's decision timeline no longer lists the engine's internal bookkeeping events.
- The account connector now lists a knockout search's review step, and no longer says the search makes two research calls per name.

## 0.4.1-beta.5

### Fixed

- A report's conditions no longer include an internal note about the search's own checking steps.
- Every live identical or near-identical mark a register search finds is now placed in the report or set aside with its reason.

### For operators

- A stopped run no longer leaves behind a working folder linked to the Codex sign-in; leftovers are removed the next time Codex runs.

## 0.4.1-beta.4

### Fixed

- Every clearance uses the same web search whichever engine runs it; the engines' own web search is switched off.

## 0.4.1-beta.3

### Fixed

- A crowded clearance on the Codex engine no longer stops before its report.

## 0.4.1-beta.2

### Fixed

- A clearance no longer stops before its report when findings link to an office's own page instead of the register record.

## 0.4.1-beta.1

### New

- `npx clearotron mcp` starts Clearotron's MCP server for an assistant; with no install it answers from the demo's sample runs, and says so.

### Fixed

- A report repaired just before delivery keeps its coverage notes, such as a script that was not searched, in the report and the audit workbook.
- A search too broad for the register to count is no longer reported as one that could not be run. The report shows it as too large to read, with the register's own figure.
- On Signa, a crowded search over several spellings now counts each spelling alone, so a rare spelling is no longer reported as crowded.
- The address `clearotron start` and `clearotron demo` print for a client's assistant now answers as soon as it is printed.
- The audit workbook's coverage summary names each area in words, not the engine's identifiers.

## 0.4.1-beta.0

### Before you upgrade

- if you installed Codex yourself, update it to 0.159.0 or newer first. Older copies cannot use GPT-6.1 Sol, and searches on the OpenAI engine would stop at their first step.

### New

- Searches now use the latest models: Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5, and OpenAI's GPT-6.1 Sol and GPT-6 Luna. Installing or updating Clearotron brings the Claude and Codex programs up to versions that can use them.

### Fixed

- A connection library is updated to close a reported weakness in how sign-in details could be sent.
- A clearance started from a connected assistant under the Generic default now appears on Clearances when you choose Generic. Before, it showed only under All companies.
- A register count or record that could not be fetched no longer shows the program's error message to a client. This covers the knockout workbook's count notes, the knockout report and a clearance finding card. Each shows the line the report already uses for something left open.
- A knockout's completion message and email now give its rating, or the highest rating when several names were screened. They no longer use the term 'worst band'.
- A client whose mark is written in another script, such as Greek, Cyrillic or Chinese, now receives the link to the report. Before, the email arrived without one.
- In rare cases, a report repaired just before delivery listed one conflict as two findings. Its last finding also lost its full write-up. The conflict now stays one finding, and every finding keeps its write-up.
- Reports no longer say a search "did not finish and must be re-run" when a name's non-Latin form was in fact searched. They no longer make a conclusion depend on reviewing records the search had already read in full. Knockout reports now list every territory you ordered.
- The audit workbook no longer warns that the depth rules were applied to nothing on a clearance whose narrative is written in sections. Those rules govern per-finding write-ups, and such a narrative has none.
- An order for the European Union now also searches each member state's own trade mark register, at no extra search cost. A national registration — in France, for example — is now found by an EU search.
- Two different names written in Greek, Cyrillic or Chinese characters, or differing only in an accented letter, can now be screened in one knockout. Before, they were refused as duplicates.
- Findings rated medium risk or higher are now checked for the owner's actual use in the same way on every company's risk ladder. That same search looks for the owner's record of oppositions and disputes, so "Likely to enforce" carries a rating instead of "not checked".

## 0.4.0

### Before you upgrade

- a new operator key must now name the tools it may use, for example `--verbs start_run,stop_run`. Keys already issued keep working.
- setup and `clearotron doctor` now ask for a newer Claude Code, because the older one quietly serves an earlier model generation.

### New

- A knockout search now also asks whether each name is already in use in the client's field, such as a game character or a drink.
- Searching by judgment.
- This release changes how a clearance decides what to search. Until now the engine followed fixed rules: a set number of spellings, a fixed list of stores, a stop after the first identical mark. Fixed rules are fast and cheap, but they miss things. On a recent matter, a lawyer's review found marks the engine had counted but never read, and others it had raised that did not matter.
- So the approach changes. Wherever the engine holds a pile of results, it now looks at what is there and decides what a lawyer would raise. It carries that forward and writes down what it set aside, and why. Nothing is dropped silently. Every wider search, every spelling set aside and every store left out appears in the audit workbook with its reason.
- What you will notice:
- Searches widen where it could change the advice, and narrow where it cannot.
- Near spellings no buyer would confuse with the mark are set aside, with the reason recorded.
- Searches in other scripts run only in markets that file marks in that script.
- A large company's register is read for the marks that share the searched name. The rest is counted, not fetched.
- Marketplace searches cover the stores that sell the client's goods, and say which stores were left out and why.
- The report no longer opens with the internal reviewer's notes. They reach the reviewing lawyer separately.
- A large marketplace search no longer fails because its results were too big to return in one piece.
- Where a company's framework rates through named inputs, the report shows them beside each band.
- A word on regressions. While testing this line we found two. A crowded search failed before delivering its report, and a knockout's ratings moved one step away from the lawyer's. Both were caught by running the same matters against a lawyer's answers, and both are fixed here. Every build is now tested that way before it ships. We are tuning for three things at once: a report that is right the first time, delivered fast, at a sensible cost. They pull against each other, and each release is our best current balance.
- Clearotron runs natively on Windows, from PowerShell: no WSL2, no Git and no administrator rights.
- Global preliminary, multi-country and full country searches now search the web in more depth and keep more results from each search.
- The meaning and reputation search now asks the questions the matter's framing names, in the languages whose markets matter. Where the framing names none, the report says no meaning search ran.

### Fixed

- over the network, an operator key can no longer start a what-if that its assistant is not shown.
- the portal refuses a change sent from another website, or from another app on the same computer, including a sign-in.
- reports and their cover emails no longer carry the open-question rows or the internal review note. Both were written for the lawyer checking a run rather than the client reading the result, and they stay with the run record.
- In a crowded field, the search now reads the spellings a lawyer would raise, rather than the ones that fit under a record limit.
- When a knockout's search for filings fails, the report and the audit workbook no longer show the raw error.
- On Windows, a failed finding card no longer shows as covered in the audit workbook.
- When a search could not be made, the report says so instead of giving a wrong reason.
- A register search limited to the client's goods now searches every other office when one office cannot filter by goods.
- a right the report keeps is no longer dropped because other registrations of the same right were ruled out.
- A knockout search no longer drops a store listing or fan wiki page its web search found; the rating now reads every result.
- A knockout's audit workbook also lists a part that failed as a whole, such as its filings listing or plain-language review. A filing shown without its link now says why.
- on a Mac, `clearotron start` no longer offers to run in the background, which only works on Linux.
- on a Mac, a search step could write into Clearotron's own protected folders by naming them in a different letter case. Those writes are now refused.
- A register search that times out across many countries is asked again in smaller parts; one that still times out is reported as incomplete.
- on the OpenAI engine, Codex's own sandbox no longer refuses the register searches a clearance runs.
- Reports no longer show a gap in coverage when a search was skipped because an identical one had already run.
- the audit workbook's What was searched tab no longer shows a web or marketplace search that found similar listings as clean.
- Worldwide searches are no longer narrowed to an account's default territories, and results too crowded to read in full are no longer reported clean.
- A report no longer offers a native-language investigation to a client who ordered one, and says when that investigation was not completed.
- When a knockout's lookup of a filing owner fails, its read now says the lookup did not answer, instead of saying it found nothing.
- Clarivate clearances no longer count look-alike spellings that mix Latin with Greek or Cyrillic letters as searches that could not be completed.
- closing the window that runs `clearotron start` now stops Clearotron. Before, it kept running in the background.
- Creating a company in the portal no longer stops with a request to run a git command.
- a full country search's report no longer says court decisions were searched when that search failed or its source was down.
- A new company starts with no marketplaces. The company page offers the usual ones to add, and a company with none is still searched on the general web.
- Opposition windows appear again on register records, and renewal dates are read from where the register now publishes them.
- opening a report no longer contacts any font service; the report carries its typeface, now Plus Jakarta Sans, inside itself.
- searches no longer reuse earlier results.
- Knockouts on the Signa register now say how many register hits the listed filings were drawn from.
- Clearances on the Signa register no longer search look-alike spellings that mix Latin with Greek or Cyrillic letters; those searches found only unrelated marks.
- skipped searches are no longer shown as unfinished in the report.
- The audit workbook now lists, on Coverage & gaps, any part of a report that could not be completed on the run. A knockout's Audit Trail also lists an owner lookup that got no answer.
- on the OpenAI engine, a Full country search now reads case law from CourtListener and Legal Data Hunter, not EUR-Lex alone.
- setup, `clearotron doctor` and the start of every search now check that the engine can write a file where a search writes its results.
- The operator tool no longer accepts instructions, which never reached the run; a call sending them is refused.
- on the OpenAI engine, the tool that reads web pages now refuses addresses on the server's own network, such as cloud metadata addresses.
- Expiry dates appear again on US trademark records, which had been left blank since the register moved where it publishes them.

### For operators

- a revoked key stops working even where no revocation list was set up, because every connector now reads the install's own list.
- a run now records the version of the engine program that served it, and whether that version is older than this release asks for. A search that ran on an old copy can be identified afterwards.
- on the Anthropic engine, a search can no longer read the install's settings or other private files.
- stages on the Anthropic engine can no longer run commands on the server; every tool that runs a command is removed from them.
- on the OpenAI engine with Codex's sandbox on, the commands a search runs can no longer read the install's settings or other private files.
- Clarivate clearances no longer fetch a record, or repeat a count, search or owner lookup, that the same run already made.
- Knockouts on Signa and Clarivate take their name and close-variation counts from the listing, so each is asked of the register once.
- each stage's AI program now receives only the settings it needs, and never the key that signs access keys.
- the old default agent name is gone from the product. An install upgrading from a version before 0.2.2 must set its own agent name to keep seeing its earlier runs.
- the background worker no longer receives the key that signs access keys. Run `clearotron start --background` once to update an installed worker.

## 0.4.0-beta.3

### Before you upgrade

- setup and `clearotron doctor` now ask for a newer Claude Code, because the older one quietly serves an earlier model generation.

### Fixed

- Reports no longer show a gap in coverage when a search was skipped because an identical one had already run.
- Opposition windows appear again on register records, and renewal dates are read from where the register now publishes them.
- Expiry dates appear again on US trademark records, which had been left blank since the register moved where it publishes them.

## 0.4.0-beta.2

### New

- A knockout search now also asks whether each name is already in use in the client's field, such as a game character or a drink.
- Searching by judgment.
- This release changes how a clearance decides what to search. Until now the engine followed fixed rules: a set number of spellings, a fixed list of stores, a stop after the first identical mark. Fixed rules are fast and cheap, but they miss things. On a recent matter, a lawyer's review found marks the engine had counted but never read, and others it had raised that did not matter.
- So the approach changes. Wherever the engine holds a pile of results, it now looks at what is there and decides what a lawyer would raise. It carries that forward and writes down what it set aside, and why. Nothing is dropped silently. Every wider search, every spelling set aside and every store left out appears in the audit workbook with its reason.
- What you will notice:
- Searches widen where it could change the advice, and narrow where it cannot.
- Near spellings no buyer would confuse with the mark are set aside, with the reason recorded.
- Searches in other scripts run only in markets that file marks in that script.
- A large company's register is read for the marks that share the searched name. The rest is counted, not fetched.
- Marketplace searches cover the stores that sell the client's goods, and say which stores were left out and why.
- The report no longer opens with the internal reviewer's notes. They reach the reviewing lawyer separately.
- A large marketplace search no longer fails because its results were too big to return in one piece.
- Where a company's framework rates through named inputs, the report shows them beside each band.
- A word on regressions. While testing this line we found two. A crowded search failed before delivering its report, and a knockout's ratings moved one step away from the lawyer's. Both were caught by running the same matters against a lawyer's answers, and both are fixed here. Every build is now tested that way before it ships. We are tuning for three things at once: a report that is right the first time, delivered fast, at a sensible cost. They pull against each other, and each release is our best current balance.
- Clearotron runs natively on Windows, from PowerShell: no WSL2, no Git and no administrator rights.
- Global preliminary, multi-country and full country searches now search the web in more depth and keep more results from each search.
- The meaning and reputation search now asks the questions the matter's framing names, in the languages whose markets matter. Where the framing names none, the report says no meaning search ran.

### Fixed

- In a crowded field, the search now reads the spellings a lawyer would raise, rather than the ones that fit under a record limit.
- When a knockout's search for filings fails, the report and the audit workbook no longer show the raw error.
- On Windows, a failed finding card no longer shows as covered in the audit workbook.
- When a search could not be made, the report says so instead of giving a wrong reason.
- A register search limited to the client's goods now searches every other office when one office cannot filter by goods.
- a right the report keeps is no longer dropped because other registrations of the same right were ruled out.
- A knockout search no longer drops a store listing or fan wiki page its web search found; the rating now reads every result.
- A knockout's audit workbook also lists a part that failed as a whole, such as its filings listing or plain-language review. A filing shown without its link now says why.
- on a Mac, `clearotron start` no longer offers to run in the background, which only works on Linux.
- on a Mac, a search step could write into Clearotron's own protected folders by naming them in a different letter case. Those writes are now refused.
- A register search that times out across many countries is asked again in smaller parts; one that still times out is reported as incomplete.
- on the OpenAI engine, Codex's own sandbox no longer refuses the register searches a clearance runs.
- the audit workbook's What was searched tab no longer shows a web or marketplace search that found similar listings as clean.
- Worldwide searches are no longer narrowed to an account's default territories, and results too crowded to read in full are no longer reported clean.
- A report no longer offers a native-language investigation to a client who ordered one, and says when that investigation was not completed.
- When a knockout's lookup of a filing owner fails, its read now says the lookup did not answer, instead of saying it found nothing.
- a full country search's report no longer says court decisions were searched when that search failed or its source was down.
- opening a report no longer contacts any font service; the report carries its typeface, now Plus Jakarta Sans, inside itself.
- searches no longer reuse earlier results.
- skipped searches are no longer shown as unfinished in the report.
- The audit workbook now lists, on Coverage & gaps, any part of a report that could not be completed on the run. A knockout's Audit Trail also lists an owner lookup that got no answer.
- on the OpenAI engine, a Full country search now reads case law from CourtListener and Legal Data Hunter, not EUR-Lex alone.
- setup, `clearotron doctor` and the start of every search now check that the engine can write a file where a search writes its results.
- The operator tool no longer accepts instructions, which never reached the run; a call sending them is refused.
- on the OpenAI engine, the tool that reads web pages now refuses addresses on the server's own network, such as cloud metadata addresses.

### For operators

- on the Anthropic engine, a search can no longer read the install's settings or other private files.
- stages on the Anthropic engine can no longer run commands on the server; every tool that runs a command is removed from them.
- on the OpenAI engine with Codex's sandbox on, the commands a search runs can no longer read the install's settings or other private files.
- each stage's AI program now receives only the settings it needs, and never the key that signs access keys.
- the old default agent name is gone from the product. An install upgrading from a version before 0.2.2 must set its own agent name to keep seeing its earlier runs.
- the background worker no longer receives the key that signs access keys. Run `clearotron start --background` once to update an installed worker.

## 0.4.0-beta.1

### Fixed

- Clarivate clearances no longer count look-alike spellings that mix Latin with Greek or Cyrillic letters as searches that could not be completed.
- Knockouts on the Signa register now say how many register hits the listed filings were drawn from.
- Clearances on the Signa register no longer search look-alike spellings that mix Latin with Greek or Cyrillic letters; those searches found only unrelated marks.

### For operators

- Clarivate clearances no longer fetch a record, or repeat a count, search or owner lookup, that the same run already made.
- Knockouts on Signa and Clarivate take their name and close-variation counts from the listing, so each is asked of the register once.

## 0.4.0-beta.0

### Before you upgrade

- a new operator key must now name the tools it may use, for example `--verbs start_run,stop_run`. Keys already issued keep working.

### Fixed

- over the network, an operator key can no longer start a what-if that its assistant is not shown.
- the portal refuses a change sent from another website, or from another app on the same computer, including a sign-in.
- closing the window that runs `clearotron start` now stops Clearotron. Before, it kept running in the background.
- Creating a company in the portal no longer stops with a request to run a git command.
- A new company starts with no marketplaces. The company page offers the usual ones to add, and a company with none is still searched on the general web.

### For operators

- a revoked key stops working even where no revocation list was set up, because every connector now reads the install's own list.

## 0.3.3

### New

- a search whose identical-mark question returns a count rather than a list now narrows that question until the register gives a list, and reads it.
- It previously left that question unread and searched the wider families instead — compounds, foreign-script forms, neighbour lists — which is where the reading time went.
- the words a search is narrowed to can now be chosen while the search is running, not only when it is first planned.
- a search can cover a further category the client's own goods reach, added with a stated reason.

### Fixed

- a run can name a Fable model by its published id, not only by the tier word, which used to fail outright.
- the coverage table names the goods words of a search narrowed by goods, so it no longer reads the same as the main search.
- the portal's run list shows a run's rating, never the reviewer's sign-off word, while the run is still in progress.
- naming an exact Claude model now runs that model, instead of quietly following the tier to a newer one.
- a list of names searched on Signa is now searched one name at a time, so one crowded name no longer stops the rest.
- a register search the provider refuses as too wide is disclosed at once, with its size, instead of pausing the run to retry it.
- the audit workbook now says when a surface refused a search and why, instead of reading the same as one never run.
- the audit workbook now lists each wider register search the engine chose not to run, with the reason it gave.
- a register search that fails on a provider error is tried once more in the run before it is disclosed as not searched.
- a run now records the tier it asked for, not a model version nobody chose. The report still names the model that ran.
- A two-letter mark's register searches, including those narrowed by the client's goods, now run instead of failing where the register's substring search needs three characters.
- a long list of names searched on Clarivate is now split into searches it accepts, not one it refuses as too wide.
- setup and doctor now report a Claude program too old for the models a search asks for, instead of passing it as fine.
- on the OpenAI engine, setup and `doctor --probe-engine` now catch a machine where codex refuses every tool call, before any search is paid for.
- A search that meets it stops after one attempt and names the setting that fixes it.
- a common-law search no longer repeats a finished stage because its write-up lacked one exact status word.
- Each coverage status is now recorded as data rather than read from the wording.
- doctor no longer ticks a billing mode on a machine where no engine program resolves; it states it as information.
- the identical mark is now read first on every search, before any wider question is asked.
- a search request that describes the goods using the older wording now records those goods. It previously recorded none, so nothing downstream could narrow by what the matter actually covers.
- a search can now be narrowed by what the goods are, which it could not be before. The step that chooses the search words had no way to hand them back, so every search ran without them.
- the worker now reports itself alive throughout a search, not only between searches. Its liveness file went stale for the whole of a long search. A check reading it would call a healthy search dead, and might stop it.
- setup confirms a pasted key by its length alone, so no part of a key reaches a captured install log.
- setup installs a version of the Claude program new enough to run the current top-tier model, which older versions refuse.
- a territory name that no register can answer is now reported as an uncovered gap instead of being searched.
- the assistant's run summary names the rating again, where it had printed "[object object]" in its place.
- the clearance list is now requested at the same time as your sign-in details, instead of waiting for them.
- the delivery email, run list and assistant now give the rating and the report's own conclusion. None of them says a matter is on hold.

### For operators

- the run record now distinguishes a question the search step never answered from one it answered with "nothing applies". They previously looked identical, so a step that could not answer looked like a matter with nothing to say.
- the published package now has a recorded size budget. Nothing about what ships changes; growth past a margin fails the build and names the largest files.

## 0.3.3-beta.1

### Fixed

- a run can name a Fable model by its published id, not only by the tier word, which used to fail outright.
- the portal's run list shows a run's rating, never the reviewer's sign-off word, while the run is still in progress.
- naming an exact Claude model now runs that model, instead of quietly following the tier to a newer one.
- a run now records the tier it asked for, not a model version nobody chose. The report still names the model that ran.
- setup and doctor now report a Claude program too old for the models a search asks for, instead of passing it as fine.
- setup installs a version of the Claude program new enough to run the current top-tier model, which older versions refuse.
- the assistant's run summary names the rating again, where it had printed "[object object]" in its place.

## 0.3.3-beta.0

### New

- a search whose identical-mark question returns a count rather than a list now narrows that question until the register gives a list, and reads it.
- It previously left that question unread and searched the wider families instead — compounds, foreign-script forms, neighbour lists — which is where the reading time went.
- the words a search is narrowed to can now be chosen while the search is running, not only when it is first planned.
- a search can cover a further category the client's own goods reach, added with a stated reason.

### Fixed

- the coverage table names the goods words of a search narrowed by goods, so it no longer reads the same as the main search.
- a list of names searched on Signa is now searched one name at a time, so one crowded name no longer stops the rest.
- a register search the provider refuses as too wide is disclosed at once, with its size, instead of pausing the run to retry it.
- the audit workbook now says when a surface refused a search and why, instead of reading the same as one never run.
- the audit workbook now lists each wider register search the engine chose not to run, with the reason it gave.
- a register search that fails on a provider error is tried once more in the run before it is disclosed as not searched.
- A two-letter mark's register searches, including those narrowed by the client's goods, now run instead of failing where the register's substring search needs three characters.
- a long list of names searched on Clarivate is now split into searches it accepts, not one it refuses as too wide.
- on the OpenAI engine, setup and `doctor --probe-engine` now catch a machine where codex refuses every tool call, before any search is paid for.
- A search that meets it stops after one attempt and names the setting that fixes it.
- a common-law search no longer repeats a finished stage because its write-up lacked one exact status word.
- Each coverage status is now recorded as data rather than read from the wording.
- doctor no longer ticks a billing mode on a machine where no engine program resolves; it states it as information.
- the identical mark is now read first on every search, before any wider question is asked.
- a search request that describes the goods using the older wording now records those goods. It previously recorded none, so nothing downstream could narrow by what the matter actually covers.
- a search can now be narrowed by what the goods are, which it could not be before. The step that chooses the search words had no way to hand them back, so every search ran without them.
- the worker now reports itself alive throughout a search, not only between searches. Its liveness file went stale for the whole of a long search. A check reading it would call a healthy search dead, and might stop it.
- setup confirms a pasted key by its length alone, so no part of a key reaches a captured install log.
- a territory name that no register can answer is now reported as an uncovered gap instead of being searched.
- the clearance list is now requested at the same time as your sign-in details, instead of waiting for them.
- the delivery email, run list and assistant now give the rating and the report's own conclusion. None of them says a matter is on hold.

### For operators

- the run record now distinguishes a question the search step never answered from one it answered with "nothing applies". They previously looked identical, so a step that could not answer looked like a matter with nothing to say.
- the published package now has a recorded size budget. Nothing about what ships changes; growth past a margin fails the build and names the largest files.

## 0.3.2

### Before you upgrade

- A billing setting Clearotron does not recognise now stops a search before it starts, where it used to bill the subscription. Run `clearotron doctor` after upgrading.
- On a Claude install, a cloud's own switch left on, such as `CLAUDE_CODE_USE_FOUNDRY`, now stops a search unless `CLEAROTRON_AI_BILLING=cloud`.
- reports left waiting in the delivery folder's old name are found and sent again. Nothing needs moving, and none is sent twice.
- security fixes now go to the current stable as a new stable, and to the current beta on a best-effort basis. Older versions receive none.
- the folder a finished report waits in while it is sent has been renamed. If you have never set that folder yourself, nothing needs moving. Reports already waiting in the old folder are still sent.

### New

- A knockout search now delivers the engine's own assessment and findings alongside the report, as a full clearance already did.
- A report states whether the local-language investigation ran at the depth configured for the matter.
- Each search in your list now says which of the four searches it was.
- A report table that continues past the right edge now shows a scrollbar, so it is clear there is more to see.
- a worldwide search names the register service that searches it, on the New clearance form and on the report's coverage line.
- Pay for Claude through your own Google Cloud, Microsoft Azure or Amazon Bedrock account with `CLEAROTRON_AI_BILLING=cloud`. Tested on Microsoft Azure; Google Cloud and Amazon Bedrock use the Claude program's own settings.
- Each run records which cloud account paid for it, and `clearotron doctor` names the cloud account it charges.
- Setup asks how Claude is paid for, and for a cloud account asks which cloud and checks it with one turn.
- `clearotron start`, when no billing is set, names a cloud account for Claude beside a subscription and an API key.
- `clearotron start --background` carries the cloud account's settings to the background services.
- `clearotron doctor` says how the background services pay, and warns when your own configuration sets a different way of paying.
- Global config's Engine row names the cloud account that pays, and turns red, naming the setting to change, when searches would be refused.
- `clearotron connect --base <folder>` connects an assistant to a running demo, minting its key and naming its door in one step.
- If a restart does not help the background services find the reasoning program, `clearotron doctor` says how to point them at it.
- `clearotron doctor --probe-engine` tries Claude with the cloud settings in Clearotron's settings file, the Amazon keys included, as a search does.
- a register search can now be narrowed to the goods and services a filing actually covers, not only the numbered grouping it was filed under.
- A common word in a busy grouping returns more filings than any search can read through. Narrowing by what each filing covers reaches the ones that matter.
- searches no longer spend queries on owner portfolios guessed before any filing had been read. Owners now come from the filings a search returns.
- A report can now show how much was searched to reach its answer. It records the names read and cleared, the records read in each country, and the checks made. Countries where nothing was found are included.
- an installation can name its administrator contact, a mail or web address, and Preferences links "Clearotron administrator" to it.
- Preferences carries the top bar's blur button, and the blur now stays as you left it in this browser, reloads included.
- Global config is now Installation settings, with one sign-in row, the engine's own web search under Engine, and providers grouped by category.
- a provider needing action says what it needs in a few words and links its setup guide, instead of naming settings and files.
- About lists its facts in one card, and its source link reads as the repository's name, with the build just above.
- the sign-in page leads with one line, "This Clearotron signs in one person: you.", and keeps the reset and sign-on steps under Administrator help.
- Searches no longer look up ordinary English words one letter away from the mark that sound different, such as CODE beside CORE.
- a report's header labels both of its dates, searched and issued, with Ask AI and Export beside them as two buttons.
- Ask AI on a report offers four questions, and opens Claude with the one you pick typed in, ready for you to send.
- Use your AI is now Connect your AI, and shows whether your assistant is connected, folding the setup steps away once it is.
- after Set it up on a report's Ask AI, Connect your AI offers a button back to that report once your assistant connects.
- where your installation offers another way to connect, Connect your AI keeps those steps in a closed fold under the sign-in steps.
- The sign-in command from setup, `clearotron doctor` and a starting search names the copy setup installed, which is not on the PATH.
- Setup's test turn tries Claude with the cloud settings in Clearotron's settings file, the Amazon keys included, as a search does.
- A clearance report carries a section strip along the top, so a reader can jump to the findings, the next steps or what was searched.
- The new clearance form now offers every country a supported register can search, not a fixed list of 37.
- A knockout report has an Export button, so anyone who opens the file can save it as a PDF.
- A knockout report carries a section strip along the top, so a reader can jump to the conflicts, the filings or the next steps.
- Claude steps run on the newest Opus and Sonnet as soon as they ship, unless a setting holds a tier at one model.
- Setup offers to install the reasoning program your engine uses. Before it asks, it says how much space the program takes and how to remove it.
- Setup asks which AI should run your searches, Claude or Codex, and says what it found on this computer.
- Claude Code or the Codex CLI already on the machine is still used first. `clearotron update` keeps the installed one current, and `clearotron doctor` says which copy runs, and its version when the program reports one.
- Outside Windows, in demo mode, `clearotron doctor` points to setup to install the reasoning program.
- When the reasoning program cannot be found, Global config's Engine row and the search screen name the setup command that installs it.
- The report a client opens has been redrawn. It opens with what was asked, then the rating with its reasons, then the conflicts. What a search is and is not is no longer narrated at length.
- A finding's full detail shows the goods as the register recorded them, and the record's own dates. This is on a full country search.
- A knockout report closes with what happens next. The paragraph moves out of the long read rather than being repeated.
- A report opened in the portal now follows the portal's light or dark theme, and changes with it straight away.
- Each report names the models that did the work, including those behind the Chinese, Japanese and Korean language steps.
- Through a cloud account, a report names the Claude model or its tier, never your organisation's own name for its deployment.
- When a cloud account refuses the credentials, setup, `clearotron doctor` and a starting search name that cloud and the settings to check.
- on Clearances, Ask AI sits in each row's "···" menu beside Retire, leaving the Open button alone in its column.
- every name on Clearances has an Open button in one column, and a name re-read while a search waits still shows its latest report's risk.
- groups on Clearances say how many of their names' searches are queued, and retire and ungroup sit in each row's menu.
- Company settings opens in the rail into Profile, Projects and Search templates.
- Projects and Search templates lead with New project and New template, and all three Company settings pages offer + New company.
- Profile folds what each risk band means and the search variant calculation, keeping the framework, its bands and its settings in view.
- Profile and New company mark the legal name Required and every other field Optional.
- Save on Profile checks the settings and saves them in one press, with no separate Check.
- default classes on Profile and New company are added by typing a number or a word, and are shown by name.
- archiving a project, and retiring or bringing back a search template, are in each row's menu.
- New company uses the same cards and tags as Profile, and asks for a key only when the name cannot make one.
- Home's in-flight band breaks the count down into running, paused and queued instead of one total.
- a running card carries the standing quote for its search — "usually 1.5 to 2.5 h" — and says "taking longer than usual" past it.
- New clearance is one form, top to bottom, and selects the search that fits the places and names entered, saying why.
- the review before a search starts lists the registers to search, the goods, native-language coverage, the turnaround and the searches left today.
- stopping a clearance offers "Stop after this step" or "Stop now", and the button names the one chosen.
- saved set-ups are called search templates, and New clearance applies one from a dropdown and says what it sets.
- New clearance and Clearances show one allowance line, in the same words, once five or fewer searches are left.
- People explains each permission word under the list, and an address listed with nothing set reads "View reports", which is what it can do.
- adding a person says they also need access through the organisation's sign-in service, and the button that grants it reads Give access.
- before anything is chosen, Give access says the choice is also what the person's AI assistant can see.
- People, its two forms and the other pages in the avatar menu name themselves in the top bar, with the avatar highlighted.
- A report's section strip sits under its Reads and fills in as you scroll, marking each section you have reached; a click still jumps.

### Fixed

- A demo started in the background with `npx` now stops completely when that `npx` is stopped, freeing its three ports and removing its folder.
- When a mark contains the client's own registered house mark, the search now leaves that part out of the conflict analysis. It does so only once the register shows the client owns it.
- A conditional verdict whose conditions are all kept in the run record no longer shows an empty "conditional on" line. The rating word stands alone.
- A country named in words now reaches its register, and naming one in words and by code no longer counts as two places.
- A search that failed can be picked up again with its codename alone. The command the engine prints when a search stops no longer names a job file that is no longer on the machine.
- A knockout report no longer scrolls sideways on a phone when a finding cites a long web address.
- The demo lists the door an assistant uses first, and a key refused at the wrong door is told the right door's address.
- a knockout report's Registers counted row reads "186 registers, on" the register service, without a list of territories folded under it.
- A knockout no longer asks the model what to do with each name, so each name's read keeps to the findings and the rating.
- A knockout's per-name read no longer carries a next-step section the model wrote. It is removed before delivery instead of the batch being sent back to rewrite it, so knockouts finish sooner.
- A knockout search now covers the territories the form is showing you, rather than searching the whole world instead of them.
- A new clearance recommends and preselects a search when the form is showing your company's own territories. It previously offered none and said no search was picked, beside a summary naming those same countries.
- A report or email now links only to web addresses; anything else shows as plain text. A refused sign-in says why in fixed words, without repeating the sign-in service's own error text.
- A report no longer says the local-language investigation did not run when the run's own record shows it did.
- A meaning search that could not be completed now appears in the report's coverage as an open item. Before, only the audit workbook listed it.
- On a phone, the rights-holder panel now shows a scrollbar when its rows run past the right edge.
- "Web and marketplace names" lists names again. Readings of what a mark means are carried by the connotation section, where they were already stated in full.
- when a register reports only that it holds more than a figure, the knockout counts table and workbook show that figure, not "not available".
- Preliminary searches on one register now report the registered marks the assessment found, instead of a register section left empty.
- A search whose register assessment cannot be recorded now stops with an error instead of delivering a report silent on the register.
- A report's section links now sit in the header and stay on screen while you read, instead of scrolling away.
- A report no longer reads "Case-law research could not be completed for ." when the search covered a register that does not publish per-country records.
- A report opened on a phone fits the screen instead of scrolling sideways.
- On a knockout report, the risk band marker no longer overlaps the words above it.
- A running clearance's card and row show the stage it is in now, including a step back during a correction pass.
- A knockout search that is running says it usually takes 5 to 10 minutes. It previously showed 1.5 to 2.5 hours, which is how long a full clearance takes.
- A running search now reports the stage it is on, not the last one finished, so progress no longer appears to go backwards.
- A running search says which step it is on, such as "Register sweeps", rather than "Register sweeps · 3 of 9". How many steps a search has varies with what it needs to do, so the number did not mean what it looked like.
- A knockout report no longer states, for each name, whether that name should proceed to a full clearance search. It reports what the screen found.
- A multi-country search no longer refuses to start on a form that is already showing the territories it will search. When you have not chosen territories yourself, the form shows your company's own and the search uses those.
- A new clearance form now opens with one line saying what to do. It no longer shows two warning panels about work you have not started.
- A new clearance now offers only the territories your register can search. Before, it offered countries your register cannot reach, and choosing one stopped the search from starting.
- You can now remove one of your company's default territories on the clearance form. Before, if your register could not search one of them, nothing on that screen let you take it off and carry on.
- A clearance that completed all but one or two of its local-language searches now delivers the report. Before, a single search that did not complete threw the whole clearance away, including the fifty-nine that had run. The report says which term's search was short.
- A report now gives the specific reason each name was set aside. Before, every such name carried the same general sentence, and the reason the search actually recorded for it was not shown.
- A report workbook's source links no longer raise a false vocabulary advisory in the publish log.
- A run's summary and its delivery email now give the rating and the report's own sentence. The internal delivery-check word no longer appears.
- A search naming a territory your trademark register does not cover is now refused before it starts, and says which territory to remove. Before, the search ran and that territory was reported as not searched at the end.
- When a register search did not finish, the verdict's condition no longer names the engine's internal label for the unfinished part.
- Worldwide searches on a register that keeps no record archive now show how many register records were read and in which countries.
- A report produced before this version no longer shows a second section menu inside the portal, unreadable in the dark theme.
- A report now lists every part of the search that was left open. One with a short name could be hidden by another line that happened to mention the same word. The overall result was never affected, only the list of what remained open.
- Searches of a named company's own trademark portfolio now run on every register. On one register they were refused before the search was sent, and the report told the reader those holdings could not be reached.
- After upgrading, existing companies, past clearances and queued searches stay visible, with no folder to rename and no company file to edit.
- A company file that cannot be read no longer empties the company list; that company is named with the reason instead.
- A report's answers to your instructions now show one line each, with the rest of each answer behind a fold.
- each finding's "Ask AI about this finding" button in a report now opens Ask AI, with that finding's number in the question.
- An install that pays with an API key and runs as background services now hands the services its key. Before, every search stopped after it was ordered.
- A subscription install signed in with a long-lived token from `claude setup-token` now hands that token to its background services.
- `clearotron start` now reports a billing setting that would stop every search, such as an API key that is not set. `clearotron doctor` also checks the settings the background services read.
- The portal's health check no longer includes an internal error message when the instructions store cannot be read. The message goes to the service log instead.
- The lines for connecting an AI assistant now work when a folder name contains spaces, and the Codex settings block now works on Windows.
- Connect your AI now sits last in the sidebar, under Company settings. It used to sit second, directly under Home.
- The demo now opens by saying what it shows, without internal diagnostics or a Node warning, and its knockout sample states the rating it reached.
- `clearotron doctor` and `clearotron start --background` look for Claude Code or the Codex CLI on the PATH the background services use. They used to say every search would be refused on a machine whose searches found the program and ran.
- When a background service's unit and its settings file set the same value, `clearotron doctor` and `clearotron connect` take the file's, as systemd does.
- `clearotron doctor` and `clearotron connect` read a doubled percent sign (`%%`) in a background service's unit as one, as systemd does.
- `doctor` now says the client door's access log has entries, instead of claiming it is being written.
- When the background services found the reasoning program and this machine cannot, `clearotron doctor` now suggests installing it here with setup. It used to suggest installing it where the services could already see it.
- `doctor` no longer describes another program on the client door's port as this install's door. It says only that a process holds the port.
- After installing, the README, quickstart and install guide run every command through the `clearotron` you installed, so a beta install stays on the beta.
- A knockout report ordered for named countries now lists those countries under Registers counted, instead of a count of the provider's registers.
- The README, quickstart and install guide now give one way to install, and their commands work as written.
- A report made before this summer, reopened today, states its conditions in the same words as a new one.
- Claude's steps no longer tell you to ignore an authentication warning, and copy the address and the key with separate buttons.
- Setup's register question offers "None for now", and setup no longer names checkout-only commands or promises a login shell that cannot find `clearotron`.
- The sign-in page names the install's one user, and the passphrase reset, key issue and doctor each say what they are for.
- The forward-decisions section of a clearance report is headed "What happens next", as the approved design heads it.
- The new clearance form no longer repeats in paragraphs what each product row and each place already say.
- On a phone, the list of clearances can now be scrolled sideways to read its columns. Before, the risk word was printed on top of the date and names broke in the middle of a word.
- on a phone, the list of clearances made the whole page slide sideways instead of scrolling the table. The table now scrolls on its own and the page stays put.
- on a narrow window the buttons at the end of each clearance row pushed the page sideways, and every date broke onto two lines. The buttons now fit the space they are given and the date stays on one line.
- The conditions listed on a report are now written in plain legal English, matching the summary line above them. One condition could previously appear as an internal engine note with counts and identifiers in it.
- A delivered report's conditions now carry only the conditions written for the client. The reviewer's own notes stay in the run record.
- The connect lines name the exact Node your install runs on, and an older Node gets one plain line instead of a crash.
- On one register the "Filings containing the name" figure counted only identical filings. A report could therefore show a field as far less crowded than it really is. That column now asks the register the question its label promises. Where a register cannot answer a given kind of search, the figure is reported as unavailable rather than filled in from a narrower one.
- The demo no longer leaves copies of its samples in your temp directory, including when it is stopped mid-way.
- In a source checkout without a built portal, `npx clearotron demo` stops and names the build command instead of opening a portal with no pages.
- The demo now removes its folder when you close it, as described. Pass --keep to keep the folder and its reports.
- A search covering a very large number of register records could finish with no findings document at all. Those records are now accounted for in fixed batches instead of all at once. An interrupted attempt resumes from the records still outstanding, rather than starting again.
- Once the client's own registered element is set aside, searches added later in the run no longer search it again.
- Knockout reports no longer print a caveat line under the register counts table.
- `clearotron start` and `demo` no longer write the sign-in passphrase into a log or file; off a terminal they name the reset command.
- the portal now says it is loading while your clearances arrive, instead of showing an empty page that reads as nothing found.
- The exported PDF no longer prints a collapsed arrow above sections that are already fully open.
- When an API key is refused, setup, `clearotron doctor` and a starting search name the key to check, rather than asking for a sign-in.
- When you have used all of today's searches, the screen names the person to ask for another. On an installation with no name set it read "ask your the operator contact to run this one for you".
- Running the test suite no longer leaves demo copies in the machine's temporary directory.
- Running the test suite on a clone whose portal build is out of date no longer rebuilds it and fails the first run.
- Running the test suite no longer writes an access-log line under your home folder, and a stopped demo leaves no empty folders behind.
- A mark whose official record could not be retrieved is no longer listed as a condition on the verdict. The report still names it where the search's coverage is set out.
- A report's verdict now lists every condition it is conditional on. It used to name the first and close with "(and 2 more)". The rest sat in a separate list below it, so a reader could see that conditions existed without reading them.
- On WSL, the Windows connect line names your Linux distribution, or says plainly to fill it in, instead of leaving it out.
- Installs inside WSL now show a second setup command, for an assistant running inside WSL as well as one on Windows.
- a clearance report's "What was searched" section shows register totals, counts per country and a link to the audit workbook, as designed.
- An assistant connected with nothing configured is now told which settings are missing, instead of being shown an empty list of searches.
- New clearance no longer marks a company's saved territories as not available on a register that covers them.
- on a phone, a table wider than the screen, such as Clearances or People, keeps its sideways scrollbar at the bottom of the screen.
- The Ask AI panel now points at the button that opened it, and that button shows when it is open. Pressing "Ask AI about this finding" a second time closes the panel.
- on a wide screen, the Clearances columns take the widths of the approved design, with a quarter of the table for each row's buttons.
- Clearances no longer scrolls sideways on a wide screen with a full list, and a long risk word no longer runs into its date.
- on a narrow window, Clearances no longer splits a risk word such as "Manageable" in two or runs a group's status into its risk.
- the counts on Clearances count names, so the total over the table matches the company headings.
- a stopped clearance says no report will be produced and that its completed work stays readable through Ask AI.
- clicking Company settings in the side menu a second time closes its pages again, and a third click opens them.
- Permitted searches on Profile names each search template the way Search templates does, instead of printing its key.
- Default search depth and the Builds on column name each search once instead of twice.
- saving changes to a search template returns to Search templates without warning that the changes were not saved.
- Connect your AI sits at the bottom of the portal's side menu, just above Collapse, where it stays whatever the window's height.
- a stopping card now says finished work stays readable, instead of only what was lost.
- a clearance just ordered is shown as queued and waiting for a slot, instead of as started.
- New clearance no longer asks for the name twice when it opens with a search already picked for a company.
- the composer and the review step say what a search spends in searches, replacing an effort meter that carried no unit.
- People's activity panel no longer reads as a list of who has access; it is called Recent activity and says what it counts.
- Recent activity on People names each company instead of printing its internal key.
- when the company list cannot load, screens no longer narrow to one default company, and a company whose settings cannot be read is named.
- The documentation says organisation for who owns an installation and company for whose names are cleared, never client, customer or tenant.
- The README now opens with a company clearing its own names, and describes the law-firm setup after it.
- The Goods or services field no longer carries a line explaining it; the field itself is unchanged and still optional.
- For a Global preliminary search, the bar at the foot of New clearance now says worldwide, not the company's own territories.
- Every screen says organisation for who owns the installation and company for whose names are cleared. The same thing is no longer called an account on one screen, a client on the next and a brand on a third.
- On WSL, the "on this computer" connect line now says its command is for an assistant on the Windows side. It no longer invites a paste inside the WSL terminal, where it cannot work.

### For operators

- Resuming a failed search by its codename now works without the original job file, and refuses by name when the run's record is incomplete.
- The connector access log now records what happened to each call, and records calls that were refused as well as calls that got through. A line also names which door took the call, so a client key and a staff session can be told apart. Before, a call was recorded only as having been made, and a refused one left no line at all. `doctor` now names where that log is being written. It reads that from the service's own settings, not from the shell you are typing in.
- `clearotron start --background` names each setting on which `~/.env` and Clearotron's settings disagree, such as a rotated key, without printing values. It adds only settings `~/.env` lacks and never replaces one, so change a setting in both files.
- the offline test suite runs in four parallel shards, so a change is checked in about a quarter of the time it used to take.

## 0.3.2-beta.15

### New

- a register search can now be narrowed to the goods and services a filing actually covers, not only the numbered grouping it was filed under.
- A common word in a busy grouping returns more filings than any search can read through. Narrowing by what each filing covers reaches the ones that matter.
- searches no longer spend queries on owner portfolios guessed before any filing had been read. Owners now come from the filings a search returns.

### Fixed

- A run's summary and its delivery email now give the rating and the report's own sentence. The internal delivery-check word no longer appears.
- A report's answers to your instructions now show one line each, with the rest of each answer behind a fold.
- A delivered report's conditions now carry only the conditions written for the client. The reviewer's own notes stay in the run record.
- the portal now says it is loading while your clearances arrive, instead of showing an empty page that reads as nothing found.

## 0.3.2-beta.14

### Fixed

- The lines for connecting an AI assistant now work when a folder name contains spaces, and the Codex settings block now works on Windows.
- The demo now opens by saying what it shows, without internal diagnostics or a Node warning, and its knockout sample states the rating it reached.
- A knockout report ordered for named countries now lists those countries under Registers counted, instead of a count of the provider's registers.

## 0.3.2-beta.13

### Fixed

- A conditional verdict whose conditions are all kept in the run record no longer shows an empty "conditional on" line. The rating word stands alone.
- A running clearance's card and row show the stage it is in now, including a step back during a correction pass.
- The portal's health check no longer includes an internal error message when the instructions store cannot be read. The message goes to the service log instead.
- `doctor` no longer describes another program on the client door's port as this install's door. It says only that a process holds the port.
- The connect lines name the exact Node your install runs on, and an older Node gets one plain line instead of a crash.
- The demo no longer leaves copies of its samples in your temp directory, including when it is stopped mid-way.
- Running the test suite no longer leaves demo copies in the machine's temporary directory.
- On WSL, the Windows connect line names your Linux distribution, or says plainly to fill it in, instead of leaving it out.

## 0.3.2-beta.12

### New

- `clearotron connect --base <folder>` connects an assistant to a running demo, minting its key and naming its door in one step.
- A report's section strip sits under its Reads and fills in as you scroll, marking each section you have reached; a click still jumps.

### Fixed

- A demo started in the background with `npx` now stops completely when that `npx` is stopped, freeing its three ports and removing its folder.
- The demo lists the door an assistant uses first, and a key refused at the wrong door is told the right door's address.
- A knockout no longer asks the model what to do with each name, so each name's read keeps to the findings and the rating.
- A knockout's per-name read no longer carries a next-step section the model wrote. It is removed before delivery instead of the batch being sent back to rewrite it, so knockouts finish sooner.
- A report produced before this version no longer shows a second section menu inside the portal, unreadable in the dark theme.
- `doctor` now says the client door's access log has entries, instead of claiming it is being written.
- The sign-in page names the install's one user, and the passphrase reset, key issue and doctor each say what they are for.
- Once the client's own registered element is set aside, searches added later in the run no longer search it again.
- Running the test suite on a clone whose portal build is out of date no longer rebuilds it and fails the first run.
- Running the test suite no longer writes an access-log line under your home folder, and a stopped demo leaves no empty folders behind.

## 0.3.2-beta.11

### Fixed

- When a mark contains the client's own registered house mark, the search now leaves that part out of the conflict analysis. It does so only once the register shows the client owns it.
- A report or email now links only to web addresses; anything else shows as plain text. A refused sign-in says why in fixed words, without repeating the sign-in service's own error text.
- A meaning search that could not be completed now appears in the report's coverage as an open item. Before, only the audit workbook listed it.
- A report workbook's source links no longer raise a false vocabulary advisory in the publish log.
- After installing, the README, quickstart and install guide run every command through the `clearotron` you installed, so a beta install stays on the beta.
- Setup's register question offers "None for now", and setup no longer names checkout-only commands or promises a login shell that cannot find `clearotron`.
- `clearotron start` and `demo` no longer write the sign-in passphrase into a log or file; off a terminal they name the reset command.

## 0.3.2-beta.10

### Before you upgrade

- security fixes now go to the current stable as a new stable, and to the current beta on a best-effort basis. Older versions receive none.

### New

- A report opened in the portal now follows the portal's light or dark theme, and changes with it straight away.

### Fixed

- The README, quickstart and install guide now give one way to install, and their commands work as written.
- In a source checkout without a built portal, `npx clearotron demo` stops and names the build command instead of opening a portal with no pages.
- The demo now removes its folder when you close it, as described. Pass --keep to keep the folder and its reports.
- An assistant connected with nothing configured is now told which settings are missing, instead of being shown an empty list of searches.
- For a Global preliminary search, the bar at the foot of New clearance now says worldwide, not the company's own territories.

## 0.3.2-beta.9

### Before you upgrade

- reports left waiting in the delivery folder's old name are found and sent again. Nothing needs moving, and none is sent twice.
- the folder a finished report waits in while it is sent has been renamed. If you have never set that folder yourself, nothing needs moving. Reports already waiting in the old folder are still sent.

### New

- A knockout search now delivers the engine's own assessment and findings alongside the report, as a full clearance already did.
- A report states whether the local-language investigation ran at the depth configured for the matter.
- A report table that continues past the right edge now shows a scrollbar, so it is clear there is more to see.
- a worldwide search names the register service that searches it, on the New clearance form and on the report's coverage line.
- Searches no longer look up ordinary English words one letter away from the mark that sound different, such as CODE beside CORE.
- A clearance report carries a section strip along the top, so a reader can jump to the findings, the next steps or what was searched.
- The new clearance form now offers every country a supported register can search, not a fixed list of 37.
- A knockout report carries a section strip along the top, so a reader can jump to the conflicts, the filings or the next steps.
- on Clearances, Ask AI sits in each row's "···" menu beside Retire, leaving the Open button alone in its column.

### Fixed

- A country named in words now reaches its register, and naming one in words and by code no longer counts as two places.
- A search that failed can be picked up again with its codename alone. The command the engine prints when a search stops no longer names a job file that is no longer on the machine.
- A knockout report no longer scrolls sideways on a phone when a finding cites a long web address.
- a knockout report's Registers counted row reads "186 registers, on" the register service, without a list of territories folded under it.
- A report no longer says the local-language investigation did not run when the run's own record shows it did.
- On a phone, the rights-holder panel now shows a scrollbar when its rows run past the right edge.
- "Web and marketplace names" lists names again. Readings of what a mark means are carried by the connotation section, where they were already stated in full.
- when a register reports only that it holds more than a figure, the knockout counts table and workbook show that figure, not "not available".
- Preliminary searches on one register now report the registered marks the assessment found, instead of a register section left empty.
- A search whose register assessment cannot be recorded now stops with an error instead of delivering a report silent on the register.
- A report's section links now sit in the header and stay on screen while you read, instead of scrolling away.
- A report no longer reads "Case-law research could not be completed for ." when the search covered a register that does not publish per-country records.
- On a knockout report, the risk band marker no longer overlaps the words above it.
- A running search now reports the stage it is on, not the last one finished, so progress no longer appears to go backwards.
- A knockout report no longer states, for each name, whether that name should proceed to a full clearance search. It reports what the screen found.
- When a register search did not finish, the verdict's condition no longer names the engine's internal label for the unfinished part.
- Worldwide searches on a register that keeps no record archive now show how many register records were read and in which countries.
- Searches of a named company's own trademark portfolio now run on every register. On one register they were refused before the search was sent, and the report told the reader those holdings could not be reached.
- After upgrading, existing companies, past clearances and queued searches stay visible, with no folder to rename and no company file to edit.
- A company file that cannot be read no longer empties the company list; that company is named with the reason instead.
- each finding's "Ask AI about this finding" button in a report now opens Ask AI, with that finding's number in the question.
- The forward-decisions section of a clearance report is headed "What happens next", as the approved design heads it.
- The new clearance form no longer repeats in paragraphs what each product row and each place already say.
- on a phone, the list of clearances made the whole page slide sideways instead of scrolling the table. The table now scrolls on its own and the page stays put.
- on a narrow window the buttons at the end of each clearance row pushed the page sideways, and every date broke onto two lines. The buttons now fit the space they are given and the date stays on one line.
- Knockout reports no longer print a caveat line under the register counts table.
- A mark whose official record could not be retrieved is no longer listed as a condition on the verdict. The report still names it where the search's coverage is set out.
- Installs inside WSL now show a second setup command, for an assistant running inside WSL as well as one on Windows.
- a clearance report's "What was searched" section shows register totals, counts per country and a link to the audit workbook, as designed.
- New clearance no longer marks a company's saved territories as not available on a register that covers them.
- on a phone, a table wider than the screen, such as Clearances or People, keeps its sideways scrollbar at the bottom of the screen.
- The Ask AI panel now points at the button that opened it, and that button shows when it is open. Pressing "Ask AI about this finding" a second time closes the panel.
- on a wide screen, the Clearances columns take the widths of the approved design, with a quarter of the table for each row's buttons.
- Clearances no longer scrolls sideways on a wide screen with a full list, and a long risk word no longer runs into its date.
- on a narrow window, Clearances no longer splits a risk word such as "Manageable" in two or runs a group's status into its risk.
- clicking Company settings in the side menu a second time closes its pages again, and a third click opens them.
- Connect your AI sits at the bottom of the portal's side menu, just above Collapse, where it stays whatever the window's height.
- New clearance no longer asks for the name twice when it opens with a search already picked for a company.
- when the company list cannot load, screens no longer narrow to one default company, and a company whose settings cannot be read is named.
- The Goods or services field no longer carries a line explaining it; the field itself is unchanged and still optional.

### For operators

- Resuming a failed search by its codename now works without the original job file, and refuses by name when the run's record is incomplete.

## 0.3.2-beta.8

### Before you upgrade

- A billing setting Clearotron does not recognise now stops a search before it starts, where it used to bill the subscription. Run `clearotron doctor` after upgrading.
- On a Claude install, a cloud's own switch left on, such as `CLAUDE_CODE_USE_FOUNDRY`, now stops a search unless `CLEAROTRON_AI_BILLING=cloud`.

### New

- Each search in your list now says which of the four searches it was.
- Pay for Claude through your own Google Cloud, Microsoft Azure or Amazon Bedrock account with `CLEAROTRON_AI_BILLING=cloud`. Tested on Microsoft Azure; Google Cloud and Amazon Bedrock use the Claude program's own settings.
- Each run records which cloud account paid for it, and `clearotron doctor` names the cloud account it charges.
- Setup asks how Claude is paid for, and for a cloud account asks which cloud and checks it with one turn.
- `clearotron start`, when no billing is set, names a cloud account for Claude beside a subscription and an API key.
- `clearotron start --background` carries the cloud account's settings to the background services.
- `clearotron doctor` says how the background services pay, and warns when your own configuration sets a different way of paying.
- Global config's Engine row names the cloud account that pays, and turns red, naming the setting to change, when searches would be refused.
- If a restart does not help the background services find the reasoning program, `clearotron doctor` says how to point them at it.
- `clearotron doctor --probe-engine` tries Claude with the cloud settings in Clearotron's settings file, the Amazon keys included, as a search does.
- The sign-in command from setup, `clearotron doctor` and a starting search names the copy setup installed, which is not on the PATH.
- Setup's test turn tries Claude with the cloud settings in Clearotron's settings file, the Amazon keys included, as a search does.
- A knockout report has an Export button, so anyone who opens the file can save it as a PDF.
- Claude steps run on the newest Opus and Sonnet as soon as they ship, unless a setting holds a tier at one model.
- Setup offers to install the reasoning program your engine uses. Before it asks, it says how much space the program takes and how to remove it.
- Setup asks which AI should run your searches, Claude or Codex, and says what it found on this computer.
- Claude Code or the Codex CLI already on the machine is still used first. `clearotron update` keeps the installed one current, and `clearotron doctor` says which copy runs, and its version when the program reports one.
- Outside Windows, in demo mode, `clearotron doctor` points to setup to install the reasoning program.
- When the reasoning program cannot be found, Global config's Engine row and the search screen name the setup command that installs it.
- Each report names the models that did the work, including those behind the Chinese, Japanese and Korean language steps.
- Through a cloud account, a report names the Claude model or its tier, never your organisation's own name for its deployment.
- When a cloud account refuses the credentials, setup, `clearotron doctor` and a starting search name that cloud and the settings to check.

### Fixed

- A knockout search now covers the territories the form is showing you, rather than searching the whole world instead of them.
- A new clearance recommends and preselects a search when the form is showing your company's own territories. It previously offered none and said no search was picked, beside a summary naming those same countries.
- A report opened on a phone fits the screen instead of scrolling sideways.
- A knockout search that is running says it usually takes 5 to 10 minutes. It previously showed 1.5 to 2.5 hours, which is how long a full clearance takes.
- A running search says which step it is on, such as "Register sweeps", rather than "Register sweeps · 3 of 9". How many steps a search has varies with what it needs to do, so the number did not mean what it looked like.
- A new clearance now offers only the territories your register can search. Before, it offered countries your register cannot reach, and choosing one stopped the search from starting.
- You can now remove one of your company's default territories on the clearance form. Before, if your register could not search one of them, nothing on that screen let you take it off and carry on.
- A report now gives the specific reason each name was set aside. Before, every such name carried the same general sentence, and the reason the search actually recorded for it was not shown.
- A search naming a territory your trademark register does not cover is now refused before it starts, and says which territory to remove. Before, the search ran and that territory was reported as not searched at the end.
- An install that pays with an API key and runs as background services now hands the services its key. Before, every search stopped after it was ordered.
- A subscription install signed in with a long-lived token from `claude setup-token` now hands that token to its background services.
- `clearotron start` now reports a billing setting that would stop every search, such as an API key that is not set. `clearotron doctor` also checks the settings the background services read.
- Connect your AI now sits last in the sidebar, under Company settings. It used to sit second, directly under Home.
- `clearotron doctor` and `clearotron start --background` look for Claude Code or the Codex CLI on the PATH the background services use. They used to say every search would be refused on a machine whose searches found the program and ran.
- When a background service's unit and its settings file set the same value, `clearotron doctor` and `clearotron connect` take the file's, as systemd does.
- `clearotron doctor` and `clearotron connect` read a doubled percent sign (`%%`) in a background service's unit as one, as systemd does.
- When the background services found the reasoning program and this machine cannot, `clearotron doctor` now suggests installing it here with setup. It used to suggest installing it where the services could already see it.
- A search on a short or common word could return so many unrelated marks that one query filled most of the results. Any single query now contributes at most a fixed number of records. Anything beyond that is reported as a crowd, with its full count, rather than left out silently.
- A report made before this summer, reopened today, states its conditions in the same words as a new one.
- A search covering a very large number of register records could finish with no findings document at all. Those records are now accounted for in fixed batches instead of all at once. An interrupted attempt resumes from the records still outstanding, rather than starting again.
- When an API key is refused, setup, `clearotron doctor` and a starting search name the key to check, rather than asking for a sign-in.
- When you have used all of today's searches, the screen names the person to ask for another. On an installation with no name set it read "ask your the operator contact to run this one for you".
- A report's verdict now lists every condition it is conditional on. It used to name the first and close with "(and 2 more)". The rest sat in a separate list below it, so a reader could see that conditions existed without reading them.

### For operators

- `clearotron start --background` names each setting on which `~/.env` and Clearotron's settings disagree, such as a rotated key, without printing values. It adds only settings `~/.env` lacks and never replaces one, so change a setting in both files.
- the offline test suite runs in four parallel shards, so a change is checked in about a quarter of the time it used to take.

## 0.3.2-beta.7

### Fixed

- A clearance that completed all but one or two of its local-language searches now delivers the report. Before, a single search that did not complete threw the whole clearance away, including the fifty-nine that had run. The report says which term's search was short.
- The exported PDF no longer prints a collapsed arrow above sections that are already fully open.

## 0.3.2-beta.6

### New

- The report a client opens has been redrawn. It opens with what was asked, then the rating with its reasons, then the conflicts. What a search is and is not is no longer narrated at length.
- A finding's full detail shows the goods as the register recorded them, and the record's own dates. This is on a full country search.
- A knockout report closes with what happens next. The paragraph moves out of the long read rather than being repeated.

## 0.3.2-beta.5

### For operators

- The connector access log now records what happened to each call, and records calls that were refused as well as calls that got through. A line also names which door took the call, so a client key and a staff session can be told apart. Before, a call was recorded only as having been made, and a refused one left no line at all. `doctor` now names where that log is being written. It reads that from the service's own settings, not from the shell you are typing in.

## 0.3.2-beta.4

### Fixed

- A multi-country search no longer refuses to start on a form that is already showing the territories it will search. When you have not chosen territories yourself, the form shows your company's own and the search uses those.
- A new clearance form now opens with one line saying what to do. It no longer shows two warning panels about work you have not started.
- On a phone, the list of clearances can now be scrolled sideways to read its columns. Before, the risk word was printed on top of the date and names broke in the middle of a word.

## 0.3.2-beta.3

### New

- an installation can name its administrator contact, a mail or web address, and Preferences links "Clearotron administrator" to it.
- Preferences carries the top bar's blur button, and the blur now stays as you left it in this browser, reloads included.
- Global config is now Installation settings, with one sign-in row, the engine's own web search under Engine, and providers grouped by category.
- a provider needing action says what it needs in a few words and links its setup guide, instead of naming settings and files.
- About lists its facts in one card, and its source link reads as the repository's name, with the build just above.
- the sign-in page leads with one line, "This Clearotron signs in one person: you.", and keeps the reset and sign-on steps under Administrator help.
- a report's header labels both of its dates, searched and issued, with Ask AI and Export beside them as two buttons.
- Ask AI on a report offers four questions, and opens Claude with the one you pick typed in, ready for you to send.
- Use your AI is now Connect your AI, and shows whether your assistant is connected, folding the setup steps away once it is.
- after Set it up on a report's Ask AI, Connect your AI offers a button back to that report once your assistant connects.
- where your installation offers another way to connect, Connect your AI keeps those steps in a closed fold under the sign-in steps.
- every name on Clearances has an Open button in one column, and a name re-read while a search waits still shows its latest report's risk.
- groups on Clearances say how many of their names' searches are queued, and retire and ungroup sit in each row's menu.
- Company settings opens in the rail into Profile, Projects and Search templates.
- Projects and Search templates lead with New project and New template, and all three Company settings pages offer + New company.
- Profile folds what each risk band means and the search variant calculation, keeping the framework, its bands and its settings in view.
- Profile and New company mark the legal name Required and every other field Optional.
- Save on Profile checks the settings and saves them in one press, with no separate Check.
- default classes on Profile and New company are added by typing a number or a word, and are shown by name.
- archiving a project, and retiring or bringing back a search template, are in each row's menu.
- New company uses the same cards and tags as Profile, and asks for a key only when the name cannot make one.
- New clearance is one form, top to bottom, and selects the search that fits the places and names entered, saying why.
- the review before a search starts lists the registers to search, the goods, native-language coverage, the turnaround and the searches left today.
- stopping a clearance offers "Stop after this step" or "Stop now", and the button names the one chosen.
- saved set-ups are called search templates, and New clearance applies one from a dropdown and says what it sets.
- New clearance and Clearances show one allowance line, in the same words, once five or fewer searches are left.
- People explains each permission word under the list, and an address listed with nothing set reads "View reports", which is what it can do.
- adding a person says they also need access through the organisation's sign-in service, and the button that grants it reads Give access.
- before anything is chosen, Give access says the choice is also what the person's AI assistant can see.
- People, its two forms and the other pages in the avatar menu name themselves in the top bar, with the avatar highlighted.

### Fixed

- Claude's steps no longer tell you to ignore an authentication warning, and copy the address and the key with separate buttons.
- the counts on Clearances count names, so the total over the table matches the company headings.
- a stopped clearance says no report will be produced and that its completed work stays readable through Ask AI.
- Permitted searches on Profile names each search template the way Search templates does, instead of printing its key.
- Default search depth and the Builds on column name each search once instead of twice.
- saving changes to a search template returns to Search templates without warning that the changes were not saved.
- a clearance just ordered is shown as queued and waiting for a slot, instead of as started.
- the composer and the review step say what a search spends in searches, replacing an effort meter that carried no unit.
- People's activity panel no longer reads as a list of who has access; it is called Recent activity and says what it counts.
- Recent activity on People names each company instead of printing its internal key.
- The documentation says organisation for who owns an installation and company for whose names are cleared, never client, customer or tenant.
- The README now opens with a company clearing its own names, and describes the law-firm setup after it.
- Every screen says organisation for who owns the installation and company for whose names are cleared. The same thing is no longer called an account on one screen, a client on the next and a brand on a third.
- On WSL, the "on this computer" connect line now says its command is for an assistant on the Windows side. It no longer invites a paste inside the WSL terminal, where it cannot work.

## 0.3.2-beta.2

### Fixed

- On one register the "Filings containing the name" figure counted only identical filings. A report could therefore show a field as far less crowded than it really is. That column now asks the register the question its label promises. Where a register cannot answer a given kind of search, the figure is reported as unavailable rather than filled in from a narrower one.

## 0.3.2-beta.1

### New

- A report can now show how much was searched to reach its answer. It records the names read and cleared, the records read in each country, and the checks made. Countries where nothing was found are included.
- Home's in-flight band breaks the count down into running, paused and queued instead of one total.
- a running card carries the standing quote for its search — "usually 1.5 to 2.5 h" — and says "taking longer than usual" past it.

### Fixed

- The conditions listed on a report are now written in plain legal English, matching the summary line above them. One condition could previously appear as an internal engine note with counts and identifiers in it.
- a stopping card now says finished work stays readable, instead of only what was lost.

## 0.3.2-beta.0

### Fixed

- A report now lists every part of the search that was left open. One with a short name could be hidden by another line that happened to mention the same word. The overall result was never affected, only the list of what remained open.

## 0.3.1

### New

- Ask AI on a report now opens Claude or ChatGPT with a question about that report already typed in. One press, in a new tab, and nothing is sent until you send it.
- The button used to hand over a connector address and a question carrying the run's internal code, with no indication of which one you needed. The address belongs on the Use your own AI page, where you set the connector up once. It is no longer shown on reports at all.
- If you have not connected an assistant yet, the button explains that in a line and offers to take you there.
- Access can now be narrowed and taken away, not only added to. Somebody who manages one organisation removes that organisation alone. Somebody who can see all of a person removes their access to the installation, and withdraws the keys their AI assistant was using.
- The free preview of a search lists, for each territory ordered, which registers legally bind it.
- The People page can now change what somebody may do and see, and take their access away. Modify on a row opens the same form used to add them, filled in. Unticking a row removes that access. Remove sits below Save and asks once before it acts. Your own row has neither, so nobody can lock themselves out.

### Fixed

- A chat notice now carries the channel to send it on, so an assistant with several chat channels no longer drops it silently.
- A correction to a coverage note or an action is now applied, or the run records why it was not.
- Naming a country in words rather than by code now works for every country, including Belgium and Luxembourg. Before, some were carried as unrecognised.
- A demo sample that cannot be read is named in the demo's output, and the other demos still publish.
- A family search on a name whose first or last word is a single letter or digit now runs. Before, one register refused it and the search was reported as an outage.
- A conflict whose owner could not be identified is no longer given a risk rating. It is carried as an open item naming who must be identified.
- A name in a knockout batch is no longer rated above every conflict found against it. Its rating now follows from the conflicts on its own page.
- Before, a rule forced any name made of everyday words off the lowest band, whatever the search found. That rule is gone for every client.
- Running the test suite from inside another test run no longer lets the outer run delete the inner run's temporary files.
- A clearance for a new client can be ordered through an assistant connector without setting up a company first.
- In the staff editor, a refused territory in a project now highlights the field it is about, as it already did when editing a customer. Before, the message appeared but no field was marked.
- A sign-in refusal now always says which instance answered — by organisation, by sign-in service, or by the address it runs on.
- The published list of settings this build reads no longer keeps a name after the code stops reading it. The list was derived from a scan that included the list itself, so a retired name kept itself alive.
- A clearance that stops is recorded as owing a notice even when the folder its notice is queued in cannot be written to.
- A clearance that stops now always records that its notice is still owed, so a failure cannot be passed over as already handled.
- A search step that streams at a crawl is now stopped early and retried, instead of running to its time limit and losing the work.
- Giving somebody access to everything on the installation now works from the access form. It used to refuse. The message it refused with said you can only give access to what you hold yourself, which was not true of the person seeing it.
- A mark whose main element contains no vowel — a consonant-only initialism, for example — can now be cleared. Before, the search plan refused to compile and the whole clearance ended without delivering anything.
- Check now reports the same problems Save would refuse, so a company setting can no longer pass the check and then fail to save.
- Use your AI now gives the steps your connector actually takes — sign-in where it signs you in, a key only where a key works.
- `doctor` now names the deployment it is checking, and refuses a name that is missing or not recognised. Before, a deployment that was misnamed — or not named at all — passed the check in silence.
- Setup and the framed first-run box now say what to do when the page that opens belongs to another program.
- The port that advice suggests is never the port already in use.
- The portal now tells your browser not to store the data its screens read. Those responses carry people's names, company access and run lists, and nothing previously said how long a browser could keep them.
- On older Windows-Subsystem installations the engine now identifies the platform by its interop registration rather than by the kernel version string.
- On WSL, the "on this computer" rows now start the server inside WSL for you, so an assistant running on Windows can use them.
- `clearotron grant remove --tenant` now refuses when the person has access to everything on the installation. It used to remove the organisation and then warn that nothing they could see had changed.
- Removing somebody whose address is spelled with different capitalisation in different parts of the access file now removes all of them. Half of the entry used to survive, and the command reported success.
- A removal now says plainly when the connector cannot be told about it yet, instead of implying the assistant lost access too.
- Somebody you add on the People page can sign in straight away. Before, they were refused until the service restarted with a changed setting.
- The demo now removes everything it created when its window closes, and says so. Pass `--keep` to leave the folder and its reports.
- Trying the demo a second time on a machine that has run it before now works. Before, it refused its own folder and suggested dropping a flag that had not been given.
- The demo opens ports of its own rather than the ones an installation uses, so the page it points you at is the demo's.
- A search now covers every spelling and sound-alike of the name in each category of goods or services the engine judges relevant.
- Before, the added categories were searched for the name exactly and nothing else. The matter frame records each one with the reason it was added.
- An off-register search now also covers the channels the matter itself names, not only the account's usual marketplaces.
- A channel no pass ran is now recorded as open rather than described in a note.
- A finding reads what the platform's own record says before calling an owner unidentified.
- The run purge no longer deletes a clearance whose report or failure notice has not been sent yet.
- Those runs are marked in the table the purge prints, and removing one now takes a flag that says so.
- Saving a territory the engine cannot search now says so, instead of suggesting the kind of entry that was just refused.
- Where a search covers two ratified forms of a name, the report now reasons each form and says which conflicts differ between them.
- Before, both forms were searched but one combined read came back. When the forms read alike the report now says so, rather than leaving it unsaid.
- Removing somebody's access now ends their assistant's connection on its next request. Until now an assistant that had already connected kept the access it started with for up to half an hour.
- Ask your assistant for a client's recent searches by the client's name and it finds them. Every search in the list now says which client it was for, and which project. A search whose own record cannot be read says so, instead of appearing to belong to nobody.
- Sending an access key to the engine's network address now gets a refusal that says so. It reports that the address takes an identity from the sign-in proxy and never a key.
- That refusal also names the local door where a key is accepted. Before, it reported only a missing sign-in assertion, which sent operators to the wrong configuration.
- Changing or removing a person now explains why it cannot be done on a Clearotron that signs in one person. It used to show an internal code.
- Modify and Remove are switched off on that kind of install, the way Add already was, with the reason beside them.
- When Clearotron cannot check how your assistant will be let in, Use your own AI now shows both ways and says so. It used to show one.
- The home page now says what it is for. With nothing running it tells you how to start a clearance, rather than showing an empty list. It ends with the last few finished clearances and a line to all of them.
- Every page in the portal now has one heading instead of two saying nearly the same thing. The home page is called Home, and the All Clearances and New clearance buttons sit together at the top of it.
- The archive of finished clearances is called All Clearances everywhere, and the route to it from the home page is a button you can see.
- Somebody listed only in a company's access list, with no permissions of their own, is now shown as that. They used to read as a view-only person, which is a different thing.
- Searches that stopped no longer sit in Home's In flight band. They have their own list below it, with a count you can see without opening it.
- That list clears itself after a week, whether or not anyone pressed Acknowledge. Signing in for the first time no longer means meeting every search that has ever failed.
- When two attempts at one search both await dismissal, the dashboard shows which is which instead of two identical cards.

### For operators

- An assistant asking which searches still owe someone a notice now gets all of them, not just the fifty most recent. Asking for recent searches is unchanged.
- the report's own "Ask your AI" band is gone, so there is one Ask AI control rather than two. Reports rendered before this upgrade keep the band in their own file, and it is hidden when the portal serves them.
- every JSON response from the portal now sends `Cache-Control: no-store` and `Vary: Accept`. A route that sets a stricter policy of its own keeps it.
- The repository's own comment-to-code references are now checked for having moved, not only for existing.
- The portal's start-up check now says when its engine address is behind a sign-in it cannot pass, instead of reporting that address as reachable.
- The portal can now call the engine over a local socket instead of a network port, by naming it as its engine address. The deployment check reports that address as wired and says which socket it is.
- Every applied purge leaves a record of what it removed, when, and whether any of it was still owed.
- A program on the same machine can now reach the engine's local key door without setting a host name for it. The local door no longer applies a browser protection that only a network address needs.

## 0.3.1-beta.4

### Fixed

- The portal now tells your browser not to store the data its screens read. Those responses carry people's names, company access and run lists, and nothing previously said how long a browser could keep them.
- Changing or removing a person now explains why it cannot be done on a Clearotron that signs in one person. It used to show an internal code.
- Modify and Remove are switched off on that kind of install, the way Add already was, with the reason beside them.
- When Clearotron cannot check how your assistant will be let in, Use your own AI now shows both ways and says so. It used to show one.
- Searches that stopped no longer sit in Home's In flight band. They have their own list below it, with a count you can see without opening it.
- That list clears itself after a week, whether or not anyone pressed Acknowledge. Signing in for the first time no longer means meeting every search that has ever failed.

### For operators

- every JSON response from the portal now sends `Cache-Control: no-store` and `Vary: Accept`. A route that sets a stricter policy of its own keeps it.

## 0.3.1-beta.3

### New

- Ask AI on a report now opens Claude or ChatGPT with a question about that report already typed in. One press, in a new tab, and nothing is sent until you send it.
- The button used to hand over a connector address and a question carrying the run's internal code, with no indication of which one you needed. The address belongs on the Use your own AI page, where you set the connector up once. It is no longer shown on reports at all.
- If you have not connected an assistant yet, the button explains that in a line and offers to take you there.
- Access can now be narrowed and taken away, not only added to. Somebody who manages one organisation removes that organisation alone. Somebody who can see all of a person removes their access to the installation, and withdraws the keys their AI assistant was using.
- The People page can now change what somebody may do and see, and take their access away. Modify on a row opens the same form used to add them, filled in. Unticking a row removes that access. Remove sits below Save and asks once before it acts. Your own row has neither, so nobody can lock themselves out.

### Fixed

- A name in a knockout batch is no longer rated above every conflict found against it. Its rating now follows from the conflicts on its own page.
- Before, a rule forced any name made of everyday words off the lowest band, whatever the search found. That rule is gone for every client.
- Giving somebody access to everything on the installation now works from the access form. It used to refuse. The message it refused with said you can only give access to what you hold yourself, which was not true of the person seeing it.
- `clearotron grant remove --tenant` now refuses when the person has access to everything on the installation. It used to remove the organisation and then warn that nothing they could see had changed.
- Removing somebody whose address is spelled with different capitalisation in different parts of the access file now removes all of them. Half of the entry used to survive, and the command reported success.
- A removal now says plainly when the connector cannot be told about it yet, instead of implying the assistant lost access too.
- Where a search covers two ratified forms of a name, the report now reasons each form and says which conflicts differ between them.
- Before, both forms were searched but one combined read came back. When the forms read alike the report now says so, rather than leaving it unsaid.
- Removing somebody's access now ends their assistant's connection on its next request. Until now an assistant that had already connected kept the access it started with for up to half an hour.
- Ask your assistant for a client's recent searches by the client's name and it finds them. Every search in the list now says which client it was for, and which project. A search whose own record cannot be read says so, instead of appearing to belong to nobody.
- Every page in the portal now has one heading instead of two saying nearly the same thing. The home page is called Home, and the All Clearances and New clearance buttons sit together at the top of it.
- Somebody listed only in a company's access list, with no permissions of their own, is now shown as that. They used to read as a view-only person, which is a different thing.

### For operators

- the report's own "Ask your AI" band is gone, so there is one Ask AI control rather than two. Reports rendered before this upgrade keep the band in their own file, and it is hidden when the portal serves them.

## 0.3.1-beta.2

### New

- The free preview of a search lists, for each territory ordered, which registers legally bind it.

### Fixed

- A chat notice now carries the channel to send it on, so an assistant with several chat channels no longer drops it silently.
- Naming a country in words rather than by code now works for every country, including Belgium and Luxembourg. Before, some were carried as unrecognised.
- A family search on a name whose first or last word is a single letter or digit now runs. Before, one register refused it and the search was reported as an outage.
- A conflict whose owner could not be identified is no longer given a risk rating. It is carried as an open item naming who must be identified.
- Running the test suite from inside another test run no longer lets the outer run delete the inner run's temporary files.
- A clearance for a new client can be ordered through an assistant connector without setting up a company first.
- In the staff editor, a refused territory in a project now highlights the field it is about, as it already did when editing a customer. Before, the message appeared but no field was marked.
- A sign-in refusal now always says which instance answered — by organisation, by sign-in service, or by the address it runs on.
- The published list of settings this build reads no longer keeps a name after the code stops reading it. The list was derived from a scan that included the list itself, so a retired name kept itself alive.
- A search step that streams at a crawl is now stopped early and retried, instead of running to its time limit and losing the work.
- A mark whose main element contains no vowel — a consonant-only initialism, for example — can now be cleared. Before, the search plan refused to compile and the whole clearance ended without delivering anything.
- Use your AI now gives the steps your connector actually takes — sign-in where it signs you in, a key only where a key works.
- `doctor` now names the deployment it is checking, and refuses a name that is missing or not recognised. Before, a deployment that was misnamed — or not named at all — passed the check in silence.
- Setup and the framed first-run box now say what to do when the page that opens belongs to another program.
- The port that advice suggests is never the port already in use.
- On WSL, the "on this computer" rows now start the server inside WSL for you, so an assistant running on Windows can use them.
- Somebody you add on the People page can sign in straight away. Before, they were refused until the service restarted with a changed setting.
- The demo now removes everything it created when its window closes, and says so. Pass `--keep` to leave the folder and its reports.
- Trying the demo a second time on a machine that has run it before now works. Before, it refused its own folder and suggested dropping a flag that had not been given.
- The demo opens ports of its own rather than the ones an installation uses, so the page it points you at is the demo's.
- A search now covers every spelling and sound-alike of the name in each category of goods or services the engine judges relevant.
- Before, the added categories were searched for the name exactly and nothing else. The matter frame records each one with the reason it was added.
- An off-register search now also covers the channels the matter itself names, not only the account's usual marketplaces.
- A channel no pass ran is now recorded as open rather than described in a note.
- A finding reads what the platform's own record says before calling an owner unidentified.
- The run purge no longer deletes a clearance whose report or failure notice has not been sent yet.
- Those runs are marked in the table the purge prints, and removing one now takes a flag that says so.
- Saving a territory the engine cannot search now says so, instead of suggesting the kind of entry that was just refused.
- Sending an access key to the engine's network address now gets a refusal that says so. It reports that the address takes an identity from the sign-in proxy and never a key.
- That refusal also names the local door where a key is accepted. Before, it reported only a missing sign-in assertion, which sent operators to the wrong configuration.
- The home page now says what it is for. With nothing running it tells you how to start a clearance, rather than showing an empty list. It ends with the last few finished clearances and a line to all of them.
- The archive of finished clearances is called All Clearances everywhere, and the route to it from the home page is a button you can see.
- When two attempts at one search both await dismissal, the dashboard shows which is which instead of two identical cards.

### For operators

- The repository's own comment-to-code references are now checked for having moved, not only for existing.
- The portal can now call the engine over a local socket instead of a network port, by naming it as its engine address. The deployment check reports that address as wired and says which socket it is.
- Every applied purge leaves a record of what it removed, when, and whether any of it was still owed.
- A program on the same machine can now reach the engine's local key door without setting a host name for it. The local door no longer applies a browser protection that only a network address needs.

## 0.3.1-beta.1

### Fixed

- A clearance that stops is recorded as owing a notice even when the folder its notice is queued in cannot be written to.
- Check now reports the same problems Save would refuse, so a company setting can no longer pass the check and then fail to save.
- On older Windows-Subsystem installations the engine now identifies the platform by its interop registration rather than by the kernel version string.

## 0.3.1-beta.0

### Fixed

- A correction to a coverage note or an action is now applied, or the run records why it was not.
- A demo sample that cannot be read is named in the demo's output, and the other demos still publish.
- A clearance that stops now always records that its notice is still owed, so a failure cannot be passed over as already handled.

### For operators

- An assistant asking which searches still owe someone a notice now gets all of them, not just the fifty most recent. Asking for recent searches is unchanged.
- The portal's start-up check now says when its engine address is behind a sign-in it cannot pass, instead of reporting that address as reachable.

## 0.3.0

### Before you upgrade

- Name every person who uses your installation in the file that lists who may sign in, or the portal will not start. That file is in your install folder.

### New

- Switch between companies from any screen, and set a new one up in the browser.
- Add people from the portal, and give each the right to run clearances, to manage people and companies, or both.
- Every register finding in a report links to the trade mark office's own page for that record.
- A clearance records any territory it could not cover, so a partial search never reads as a complete one.
- Connect Clearotron to your own AI assistant — Claude Code, Codex, or ChatGPT — on your computer or a shared server.
- A saved search is available in every company, in the portal and in your AI assistant.
- Check a risk framework for errors before it rates a clearance, and point a company at its own.
- Group companies under an organisation, each with its own daily limit on clearances.
- Clearotron installs to a fixed location, so the commands it prints and your AI assistant's connection keep working.
- `clearotron update` moves an installation, beta included, to the current release.

### Fixed

- You sign in, open your companies, and run your first clearance on a new installation.
- The demo reads and writes only its own companies, reports, and saved searches.
- `clearotron doctor` checks what a clearance needs, so an installation it clears can run one.
- A key you paste at a yes-or-no question stays off the screen and out of your command history.
- Clearotron stays signed in to a paid Codex plan when Codex renews the sign-in.
- The dashboard shows only the chosen company's clearances, and keeps the filters on screen.
- The Stop button ends a run before its report goes out, and its dialog says what stopping does.
- A knockout report names the filings behind each finding, and marks the reviewer's notes as reference.

## 0.3.0-beta.10

### New

- The install guide now says how to remove Clearotron, naming every path it writes and which one holds your reports.

### Fixed

- A portal address that does not exist now says so wherever it is. Addresses under the admin path used to show the Global config screen.

## 0.3.0-beta.9

### Fixed

- Commands printed while running from npx name the published version, so they still work after npm cleans its cache.
- When the engine cannot answer "Describe it", the page names the check that finds out why. It says "just now" only for a usage limit.
- `clearotron status` says whether a product started in a terminal is up, and on which addresses. `clearotron stop` says how to stop it.
- The demo no longer offers `start --background`, which set up an empty install in your home instead of running the demo.
- The key command the demo prints issues a key the demo's client door accepts, run exactly as printed.

## 0.3.0-beta.8

### Fixed

- Commands the install, start and the New company screen print now run as printed, from any directory and after npm cleans its cache.
- A demo started with npx prints commands that keep working after npm cleans its cache.
- Doctor, run before the first start, describes the local sign-in that start brings up, and drops checkout-only warnings on a packaged install.
- The package no longer names the hosted service's own hostnames; a deployment names its own.
- The README installs with `npx clearotron install`, which needs no root, and no longer says the demo opens a browser.

## 0.3.0-beta.7

### Fixed

- A demo started with npx keeps its assistant connection working after npm cleans its cache.
- An assistant connected to the demo now opens each sample report on the demo's own portal, not on another server.
- The portal names the organisation setup recorded, and the product keeps its own name beside it.

## 0.3.0-beta.6

### New

- An assistant connected to `clearotron demo` can now list, brief and open the demo's four sample runs. They stay inside the demo's own folder.
- `clearotron update` now updates an npm-installed copy itself, and a beta install moves on to the release once it is published.

### Fixed

- When codex's sign-in can no longer be refreshed, the search stops and says to run `codex login`. It used to retry with a bare exit code.
- When the portal address opens someone else's page, for example a port forwarded from outside WSL, Clearotron now says so and points you to `--port`.
- The sign-in page clears a session left by another Clearotron on the same address and says so. A refusal that is not about the passphrase now says what it is about.
- A passphrase pasted with a space or line break at either end now signs in, instead of being refused as wrong.
- A manager who does not run the installation no longer sees server file paths when a new company cannot be recorded or filed.
- The local sign-in page no longer invites the browser to fill in a saved password from another install.
- `npx clearotron install` now installs Clearotron permanently under `~/.local` before setting up. The `clearotron` command and your assistants' connections keep working after npm cleans its cache.
- When the saved-search store exists but cannot be read, the connector and `clearotron doctor` now say so, instead of reporting no saved searches.
- On WSL, the "on this computer" connect steps now say to run them inside WSL. The Claude Code line registers Clearotron for every project and works in Windows PowerShell.
- The sign-in page's reset line now runs for a demo started with npx, and resets that demo's own passphrase.

## 0.3.0-beta.5

### Fixed

- A Clearotron install signed in to OpenAI's `codex` with a subscription keeps working after codex refreshes its login. Before, every search after the first refresh failed within seconds until you signed in again.
- When the company store cannot record a new company, the New company page now says why and what fixes it, instead of "Try again shortly". Someone who does not run the installation is told to ask whoever does.
- On an install run with `clearotron start`, a connected assistant now lists the same saved searches as the portal, including Generic's. `clearotron doctor` no longer says working saved searches are off, and it names one place profiles come from.
- When setup offers to try your engine, it no longer names an Anthropic model to someone who chose OpenAI's `codex`.

## 0.3.0-beta.4

### New

- Use your own AI asks first where Clearotron is running, then shows the steps for your app beside the list. The same five apps are offered either way.
- Claude Code and Codex can connect to an installation running elsewhere, and the ChatGPT desktop app to one on the same machine.
- the company switcher in the sidebar ends with `+ New company`. Making a company is now one click from every screen, whether or not a company is selected.

### Fixed

- Codex was told to paste a settings block into a terminal. Its steps now name the file the block goes in.

### For operators

- `clearotron connect` and `clearotron disconnect` take `--where here` or `--where elsewhere`. Assistant names used before, such as `cowork`, still work.

## 0.3.0-beta.3

### Fixed

- Creating a company is refused, with nothing left behind, when the configuration store cannot record it. The company used to be created anyway, with no record of who made it or when, and its organisation was given access to it.
- A store with no git identity is the usual cause on a new machine, and the refusal names the command that fixes it. Setup and `clearotron start` now check a store they adopt for this straight away.
- A search step stopped at its time limit now records the output it actually produced. It used to record a small fraction, so a step that was working read as one that had stalled.
- The token totals `clearotron tokens` reports for runs with a stopped step now include that output.
- `clearotron doctor` now says when saved searches are switched off and why, and when a saved search file cannot be read.
- An assistant asking for saved searches is told when they could not be read, instead of being told there are none.
- `clearotron doctor` reports the register and the research key the background services will use, read from the file they read. Run from a new terminal, it used to say no register was selected on an install whose searches were running.
- Global config appears in the account menu only for people who can open it. Someone managing one organisation used to be offered it, and the page then said it was not available.
- Clearances and People no longer ask for installation-wide data that a manager of one organisation cannot see.
- A clearance or knockout searched through Compumark now links each register record to the trade mark office's own page for it. Those records used to show an internal reference nobody could open.
- The offices linked are the United States, the European Union, the United Kingdom, Canada, Australia, Switzerland, France, Norway, Sweden and WIPO. A record from any other office is cited by its number, and the report says why once, under the findings.
- Saved searches work on a fresh install and in the demo, for every company, Generic included. They used to fail to load for every company, with a message saying to try again shortly.

## 0.3.0-beta.2

### New

- `clearotron brandowner framework <key> <path>` points an existing company at a risk framework.
- Which framework rates a company's matters is set on the command line. Until now the only verb there was `add`, which creates a company. A company made in the browser could not be pointed at its own rubric at all.
- The framework's deck is checked before anything is written. A path that does not resolve, or a manifest that will not load, is refused. The company is left exactly as it was.
- A screening report's summary, basis lines and conflict sentences now read in plain language.
- Long sentences are split and the profession's shorthand is replaced with the everyday word. No rating, name or reason is changed.

### Fixed

- A key pasted at a yes-or-no question in setup is never shown on screen. Where the question leads to a key, a token or a credential, setup takes what was pasted as the answer. It does not ask for it again.
- While setup waits for a yes or no, it shows only what you type toward one. Anything else stays off the screen, so a pasted key never reaches the terminal's history.
- The up-arrow at a later question in setup no longer brings back a key, a token or a password typed earlier. Setup keeps no history of its answers.
- A knockout searched on Signa now shows each filing's owner, classes and filing date. Before, those cells were blank on every filing.
- Each filing in a Signa knockout that carries its office's number now links to the trade mark office's own page for that record. Where it cannot be linked, the report gives the office and the number, and says once why. A filing without a number shows as before. The audit workbook carries the same link or number.
- A knockout no longer refuses a finding that names the register filings it rests on. Before, the assessment was refused and retried, and the delivered findings lost the labels that say where each one came from.
- A new install signs in with a passphrase of its own, and its first start prints it. This holds even on a machine where an earlier install left a sign-in behind.
- Each new install keeps its sign-in inside its own directory, `~/trademark/` by default. An install that already signs in with the shared one under `~/.cordillera/` keeps using it, so no passphrase stops working when you upgrade.
- When a start does not print the passphrase, its first line now says how to get a new one: `clearotron passphrase --reset`. It also says which sign-in file it is using, when that file was created, and for which address.
- The demo always gives you a passphrase that works. Each demo start makes a new one and prints it, instead of reusing one an earlier demo left behind.
- A new install can open its companies' profiles. If its configuration folder overrides no instruction files, the portal no longer answers with an error. Nor does it warn that risk frameworks might be synthetic. Setup also creates the `skills` folder its closing screen tells you to use.
- A search refused because the install is not fully configured now names the settings file `clearotron start` read. It no longer names a file that does not exist on that machine.
- An audit workbook no longer reports every register finding as missing its link when the register publishes no page per record.
- The registration number and the office are the citation in that case. A finding that carries neither is called out instead.
- A search now records any of your default territories that the engine cannot search, in the record of that search. A mistyped default no longer narrows a search silently.
- An assistant connected to a local install now sees the saved searches the portal shows, and can plan a run from one of them. Before, outside the demo, only the portal was told where saved searches are kept, so an assistant was told the install had none.
- `clearotron doctor` now reports everything a search would be refused for, checked against the environment the search will run in. So an installation it passes is one that can run a search.
- A token set in the installation's own configuration file now reaches the engine check. A headless server set up the documented way proves its engine instead of reporting it signed out.
- When a search is refused because the installation is not configured, the message names every configuration file that reaches the run.
- The signed-out message now offers a sign-in route for a machine with no browser.
- Filtering Clearances to a company with no clearances no longer clears the page.
- The company buttons and the status filters stay on screen, so you can pick another. They used to disappear along with the list, and they are the only way to change company there.
- Pressing Stop now prevents the report from being published.
- A run stopped during its final step used to finish and deliver anyway, after telling you nothing would be delivered.
- The Stop dialog no longer promises that nothing will be delivered when the report is already being written. It says so instead.
- "Stop now" ends the step in flight and anything that step started, and says the step has ended only once it has.
- If the step cannot be ended, the card says so and the run stops at its next step instead.
- Pressing "Stop now" no longer says the step in flight has ended. It says a stop was sent, and what happens if the step will not take it.
- A stop is sent to the step under way. If it takes it the run ends in seconds; if it does not, the run ends at its next step. The old wording promised the first of those every time.
- The notice shown while a run is stopping no longer overlaps the elapsed time on the card.
- It has its own line under the run, so "1 min so far" stays readable while a stop is in flight.
- `clearotron demo` no longer reads the settings of a real install on the same computer. Before, it showed that install's companies instead of its own and put its four example reports into that install's archive. A company created in the demo would have been saved into that install's customer list. An assistant connected to the demo could be offered that install's saved searches. The demo now keeps all of this in its own folder.
- The demo's company switcher lists the demo company and Generic. A company you create in the demo belongs to the demo's own organisation.
- If no organisation is set up yet, New company now says so and names the command that sets one up.
- A Knockout report no longer carries a line telling the reader to remove the reviewer's notes before it goes to a client.
- The notes are reference material and the report says so where they sit. An instruction to edit the document was addressed to the lawyer and read by whoever opened it.
- `clearotron doctor`'s register check now tests the register your install is set up for. A register or key kept only in your install's settings file came back as not set, though doctor had just listed it. The check now reads that file too, and a value set in your shell still wins.
- You can now start a new company from the Company profile screen. It used to be reachable only from the company picker, which disappears as soon as you pick a company.
- Choosing a company on the dashboard now shows only that company's clearances. The buttons above the list used to change nothing.
- When a feature is switched off on your installation, the screen says so and what to change. It used to suggest trying again shortly.
- The link to the risk-framework guide opens in a new tab and goes straight to the section on writing your own. It also appears on the Company profile screen.
- The audit workbook's "What was searched" sheet is now in plain words. Its Result and Note columns carry the search log's own notes. Internal terms could reach them: a status such as "deferred", a full web address, a bare HTTP code. Those words are now replaced as the workbook is built, a republished report included. A search recorded as not run still reads as not searched. Search terms and names stay exactly as written, because they record what was searched.
- An assistant reading a knockout's filings through the connector now gets each filing's page at the trade mark office, as the report does. Where that register publishes no page for a single record, it gets the office and the number instead. Before, it got a reference that opens nowhere.

### For operators

- A deployment health check that could not finish now fails instead of reporting success. Two parts of the service check could skip themselves. One skipped when the installation did not say which installation it is; the other when the scan of the service files did not finish. Both used to note that they had not run and then pass.
- Set `CLEAROTRON_BOX` to `prod` or `test`. Those are the only two values the check accepts; anything else, including any other name, reads as unnamed and fails. The failure names the setting and says what went unchecked.
- The part that could skip itself is the one that notices a service that has stopped and stayed stopped. The other part lists what is running, so it cannot see something that is no longer there. While the first part is skipped, a service can disappear without the check saying anything.
- `clearotron doctor` now says where a company or project saved in the portal goes once it is recorded. Sometimes the settings folder sits in a copy of a repository that other work also pulls and pushes. The next person to do that then publishes those saves. Doctor now warns about this, and counts the saves still waiting to go. Publishing your settings on purpose is still supported: this is only a warning, and it does not change doctor's result.
- On a local install, setup no longer asks for a sign-in address. It uses your computer account's name at `localhost` and shows it once in the summary. An address already in your settings file is kept.
- The deployment health check now reports whether the component that updates an installation is itself up to date. It was the one part of a deployment the check could not identify. An installation kept current by an out-of-date updater could report healthy while serving stale code.
- An updater that cannot be identified is now reported as a failure rather than passed over. A copy old enough to predate this reporting writes nothing at all. That silence is the case worth knowing about, so it is treated as a finding.

## 0.3.0-beta.1

### New

- People, in the sidebar for anyone with Manage, lists who can use the installation, and adds a person.
- Enter their email address, choose what they may do and what they can see, and save. A sentence under the form says what they will and will not see, before you save. They sign in the same way you do; Clearotron issues no passwords.
- An installation that signs one person in on its own machine cannot hold a second. People says so, and links to how to put a login system in front of it.
- Each person now has two permissions, Run clearances and Manage, instead of a staff or client role.
- A person sees everything below the points they were given: the whole installation, an organisation, or a single company. Someone without Run has no New clearance. Someone without Manage has no People page and cannot add companies.
- The company menu groups companies by organisation when you can see more than one. Each organisation has its own Generic, listed first and marked Default. The top bar names your organisation when you can see exactly one.
- Clearances with no company set up now have a daily allowance per organisation, 20 unless the Generic profile sets another.
- Anyone with Run clearances on a whole organisation can start them. One organisation's clearances never use up another's, and a person with access to the whole installation is not limited.
- You can now choose which company a clearance is for on the page itself, and set up new companies in the browser.
- Those screens used to refuse to render until a company was chosen. They told you to pick one at the top left. That is not where the control is when the sidebar is collapsed. They now show you the companies instead. Each one says what it sells, how many marketplaces it covers, and which territories it defaults to.
- Setting up a company is a page, not a document. It needs a name. Everything else has a default, and the screen says what that default is. It refuses before writing anything, and says why. A name it cannot make a key from, a key already in use, or an email address another company claims. A company you create can run its first search straight away, with no restart, and stop or cancel that search like any other.
- The product now says company throughout. It used to say brand owner, account, client and customer for the same thing. The firm running the installation is named separately, in the top bar.
- Companies created through the settings page were saved without a risk framework. Their matters were then rated under the default risk framework, with nothing on screen saying so. Every company created now carries one, and says which.
- The setup wizard now asks for the organisation's name after the sign-in address, and the person who installs starts with access to everything.
- `clearotron grant add` sets a person's two permissions with `--run` and `--manage`; with neither, the person can look and start nothing.
- `clearotron framework <your-framework.md>` reads a risk framework and its manifest, and reports what they declare.
- Run it before either rates a matter. It prints the ladder in the framework's own order, the company the deck names, and the shape it is. Where the deck and the manifest disagree, it names the band and says what the deck did not do. It creates nothing, rates nothing and contacts nobody, and it exits non-zero when the pair is not ready. `clearotron brandowner add --dry-run` prints the same report.
- Getting the deck's shape wrong used to fail quietly. The profile screen showed the framework's title and your band colours, and silently omitted the box saying what the bands mean. The new command answers that question directly, using the screen's own read of the deck.
- The configuration guide now explains how to write your own risk framework, step by step.
- It gives the manifest in full. It says which fields are required, and what each one may contain. It shows the shape a deck needs for the profile screen to explain your bands.
- That shape was undocumented, and getting it wrong fails quietly. The screen still shows the framework's title and your band colours. The box saying what the bands mean does not appear at all.
- The guide also says what is checked and what is not. Nothing reads your rubric for sense. A framework that is subtly wrong produces confident ratings that look exactly like right ones.

### Fixed

- Installed under a folder named with `#` or `%`, setup's register check now reads the provider's cost instead of calling it unknown. It built the address of the provider's own declaration by hand, and those characters broke it. It now uses the address Node builds, which is also what Windows needs.
- When you have a configuration store set and a risk framework comes from the product's own files instead, the product now says so.
- Your store is looked in first, and the product's files answer when it is silent. The product ships decks under names you may also have chosen. So a deck that went missing from your store was replaced by ours rather than reported absent. Same band words, different rubric, nothing raised anywhere. The profile screen now writes one line naming what happened, and the new command reports it.
- The built-in triage framework's profile page explains its bands again.
- Its band sections stated their meanings as plain paragraphs, which the screen does not read. Every company without a framework of its own saw band colours and no explanation. The wording is unchanged.
- `clearotron doctor` now lists the companies your portal's key may start runs for.
- The key carries a list of the companies it may start runs for. A company added after the key was minted is outside it. Doctor reported the key's expiry and never its coverage. So the one command whose job is to tell you what a machine is configured for said nothing about it.
- It reads the company list the background services read, not the one a command run in a terminal would find, and it says which. The two can differ, and when they do, that difference is the answer.
- The line is a note, not a failure. Your portal takes a fresh credential at the start of every call, so a company outside the key is not normally refused. It is refused when the portal cannot take a fresh one, and the line says so and gives you the command to widen the key.
- On reports searched through Signa, each register finding now links to the office's own page for that record, where the office publishes one. Singapore publishes no such page, so its registrations are cited by number, and the report says why. A number that an office's page cannot take is cited the same way.
- A company you create in the browser now appears in your assistant's list of companies straight away.
- It used to appear only after the service restarted, although a search could already be started for it. Its projects were missing from the list in the same way, and so was its account in the search options.
- The check comparing the running service with the configuration store no longer calls a company the portal's key does not cover a disagreement. It names that gap on a line of its own, with the command that widens the key.

### For operators

- Who may sign in is now decided by each person's own entry in the guest list, and nothing else. On a local installation, the next `clearotron start` gives whoever signs in access to everything if the guest list has no `people` section.
- Any other installation with people on it needs one edit to its guest list (`CLEAROTRON_ACCESS_FILE`) before upgrading.
- Anyone admitted because of their email domain needs an entry under a new `people` section: `"everything": true`, `"run": true`, `"manage": true`.
- Each person who starts clearances needs `"run": true`, and each person who adds people or companies needs `"manage": true`. A person with no entry can see what their access covers, and start nothing.
- An organisation whose `accounts` is `"*"` needs the list of companies it holds instead. Until then the portal refuses to start, and names the entry. A company may be listed under one organisation only.
- `PORTAL_STAFF_DOMAINS` is ignored from this version on, and the portal says so at startup.
- After upgrading, sign in to check, and run `clearotron connect` again for each person whose assistant uses a key.

## 0.2.4

### Fixed

- A search that was planned and never run is disclosed on the report again, even when another search mentions the same word.
- Seven fixed sentences on the clearance report are now written for the person reading it.
- The demo now names the register its example run was captured against.
- The lines a client reads first are now checked for the profession's vocabulary and for sentences carrying more than one idea. The reviewing pass rewrites them before delivery. Nothing about the check is shown to the client, and no run fails over it. A report clearing a name like PREVAIL is unaffected, because the mark being cleared is never read as a legal term.
- The screen that will not start a search now gives advice that fits your machine.

## 0.2.3

### New

- A screening report now leads with the read. Each conflict shows its name, band, source and a one-sentence verdict. The paragraph arguing that verdict is one click away. Register filings appear as conflicts only where the reviewer rated them above the lowest band; the rest stay in the filings table.

### Fixed

- The configuration check no longer reports a problem when the client connector's address is reached with its own token. Putting a single sign-on front before it is the client's choice, and running it token-based is supported. The check still says the sign-in audience was not compared against that address, so it never implies the two agree.
- A bundled risk framework now states where it came from in words a customer can read. The note used to carry a confidentiality marking, a filename for a document not included, an internal reference number and revision history. It says whose framework it is, who stands behind it and which revision, and nothing else.
- A fresh install's brand-owner list now offers Generic and, with the demo, the demo account. It offered three of our test accounts as well, on the install route that clones the repository.
- A run record now says which version of the engine's command-line tool served it. A change in results can be traced to a tool upgrade rather than guessed at.
- The deployment check now says whether each scheduled job's timer is still armed. A timer-driven service reads "inactive" between runs and when its timer has been stopped. So a check that asked only about the service could report nothing wrong while the scheduled work had quietly stopped happening.
- A supplementary memo now succeeds on its first attempt. It cost two turns instead of one, and left a retried-stage mark on a report that had been delivered cleanly.
- Installing on a Node version the engine cannot run on now stops at once. It names the version you have, the version needed, and the command that fixes it. Before, the install finished and the first US register search failed with an error that never mentioned Node. The supported floor is Node 22.13 or newer.
- Setup now asks which address signs in, instead of turning it into an access rule covering everyone who shares its email domain.
- Five things a first-time reader could not act on.
- The New clearance screen now has a **Start a search** button. The button that ran a search used to say "Review clearance", and people could not tell it was the way to begin.
- The settings page no longer shows the engine as healthy when the engine program cannot be found.

### For operators

- Clearotron runs on Node 22.13 or newer again, down from 22.19, because its HTTP client moves back to version 7. Anyone who upgraded Node for the last release has nothing to undo.

## 0.2.2

### New

- An assistant on a clearance account can now answer "what if this were different" about a report already delivered. It writes a short memo reasoning over the evidence already gathered, instead of asking for a new search.
- A Knockout search now looks up what the owner of a registered right actually sells, and the report says where that answer came from. Before, the assessment inferred the owner's trade from the company name alone, then told you to go and obtain the registration's own goods list. The name is not evidence of the trade. It happened to read correctly on one search and would have read confidently wrong on the next.
- One engine process can now serve both people arriving through a tunnel and programs on the same machine holding an access key. It listens for the key on a local socket, which no tunnel can forward to, and the network door never accepts a key at all. Deployments that needed both used to run the process twice, on two ports, with two units to keep in step.
- A Knockout report now carries the whole assessment behind its ratings. You get the reviewer's notes and the reviewer's own opening read of each name. You also get the reasoning that holds a name at its rating, and what would move it. This was written during every search and reached only the audit workbook, so the report showed a rating without the thinking under it. The notes are marked as reference material rather than mixed into the findings.
- The tools that show how a search reached its answer now work on a Knockout search. You can ask what it found, what it looked at, where it searched and came back empty, and read the delivered report itself. Until now they returned nothing at all for a Knockout search, so anyone asking how one of these results was reached saw a blank record.

### Fixed

- The configuration audit now refuses when one of the files it reads is missing, instead of reporting that nothing sets the variables that file records. Its answer decides which settings look unused, so a file it could not read was being counted as a file with nothing in it.
- A scheduled deploy no longer updates the working copy while an experiment run is in progress. It now waits, as it already did for a clearance run.
- A client account asking about a mark in a knockout screen now receives the risk band, the reason for it and the findings behind it. It previously returned an empty answer.
- A knockout report no longer shows a register filing's risk band beside a line saying that filing carries no rating. The band shows when the reviewer gave one, and the line appears only when they did not.
- The unit inventory again records why every shipped unit that runs on no box is still shipped. One entry lost its reason when its name was superseded.
- Stopping the demo now stops everything it started, including when the stop signal reaches only the command you can see rather than the whole terminal.
- The architecture diagrams in the public documentation render with their intended colours again, and thirteen code comments state the colour they meant.
- The deployment check now reports the services a box is actually running. It had been asking systemd about unit names left behind by a rename, so a healthy box reported nothing running.
- The "your screen is done" notice for a knockout search now goes to the person who ordered it, with the operator kept as a copy. It previously went to the operator alone, whoever had asked for the search.
- The link in your completion email and message now opens the report. It previously pointed at a path the site does not serve, so it led to a sign-in and then a dead page. This affected every delivered report on both search products, in the email, the chat notice and the assistant's own answer. The workbook link in the same email was always correct and is unchanged.
- A live registration covering the goods you asked about is no longer left out of a report for want of room. It is reported, or the report says why it is distant.
- A what-if memo is now refused if it writes anywhere in the delivered run except its own memo folder, and the refusal names the file.
- A what-if question left queued when its run is archived now comes back with a reason, instead of never being answered.
- The delivery record now states plainly when a report's write-up length and ranking rules could not be checked against the delivered text. It says the rules were applied to nothing on that run. Before, this was recorded as an unlabelled failed check. It looked like any other, so a run could deliver with those rules unverified and nobody would see it.
- The deployment check now says which checkout a service is running from even when its unit file does not declare one.
- The demo and the install steps now start on native Windows, where they previously crashed on the first internal module they loaded.

### For operators

- Each run record now says whether the model id it observed was a pinned snapshot or an alias the provider can repoint.

## 0.3.0-beta.0

### New

- A Knockout report now carries the whole assessment behind its ratings. You get the reviewer's notes and the reviewer's own opening read of each name. You also get the reasoning that holds a name at its rating, and what would move it. This was written during every search and reached only the audit workbook, so the report showed a rating without the thinking under it. The notes are marked as reference material rather than mixed into the findings.
- The tools that show how a search reached its answer now work on a Knockout search. You can ask what it found, what it looked at, where it searched and came back empty, and read the delivered report itself. Until now they returned nothing at all for a Knockout search, so anyone asking how one of these results was reached saw a blank record.

### Fixed

- A live registration covering the goods you asked about is no longer left out of a report for want of room. It is reported, or the report says why it is distant.
- A what-if memo is now refused if it writes anywhere in the delivered run except its own memo folder, and the refusal names the file.
- A what-if question left queued when its run is archived now comes back with a reason, instead of never being answered.
- The delivery record now states plainly when a report's write-up length and ranking rules could not be checked against the delivered text. It says the rules were applied to nothing on that run. Before, this was recorded as an unlabelled failed check. It looked like any other, so a run could deliver with those rules unverified and nobody would see it.
- The deployment check now says which checkout a service is running from even when its unit file does not declare one.
- The demo and the install steps now start on native Windows, where they previously crashed on the first internal module they loaded.

### For operators

- Each run record now says whether the model id it observed was a pinned snapshot or an alias the provider can repoint.

## 0.2.1

### New

- `clearotron demo` now publishes all four example reports — one per product — instead of only the first.

### Fixed

- A report now keeps a mark the search confirmed, instead of dropping it because it was already noted on an internal working sheet. Where a mark is still missing, the run records it by name rather than closing the question.
- Asking a what-if question about a delivered report now returns a memo, instead of failing to find the run it was asked about.
- `doctor` no longer reports a working Cloudflare Access door as unprotected. An API-style door and a failing origin are now told apart, each with its own message. Neither is reported as a pass.
- the settings catalogue now lists `CLEAROTRON_CHECKOUT_DIR`, the path every service file points at. The installer still fills it in for you. It is written down so that anyone whose service will not start can look it up.

### For operators

- The `beta` channel now gets a release when there is something worth testing, days apart, instead of one on every merge.
- The configuration reference now explains the two deprecated search-log variables in full, instead of stopping mid-sentence.

## 0.2.1-beta.2

### Fixed

- `doctor` no longer reports a working Cloudflare Access door as unprotected. An API-style door and a failing origin are now told apart, each with its own message. Neither is reported as a pass.

## 0.2.1-beta.1

### Fixed

- the settings catalogue now lists `CLEAROTRON_CHECKOUT_DIR`, the path every service file points at. The installer still fills it in for you. It is written down so that anyone whose service will not start can look it up.

## 0.2.1-beta.0

### For operators

- The configuration reference now explains the two deprecated search-log variables in full, instead of stopping mid-sentence.

## 0.2.0

### New

- Two release channels. `npm install clearotron` stays on the tested release; `npm install clearotron@beta` follows every merge.

## 0.1.12

### For operators

- A release now publishes both the version waiting and the one it just prepared, so neither sits unpublished.

## 0.1.11

### Fixed

- A what-if on a delivered report now returns its memo. The previous release announced this before it worked; from this version it does.

### For operators

- On a box running the services, the check-up now reports what those services read rather than what the shell you typed in happens to carry.
- `npm install clearotron` gives you the tested release. `npm install clearotron@beta` gives you the newest, published within minutes of every merge.

## 0.1.10

### Fixed

- The check-up no longer reports that nobody can use the portal on an install where signing in works. It now reads the settings the running services load.
- Restarting no longer logs a warning saying searches will fail. The portal sometimes starts before the door it calls, and that clears itself within seconds.
- Stopping the product and starting it again now works. Before, the start refused because the assistant connection that stopping deliberately leaves running was still there.

## 0.1.9

### Fixed

- Asking a delivered report a what-if now returns a memo — the request used to be accepted and then dropped before anything ran.
- A clearance no longer stops because its placement section was worded differently. The section is accepted on what it contains.

### For operators

- A run stopped by a provider's usage cap now says so and how long it waited, instead of reporting the provider as overloaded.

## 0.1.8

### For operators

- A new version now reaches npm within about a minute of its release being merged, instead of waiting for the next unrelated change.

## 0.1.7

### Fixed

- A search skipped as a duplicate now says which earlier one it matched and when, so it cannot be mistaken for a submission that vanished. It also says how to force a genuine re-run.
- The connect steps on a delivered report now match what Claude actually asks for, and are dated with when we last checked them. The old steps waited for a sign-in that never came.
- The setup wizard explains its engine check in one plain line. It also says what a wrong register key costs you when setup cannot test it.

### For operators

- Installing a server now fills in the address list the engine door needs, from the port it binds and your public hostname. It was the one such setting left to type by hand.
- A server install now starts before a search register is chosen. The portal and doors come up, and each search is refused when ordered, naming the setting to fill in.

## 0.1.6

### For operators

- A node_modules borrowed from another checkout makes npm compare the wrong tree. Six licence checks then fail as if the code were at fault. The refusal now names that cause, points at the symlink and the tree it came from, and says which command fixes it. It also stops printing thousands of rows that scrolled the explanation off the screen. A genuine licence problem is unaffected and still fails with its own message.
- The deploy health check now reads whether this box drains continuously or on a timer, and says which posture it read. On a timer-driven box, no drainer between ticks was reported as a fault. It is the normal resting state there, and the check no longer calls it a failure. Where a worker holds the queue open, an absent drainer is still the outage it always was. A posture the check could not read is still a failure, never a pass.

## 0.1.5

### Fixed

- The demo's help now lists every example clearance it ships and says which one runs by default, so none stay hidden.

### For operators

- A background install that stops because engine settings are missing now names the files to put them in. It used to point only at the setup wizard, which will not run outside a terminal. So a scripted or hosted install was being sent somewhere it could not go. The missing report-pool setting is the same.
- When systemd refuses to start one of the installed services, the background install now says what systemd said. It names which service refused and which ones are already up. It also says that re-running finishes the job. It used to end in a raw crash dump.
- An install step that refuses no longer claims it wrote new keys first, so a failed run cannot look like a partly finished one.
- A server install now refuses before installing services that cannot run, naming each missing setting and the file to put it in.
- When a port is already in use, the message now names the configuration file it actually reads, so the setting goes where it works.
- Connecting now says when it would point your deployment at a different copy of the software, and refuses when the running services disagree.
- Changing the client connection port and re-running the install step now updates the addresses it accepts, so the service no longer refuses its own.
- A warning about the ops access key now prints a command that preserves the holder and permissions it already had, instead of widening them.

## 0.1.4

### New

- The install guide names both provider settings an assistant's sign-in depends on. `clearotron doctor --probe-connector` asks your address whether each assistant maker can sign in.
- The portal now checks at start-up whether the engine it submits to will accept it, and says so in its log. Changing the engine's sign-in used to break Start silently.
- Ask a what-if about a delivered report and get a supplementary memo over its archived evidence, without touching the report.

### Fixed

- A server install now generates the portal secret it needs, so the portal starts instead of exiting at boot.
- A report now says a case-law source could not be confirmed, rather than saying this installation does not have it.
- An address only this machine can reach is no longer described as reachable from the internet. A key that could not be written down now names the missing setting.
- Connecting an assistant no longer reports the connector as closed when it cannot reach the session bus. It also no longer stops on a signing secret the installation already holds.
- Connecting an assistant now says what went wrong when it stops part-way, and what it had already changed.
- Checking a settings file now reports on the file you named, not the one this machine happens to use.
- Installing Clearotron from npm works again — recent releases failed before any files were written, so nothing could be installed or run.
- Reinstalling the services no longer overrides the port and address you set for the assistant connector. The connector's unit reads them from your settings file like every other service.
- The portal now runs on the current React, TypeScript and Vite, and its download is smaller because build comments no longer ship to the browser.
- The case-law sign-in instructions now produce a credential that survives its first renewal, and verify that it does.

### For operators

- The live-surface check no longer calls a healthy installation broken over a service file the product never shipped.
- the configuration page now shows this deployment's live settings, and says if the last run used different ones.
- the shipped multi-country demo is now the same run family as the other three, not an older capture from a different customer.
- The end-to-end harness now recognises the worker draining queues here, instead of offering to start a second one.

## 0.1.3

### For operators

- The engine's HTTP client moves to its current major version, which needs Node 22.19 or newer. Installs on an older Node 22 must upgrade Node first.

## 0.1.2

### New

- A finished report can now be asked what changes under a stated assumption, answered by a short memo over the evidence already gathered. Nothing is searched again and the report is not altered.

### Fixed

- A clearance no longer fails part-way because a section heading was worded differently. The report is accepted on what it contains.
- A zone with too many results to work through is now recorded, not left blank where it could read as searched and clean.
- A clearance stopped by a provider's usage limit now waits for that limit to reset, instead of giving up and reporting a failed run.
- A what-if about a finished report is answered under the same risk framework as the original run, or declines rather than switching.
- Reports can no longer say a territory was searched when it was not. The wording is corrected before the report reaches the client.

## 0.1.1

### New

- Releases are now signed. Each npm package carries a record of the exact source and build it came from, so an install can be verified against this repository.

### Fixed

- The instructions for running from a clone no longer show a short command form that only a global install provides.
- A case-law sign-in that is present but no longer usable is now reported as such, instead of being counted as ready.
- The package now includes its third-party licence notices, and they list every package it bundles.
- The connection steps shown for Cowork and Perplexity now match what those apps actually ask for.
- The demo's port setting now moves every connection it opens, so a demo cannot take the ports of an installation running beside it.
- Stopping the demo now closes every connection it opened, instead of leaving some listening.
- Installing Clearotron no longer downloads an AI vendor toolkit that the product never uses.
- Removing the demo is one folder again: nothing it writes lands outside the folder it names, and running it leaves the installed files untouched.
- Settings renamed in an earlier release are now reported at start-up and by `clearotron doctor`, so an upgrade cannot quietly ignore them.
- Settings now live in `~/.config/clearotron/` and survive an upgrade — before, upgrading a global install threw them away, credentials included, while reporting success.
- The demo now offers only the two example accounts it ships with; three names that were only test material are gone.
- An assistant connected to Clearotron no longer asks permission before reading; it still asks before starting or stopping a search.
- The demo now says plainly when a search type has no sample run, and lists the ones it has. Nothing is started and nothing is charged.

### For operators

- Updating an installation built from source now rebuilds the web interface, so it no longer serves the previous one after an update.
- Stopping a backgrounded command now stops everything it started, instead of leaving the engine, client and portal connections listening.
- Server installs no longer stop accepting new clearances after 30 days. The internal key renews itself on every start, and `clearotron doctor` warns a week before it would lapse.
- The portal now reports its screens as out of date when they are older than the sources they were built from, instead of ready.

## 0.1.1-beta.1

### Fixed

- A case-law sign-in that is present but no longer usable is now reported as such, instead of being counted as ready.
- The package now includes its third-party licence notices, and they list every package it bundles.
- The connection steps shown for Cowork and Perplexity now match what those apps actually ask for.
- The demo's port setting now moves every connection it opens, so a demo cannot take the ports of an installation running beside it.
- Stopping the demo now closes every connection it opened, instead of leaving some listening.
- Installing Clearotron no longer downloads an AI vendor toolkit that the product never uses.
- Settings renamed in an earlier release are now reported at start-up and by `clearotron doctor`, so an upgrade cannot quietly ignore them.
- An assistant connected to Clearotron no longer asks permission before reading; it still asks before starting or stopping a search.

### For operators

- Updating an installation built from source now rebuilds the web interface, so it no longer serves the previous one after an update.
- Stopping a backgrounded command now stops everything it started, instead of leaving the engine, client and portal connections listening.

## 0.1.1-beta.0

### New

- Releases are now signed. Each npm package carries a record of the exact source and build it came from, so an install can be verified against this repository.

### Fixed

- Removing the demo is one folder again: nothing it writes lands outside the folder it names, and running it leaves the installed files untouched.
- Settings now live in `~/.config/clearotron/` and survive an upgrade — before, upgrading a global install threw them away, credentials included, while reporting success.
- The demo now offers only the two example accounts it ships with; three names that were only test material are gone.
- The demo now says plainly when a search type has no sample run, and lists the ones it has. Nothing is started and nothing is charged.

### For operators

- The portal now reports its screens as out of date when they are older than the sources they were built from, instead of ready.
- Server installs no longer stop accepting new clearances after 30 days. The internal key renews itself on every start, and `clearotron doctor` warns a week before it would lapse.
