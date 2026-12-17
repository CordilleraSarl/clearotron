# Requests for access

*A person who has no access yet can ask for it on a web form. The request waits on a list until someone who
admits newcomers answers it yes or no.*

Two parts, kept apart on purpose:

- **The request endpoint** (`driver/access-request-service.mjs`) is the one door a person reaches without
  signing in. It answers `POST /request` and nothing else, and all it can do is add a request to the waiting
  list. It runs as its own process on its own port and loads none of the portal's code, so the sign-in door in
  front of the portal stays shut.
- **The waiting list** (`driver/access-requests.mjs`) lives in the workspace, one record per email address.
  The people who answer it reach it through the operations connection, each with their own key.

## The endpoint

It takes a JSON or form-encoded body with `name`, `email`, `firm`, `role`, `country`, `wantsToSearch`,
`termsAccepted` (true) and the bot check's token (`cf-turnstile-response`, the name the widget gives it, or
`turnstileToken`). Every field is required.

| Reply | When |
|---|---|
| `202 {"ok":true}` | the request was added, or joined an earlier one from the same address. The two are answered alike, so the endpoint never tells anyone who has asked before |
| `400 {"ok":false,"problem":"<field>"}` | a field is missing or does not read; `problem` names the field, or `terms` or `bot-check` |
| `403 {"ok":false,"problem":"origin"}` | a page from an origin not in `ACCESS_REQUEST_ORIGINS` posted |
| `413`, `415` | the body is over 16 KB, or is neither JSON nor a form |
| `429 {"ok":false,"problem":"too-many"}` | the sender, or the endpoint as a whole, is over its limit; `Retry-After` says when to try again |
| `503 {"ok":false,"problem":"unavailable"}` | the bot check could not be made, or the list could not be written. Nothing was kept |
| `404` | any other path or method |

What stands between the internet and the list:

- **A bot check** (Cloudflare Turnstile), verified with the widget's secret before anything is written.
- **Limits:** 5 requests an hour from one sender, and 60 an hour in all.
- **A hidden field, `website`,** that a person never fills. A request that fills it is answered as accepted and
  not kept.
- **A body cap and short timeouts.**

The words a visitor reads (the form, its error lines, the terms) belong to the page that hosts the form. The
endpoint returns codes, never sentences.

### Settings

| Setting | |
|---|---|
| `CLEAROTRON_WORK_DIR` | required: the workspace the operations connection reads the list from |
| `ACCESS_REQUEST_TERMS_VERSION` | required: the version of the terms the form shows, kept on each request |
| `ACCESS_REQUEST_TURNSTILE_SECRET` | required: the bot check's secret key |
| `ACCESS_REQUEST_ORIGINS` | the web origins whose pages may post, comma separated |
| `ACCESS_REQUEST_CLIENT_IP_HEADER` | the header a proxy in front puts the visitor's address in, such as `CF-Connecting-IP`. Unset, the connection's own address is counted, which behind a proxy puts every visitor under one limit |
| `ACCESS_REQUEST_HOST`, `ACCESS_REQUEST_PORT` | where it listens: `127.0.0.1` and `18806` unless set |

The endpoint refuses to start without the three required settings. Run it with
`node driver/access-request-service.mjs` and put the public route to it in front, for example a tunnel or a
reverse proxy. Nothing else needs to be public.

## The waiting list

One record per address:

```json
{
  "id": "ar-5k2m9q7w1c4e8b0d",
  "email": "ana.field@ridgeline.example",
  "name": "Ana Field",
  "firm": "Ridgeline Partners",
  "role": "Trade mark counsel",
  "country": "CH",
  "wantsToSearch": "A name for a new coffee brand",
  "terms": { "version": "trial-terms-1", "acceptedAt": "2026-12-18T09:12:44Z" },
  "receivedAt": "2026-12-18T09:12:44Z",
  "laterRequests": [],
  "laterCount": 0,
  "invitedBy": null,
  "answer": null,
  "enrolment": null,
  "notices": {}
}
```

- A later request from the same address joins the record in `laterRequests` and changes nothing else.
- `answer` is `null` until the first answer, then `{ "decision", "by", "at" }`. `by` is the name on the key
  that answered, never a value the call supplied.
