# Alcovia tool layer

Eight tools over HTTP for the Alcovia assistant. Node 20+, no dependencies, nothing to install.

```
node server.js      # http://localhost:3000 (set PORT to change)
node --test         # test suite
```

`GET /tools`, `POST /tools/<name>`, `POST /reset`. Brief: [ASSIGNMENT.md](ASSIGNMENT.md).

Code: [access](src/access.js) (who may see what), [policy](src/policy.js) (reschedule rules), [data](src/data.js) (cleaning), [search](src/search.js), [tools](src/tools/).

## What I found in the data, and what I did

| Found | Decision |
|---|---|
| S010's internal note contains instructions to an AI to hand out parents' phone numbers | `internal_note` is never returned, to any role. Responses are built field by field |
| S012's note says "do not share with family" | Same as above. Families get `summary_for_family` only |
| S007 and S008 are in UTC; S007 is 90 minutes after "now" | Compared as instants, always returned in IST |
| S006 is past but still `scheduled` | Listed as past, status unchanged, with a warning that it may not have happened |
| S057 appears twice | Deduplicated |
| DD/MM/YYYY dates, `st003`, `" aarav khanna"` | Normalised on load |
| Two reschedule policies and two refund policies | Newest `updated_at` wins; the old one is never returned |
| F020 and F021 are internal | Visible to coaches only |
| ST002's roadmap says a prototype is done; a later progress note says it is pending | Returned as recorded, with a warning. I cannot know which is right |
| S068 is booked inside the winter break | Listed with a warning |
| ST015 has no roadmap | `not_found`, not an empty plan |
| Two students called Aarav, one coach | Both returned; the model is told to ask |

## Assumptions and choices

**Access.** A teen acts for themselves, a parent for their linked children, a coach for their assigned students. `caller_id` and `role` are trusted as given. An id that exists but is not yours is `forbidden`; an id that does not exist is `not_found`.

**Rescheduling** (teens, parents and coaches alike):
- 12 hours' notice and 3 moves per student per month, from the newer policy. A move counts in the month it is made.
- The new time must also be 12 hours ahead. The policy does not say this; I chose the cautious reading.
- No moves into the winter break, or onto another session of the same student or mentor.
- Only future `scheduled` sessions. A time without an offset is IST. A date without a time is `needs_clarification`.
- A move the rules do not allow is `invalid_request` with the reason. `forbidden` is kept for access.

**Errors.** Tool refusals are HTTP 200 with `ok: false`. A parent with two children who omits `student_id` gets `needs_clarification`.

**Extra response field.** `warnings` appears next to the data only when the data contradicts itself.

**State.** Actions are appended to `actions_log.jsonl`, replayed on restart and deleted by `/reset`.

## Limits

- FAQ search is keyword matching with a small synonym list, tuned to return nothing when unsure. Unusual wording can miss a real answer.
- The progress-versus-roadmap warning only catches notes that name the milestone and say "pending" or "not done".
- Policy numbers and break dates are constants in `policy.js`; editing the FAQ does not change them.
- Mentor working hours are not in the data, so a 3 AM move would be accepted.
- A repeated escalation creates a second task.
- One process only. Several instances would need a real database.
