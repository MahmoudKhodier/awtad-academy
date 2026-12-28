# Pause and withdrawal dates

The online family form offers the 1st and 15th in Cairo. The selected date is the earliest day the office may approve a change. The term stays unchanged until a staff member approves the request.

| What the office sees | What staff can do |
| --- | --- |
| Awaiting date | Leave the request pending or decline it with a reason. |
| Due today or Overdue | Check the original term and reply to the family. Approval changes the status immediately. A late approval takes effect that day. |
| Check term | Check the dates and program with the family. If the request cannot be applied, decline with an explanation. A different term needs its own request. |

The family can cancel a pending request. If a date falls after the selected term ends, the form offers **Send for review only**. The request stays attached to that term even if the student renews. Office staff can still reply by declining. There is no automatic change at midnight.

## Records and safeguards

- New dated requests from the form store the preference in `starts` and a copy of the selected term’s ID, program, start and end in `stopTerm`. The service checks these against the student’s own subscription and the date choices available at submission. A decision cannot change the original request.
- The office and service use `Africa/Cairo`. The service checks its own clock when saving. Approval must match the original term as it stood before the save. The preferred day and approval day must both fall within that term, including its last day. An ended, missing or changed term needs review. A pause requires an active term. Withdrawal also works for a paused term.
- The only subscription field changed by a dated approval is `status`. A pause sets it to `paused`, a withdrawal to `expired`. Both sides show the actual effective date from `handledAt` in Cairo alongside the preference. A decline or cancellation leaves the term alone.
- Older dated tickets lack a linked term. The previous online form recorded the period at the end of its first line in both languages. That range restricts the possible match. A note on another line cannot replace it. Without a recorded period, the office must verify and explicitly select a single matching term covering the date. Missing or ambiguous matches block approval. Undated requests keep manual term selection, and renewals keep their separate workflow.
- This workflow does not cancel lessons, record attendance, change session counts, calculate refunds, alter payments or post to a ledger. Separate staff edits to subscription records remain independent.

## Verification

The request and office tests cover both languages, date choices, pending and due labels, declines, changed and expired terms, older requests and renewals. The loopback service tests use synthetic records in memory. They check Cairo midnight in winter and summer, rollback of early and wrong-term saves, and unchanged lessons and entries.