- `enrolment` is `null` until a yes, then how far enrolment got (below).

## What a yes does

A yes enrols the person in the same call, with nobody else acting, and no restart of anything. In order, each step
recorded on the request before the next starts, so an enrolment stopped part-way resumes where it stopped:

1. **The keys.** A new organisation named as the request's `firm` field gives it, and one company of the same name, each on a key nothing
   holds yet. An organisation or company that already exists is never joined: `ridgeline-partners-2` is taken instead.
2. **The company**, created through the company store's own create, as the portal's New company creates one.
3. **The access file, in one write:** the organisation with its company, the free registers assigned, the trial plan
   (each person 1 Knockout search and 1 other search a day), and the person with Run and Manage.
4. **The sign-in door:** the address is added to the trial sign-in policy. The portal checks the access file at every
   sign-in, so nothing restarts.
5. **The welcome** becomes owed, for whoever sends it (the `welcome` notice).

`enrolment.state` is `done`, `enrolling` with `lastError` (a step failed; `enrol_access_request` or
`clearotron access enrol` resumes it), or `stopped` with the reason staff must settle:

| Stopped because | |
|---|---|
| `already-has-access` | the address is already in the access file. A person's Run and Manage are their own, so enrolling them would change what they hold everywhere |
| `no-key-from-firm` | the request's `firm` field gives no key, such as a name of punctuation alone |

**No sign-in door, no start.** With neither the Cloudflare settings nor the recording stand-in set (below), a yes is
recorded, nothing is made, and the answer says why: a person in the access file but not at the door would hold an
organisation they cannot reach.

### The sign-in door

| Setting | |
|---|---|
| `CF_ACCESS_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_ACCESS_TRIAL_POLICY` | a Cloudflare API token with "Access: Policies Write" and "Access: Users Write", the Cloudflare account it belongs to, and the one Access policy kept for the people this list admits. Attach that policy to every Access application a trial person signs in through. Only that policy is ever read or written |
| `CLEAROTRON_ACCESS_DOOR_RECORD` | for an installation with no Cloudflare door: every admission and removal is written to this file as one JSON line, and nothing leaves the machine |

## Removing an organisation

`clearotron access remove <organisation>` takes the organisation's people out of the access file and, for each address
that then holds no other access, off the trial sign-in policy, freeing the seat the person held. The organisation, its
company and its searches stay.

## The daily summary

`trial_daily_summary` gives one calendar day, in Europe/Zurich time: requests received, answers given, and requests
still waiting; and for the organisations this list enrolled, their searches per organisation and per person (an Urgent
order counts two, as the allowance counts it), the searches that failed, and the organisations that added their own
register key. The searches are read from the usage record every claimed order writes. `empty` is true on a day with
nothing to report, and no summary is owed for it.

## The tools

On the operations connection. Each is ops-only, and a key with a list of verbs calls one only when its own name
is on the list. The two reads are verbs too, because the list holds the names and addresses of people asking for
access.

| Tool | What it does |
|---|---|
| `list_access_requests { state? }` | the list, oldest first: `waiting` (the default), `answered` or `all`. Each record carries `owedToYou`, the notices this key may claim on it now. Reads only |
| `answer_access_request { requestId, decision }` | `yes` or `no`. The first answer settles the request; a later one, from any key, changes nothing and returns the first in `alreadyAnswered`. A yes enrols, and `enrolment` says how far that got |
| `enrol_access_request { requestId }` | finish an enrolment that stopped part-way, from the first step not done |
| `claim_access_notice { requestId, notice }` | claim a notice before sending it. `request`: a new request, once to each key. `answered`: who answered, once to each key that did not. `welcome`: to the requester, once in all, after enrolment. `summary`: one day's summary, with `day` in place of `requestId` |
| `mark_access_notice { requestId, notice, outcome, via }` | what happened to a claimed notice: `sent` and `uncertain` close it; `failed` gives the claim back. A claim not settled within an hour is treated as possibly sent, and is not offered again |
| `trial_daily_summary { day? }` | one calendar day's figures in Europe/Zurich time (see above). `empty` is true on a day with nothing to report |

A courier sends each notice once this way: list, claim, send from the request the claim returned, mark.
