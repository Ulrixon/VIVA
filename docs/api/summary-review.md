# Summary review · 19.3

The grader workspace reads `GET /SummaryReview?submission_id=21`. Its bearer token identifies the actor. The database checks the active account, active submission and active roster. The primary TA or a supervising course instructor may review the overall comment. A second grader has no access to this shared review. An approved exam or submission is read-only. Apply [the summary-review migration](../../database/migrations/2026-11-25-summary-review.sql) before deploying the API.

A response contains `submission_id`, `saved_comment`, `locked`, the latest `decision` and a pending `draft` with `id` and `text`, or null. The workspace shows the current saved comment separately and only submits an explicit decision.

```json
{"submission_id":"21","draft_id":"7","action":"accept","text":"Clear reasoning with two examples.","expected_comment":null}
```

Send that body to `POST /SummaryReview`. Accepting checks the reviewed draft ID and the previously read comment. The function records the exact text in `submissions.final_comment` and appends a `summary.reviewed` audit event in the same transaction. Its `new_value.decision` is `Accepted` or `Accepted with edits`. Discard sends `action: "discard"` and `text: null`, consumes the named draft and preserves the current saved comment. An already reviewed or superseded draft returns 409. Reloading shows the committed review.

The 19.2 producer is absent on this base. Its proposed handoff is a new immutable `grading_summary_drafts(submission_id, original_text)` row written by the trusted producer. The newest ID wins. A generated summary is never a final comment until a grader accepts it.

After approval, download `GET /ExportGrades?exam_id=…&format=comments`. The separate Canvas grade-import layout contains scores. The existing comments exporter retains its spreadsheet formula escaping. [Export format](grade-export-contract.md)

For the local UI demo, run the frontend dev server and open `/previews/sprint5/summary-review/`. Edit the draft, simulate a failure and confirm that the saved comment and draft are intact. Disable the failure, accept, and reload. Switch to response 22 and discard. This development example stores only synthetic data in session storage. The database integration tests exercise the actual persistence, approval, export source and audit trail.
