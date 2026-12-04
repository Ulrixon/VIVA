# GET /Feedback contract (task 16.1)

A student's own approved scores and comments for one submission, with a
short-lived link to their video. Implemented by `backend/src/controllers/feedback.py`
and schema section 36 (`viva_student_feedback`).

## Request

`GET /Feedback?submission_id=<id>` with `Authorization: Bearer <session token>`.
`submission_id` is a positive BIGINT. Identity comes only from the token.

## Who may call

Only the submission's own student (`docs/Roles and Permissions.pdf` §4.4,
"Own, after approval"): an active account, course role `student` in the
exam's course and an `active` roster entry for the exam. TAs, instructors
and admins get 403, as does any other student. A student removed from the
roster gets 403.

## Replies

Every reply has `Cache-Control: no-store`.

**Not approved yet** (the exam has no grade approval, or this attempt is not
active and approved, e.g. an earlier or replaced attempt): `200`

```json
{"student_id": "uuid", "exam_id": "501", "submission_id": "21", "approved": false}
```

No scores, comments or video are sent.

**Approved:** `200`

```json
{
  "student_id": "uuid", "exam_id": "501", "submission_id": "21",
  "approved": true,
  "final_comment": null,
  "criteria": [
    {"criterion_id": "11", "name": "Reasoning", "score": "3.5", "max_points": "4",
     "comment": "Explain the mechanism.", "evidence_start_ms": 5000}
  ],
  "video": {"url": "https://...", "expires_at": "2026-12-01T12:15:00Z", "mime_type": "video/webm"}
}
```

- `criteria`: every rubric criterion, in rubric order. `score` and `comment`
  are the main grader's (the same scores the Canvas export totals). Scores
  are decimal text with no trailing zeros.
- `evidence_start_ms`: milliseconds from the start of the video to the
  earliest interval the main grader marked for that criterion; `null` when
  none was marked.
- `final_comment`: the submission's overall comment, the one exported to
  Canvas. It is the draft summary an instructor or the main grader accepted,
  possibly edited, through `POST /SummaryReview` (task 19.3) before approval;
  `null` when none was accepted.
- `video`: a signed `GET` link, 15 minutes by default (`VIEW_LINK_SECONDS`).
  Treat it as a secret; call this endpoint again for a fresh one.
  `mime_type` is `video/webm` or `video/mp4`.

## Errors

| Status | `code` | When |
| --- | --- | --- |
| 401 | — | No, expired or invalid token; inactive account |
| 403 | — | Not the owning student (see above) |
| 404 | `submission_not_found` | No such submission |
| 409 | `grades_incomplete` | Approved, but the main grader's scores are incomplete |
| 422 | — | `submission_id` missing or not a positive BIGINT |
| 503 | `view_links_unavailable` | Approved, but video links are not configured |
| 503 | — | Database unavailable or an unexpected reply |

## Open items

- Open decision: may an admin read feedback? The permission matrix says No;
  the API refuses (403) until that changes.
- Dependency: apply
  [the student-feedback migration](../../database/migrations/2026-12-03-student-feedback.sql)
  (section 36) to each hosted database through an authorized SQL editor
  (`database/README.md`). Until then the live endpoint returns 503. It was
  applied to the dev project by hand on 2026-12-03.
