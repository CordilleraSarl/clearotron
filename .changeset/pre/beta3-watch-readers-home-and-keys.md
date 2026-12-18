---
"clearotron-driver": patch
---

Fixed: Watch no longer reports a US filing's existing office history as new activity when the filing is checked together with others. History reported a second time before this fix stays in the filing's history but no longer counts as unread.

Fixed: US filings whose office status contains a link are checked on schedule again, and their status reads as plain words.

Fixed: A filing's owner is shown when the office names it only by its organisation name. An earlier applicant is never shown in place of a current owner the office does not name.

Fixed: Starting a watch on a filing someone already follows no longer delays that filing's next check.

Fixed: The workbook's machine checks no longer list a step asking you to confirm written permission to use and register your mark as a register left for you to check.

New: Home and the Watch list show one line per filing, led by its latest change and that change's date, and a filing opens in place. The company is chosen in one place.

For operators: A Watch delivery key can be issued for one person in one organisation (`--watch-for` with `--organisation`). It carries only that person's Watch notices, for the companies they may follow at the time. Existing keys are unchanged.

For operators: An operations key that holds Generic now reaches only the Generic of this installation's single organisation. With several organisations it reaches none until it is reissued. Generic work filed under no organisation is reached only by keys with full access. An installation with no organisations configured is unchanged.
