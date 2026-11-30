# Sprint 5 19.3 — Review draft summaries before saving the export comment

## 2026-11-25

A grading-workspace panel keeps the draft separate from the saved submission comment. Only acceptance writes the exact edited or original text. A discarded draft leaves any existing comment alone. Database writes, the decision and its audit event share one transaction. The server checks course/roster access, approval, the current draft ID and the previously saved comment.

2,462 frontend tests, 1,813 backend tests, and 309 database tests. The authenticated comments export rendered both PostgreSQL results: the accepted text retained its quotes, newline and trailing space, and the discarded draft produced an empty field. Chromium exercised editing, a failed save, retry, acceptance, reload and discard.

Implemented but awaiting the 19.2 producer. The review, database persistence, audit and export behavior are locally verified with seeded drafts. Production requires the migration, backend deployment and a producer that supplies immutable draft rows.

The review-only browser entry is /previews/sprint5/summary-review/. Production builds exclude its synthetic records.

## 2026-11-26 — PR #98 merge with main

Merged main at `0b20885`. The canonical schema retains main’s question recordings, exam statistics and TA drift sections, followed by the summary-review migration. The route-guard matrix includes both summary review and TA drift.

2550 frontend tests and a production build passed. The full backend and database suites passed 1886 and 338 tests respectively.
