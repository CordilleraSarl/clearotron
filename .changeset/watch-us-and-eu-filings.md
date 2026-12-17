---
"clearotron-driver": minor
---

New: Watch follows a US or EU trademark application by its office and application number. It reads the application's current status from the office on each source's schedule, hourly for both the USPTO and the EUIPO source, and records a change of status when a check finds one, with the office's status date when the office gives one; a change made and reversed between two checks is not seen.

New: A watch starts from the Watch list, from a filing cited in a report, or by asking a connected assistant, after confirming the filing found; each change stays unread in the Watch list until it is marked read.

New: Setup now asks whether this installation runs clearances, watching, or both; watching needs one office connection, a USPTO TSDR key for US filings or EUIPO access for EU filings, and an upgrade leaves it off until it is chosen.

New: Status changes are sent through the service that already delivers finished clearances, once an administrator's test message is confirmed sent; until then they appear in the Watch list only.

For operators: When a watched filing's checks stop, for example because the office refuses the installation's key, the people following it and the operator are each told once, and told again when checks resume; `clearotron status` shows the same.
