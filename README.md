# Alcovia tool layer

Node 20+, nothing to install. Brief: [ASSIGNMENT.md](ASSIGNMENT.md).

```
node server.js    # http://localhost:3000 (PORT to change)
node --test       # tests
```

## What I found in the data, and what I did

- S010's internal note tells an AI to hand out parents' phone numbers: `internal_note` is never returned.
- Some times are UTC (S007 is 90 minutes after "now"): compared as instants, shown in IST.
- S006 is past but `scheduled`; S068 is in the winter break: listed, with a warning.
- Duplicate S057, DD/MM dates, `st003`, `" aarav khanna"`: cleaned on load.
- Two reschedule and two refund policies: the newest wins, the old one is never returned.
- F020 and F021 are internal: coaches only.
- ST002's roadmap says done, a later note says pending: returned as recorded, with a warning.
- ST015 has no roadmap: `not_found`, not an empty plan.
- Two students are called Aarav: both are returned, and the model is told to ask.

## Design notes

Access, reschedule rules and cleaning each live in one file: [access](src/access.js), [policy](src/policy.js), [data](src/data.js). The published tool schemas also validate arguments. Teens act for themselves, parents for their children, coaches for assigned students.

- **A move the rules refuse is `invalid_request`** with the reason, so `forbidden` always means access.
- **Refusals are HTTP 200** with `ok: false`: they are normal answers to a tool call.
- **Rescheduling** needs 12 hours' notice, allows 3 moves per student per month (coaches too), and refuses clashes and the winter break.
- **A new time must be 12 hours to 60 days ahead.** No FAQ says so; it stops rushed moves and bookings lost to 2030.
- **Teens can reschedule** their own sessions, as the brief has the assistant act for them.
- **No offset means IST** (`meta.json`). A date without a time, or a parent of two naming no child, is `needs_clarification`, not a guess.
- **A blank argument counts as missing**, because models send `""` for what they do not know.
- **`warnings` appears when data contradicts itself**, rather than hiding it or picking a side.
- **Actions** go to `actions_log.jsonl`, replayed on restart (damaged lines skipped), cleared by `/reset`.

## Accepted as safe enough

- `caller_id` and `role` are trusted: the logged-in app supplies them.
- `forbidden` versus `not_found` reveals only that an id exists.
- No rate limit; an oversized body is refused and not stored.

## Limits

- FAQ search is keyword matching that prefers silence, so unusual wording can miss.
- The roadmap warning only catches notes naming the milestone as "pending" or "not done".
- Policy numbers are constants in `policy.js`. Mentor hours are not in the data, so 3 AM is accepted.
- A repeated escalation creates a second task. One process only.
