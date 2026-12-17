# Watch

Follows one US or EU trademark application by office and application number, and records each change of its
status, so the person following it hears when the office records a change. It reads the office's own record
and never starts a clearance, runs a model or searches.

The worker runs the checks only when `CLEAROTRON_WATCHING` is `on`; unset, nothing here runs. A source is offered to
watches only once a live read through it has been compared with the office's own page; both are (2026-12-16, recorded
in `source-catalogue.mjs`). No notice is handed to the outbox until delivery is set up for watch notices.

| File | What it does |
|---|---|
| `application-number.mjs` | Normalises the number per office: the US eight-digit serial, the 79 series included; the EU application number, padded to nine digits. Refuses registration numbers and international registrations by name. |
| `office-read.mjs` | Reads one filing through one source and matches the reply by office, number and kind, never by name. Keeps the office's own status, code and date, and names every other answer. |
| `source-catalogue.mjs` | One fixed source per office, each unavailable until proved: what each needs, each office's switch, and a source's state from settings alone. Loads nothing, so setup can plan from it. |
| `sources.mjs` | The catalogue with each source's reader attached. |
| `sources/euipo.mjs` | The EU office's record, from EUIPO's Trademark search API, production only. |
| `sources/uspto-tsdr.mjs` | The US office's record from TSDR, at USPTO's documented address with its documented header, fixed in code; the installation's TSDR key is its one setting. |
| `activity.mjs` | The office's dated entries beside the status, one list per source part: each entry kept once by the office's number or its counted content, the first whole list a silent baseline, and a list missing or partial kept unverified until the next whole one. |
| `sources/uspto-tsdr-documents.mjs` | Each requested US filing's documents from one grouped document-metadata reply, sorted by each row's own serial: a serial with no rows is not read, and a row without a serial, a repeated row or a link off the office's domain leaves the lists incomplete. Sends nothing. |
| `sources/uspto-ttab.mjs` | The Trademark Trial and Appeal Board's record of a watched US filing, from USPTO's daily TTAB file (`TTABTDXF`): each proceeding by its type, the side the filing is on, and each Board entry with its own code, wording, date and the date it gives, as one `us-board` activity part. A day the listing lacks or that is not read stays unread. Unavailable until proved; its transport is injected. |
| `compare.mjs` | What one read means against the last good one: unchanged, a change, a wording correction, a stale reply, or a source change that cannot be compared. |
| `health.mjs` | When one filing's checks count as interrupted. |
| `filing-state.mjs` | One filing's shared record and what one check does to it. Each change is saved with the watches it is owed to, in one write. |
| `store.mjs` | Where the records live (the workspace, never the served pool), and how they are written: whole, by rename, under the filing's lock. |
| `watches.mjs` | One person's watch: start from a confirmed read, stop, resume, mark a change read, and that person's own view. |
| `access.mjs` | Whether a watch's person may still order a clearance in its company. |
| `checker.mjs` | One pass: stop the watches of people who lost access, then read each due filing once. |
| `board-pass.mjs` | The Board's daily files in a pass: the days each filing still needs, from the day Board checks began or its earliest follower's start, its unread days retried; each day fetched once per pass, and a pass with no daily-feed reader recording the Board as not read. |
| `readiness.mjs` | Whether each part of a check could run and which existing setting it needs, by name only; and the worker's internal switch for the activity rehearsal, which nothing writes. |
| `schedule.mjs` | Runs the passes in the background, one at a time. |
| `service.mjs` | What a person does with their own watches, whichever surface they use: list, open, find, start, stop, resume and mark read. Another person's watch is answered as one that does not exist. |
| `notice-packets.mjs` | What each notice says, in the approved design's sentences, and what is still unworded. |
| `packet-names.mjs` | Names and recognises a Watch packet so the failure route can check its receipt. |
| `episodes.mjs` | Groups interruptions across people, pairs each with its recovery, and gives status and the operator's route a count of affected filings. |
| `deliver.mjs` | After each pass: records every watch's receipts and hands what may be sent to the outbox, from the moment delivery was set up, and marks uncertain a packet that left the outbox with no send confirmed. |
| `notices.mjs` | The notices each person is owed, and a receipt for each: saved, pending, sent, failed or uncertain. |
| `delivery-test.mjs` | An administrator's test message, and the only thing that starts watch notices: the moment it is confirmed sent. A later test never moves that moment. |
| `settings.mjs` | What Installation settings shows: each office's source and its health, and where notification setup stands. |
| `setup.mjs` | What terminal setup offers for watching and what each answer writes: watching on or off, and each office's source or off. Reads no office; an upgrade that does not choose watching writes nothing. |
