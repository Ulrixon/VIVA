# Submission Read API Contract: `GET /ClassSubmissions` and `GET /IndividualSubmission`

Status (verified in source 2026-11-09): both endpoints are implemented on main by Anil Kommineni, following Rahil Desai's task-11.1 proposal and the 2026-11-04 decisions below. The grading workspace's supplemental grader-only rubric/context read is documented in [SubmissionWorkspace](submission-workspace-contract.md); viewing links retain this contract. Source implementation does not establish current hosted schema, secrets or deployment state.

## Sources

- `docs/Roles and Permissions.pdf` (PR #7): §3 four-step check, §4.3 matrix (`GET /ClassSubmissions`: TA "Assigned exams", instructor "Own course"; `GET /IndividualSubmission`: student "Own", TA "Assigned", instructor "Own course"), §7 cases 10, 11 and 19.
- `database/viva_schema.sql`: `submissions`, `exam_assignments`, `exam_graders`, `submission_graders`, `enrollments.course_role`.
- `docs/api/upload-contract.md`: R2 presigning (V1). Viewing links are separate short-lived `GET` URLs.
- Design: `docs/superpowers/specs/2026-10-18-sprint2-api-contracts-design.md`.

## Conventions

- JSON is snake_case. BIGINT IDs are decimal strings, user IDs are UUID strings, timestamps are ISO 8601 UTC or `null`. These match the implemented exam-settings API and both mocks. The camelCase upload contract is aligned in the 9.x sub-project.
- Paths have no prefix or version. Parameters for GET go in the query string.
- Authorization follows Roles §3 and stops at the first failure: 401 when not logged in or the account is inactive, 403 for every permission failure (including records the caller may not see), and 404 only when the record does not exist. Identity comes only from the verified token, never from the body.
- Error bodies are FastAPI's `{"detail": "<message>"}`. They add a `code` where the client must branch on it. FastAPI's own schema validation 422 has a list in `detail` and no `code`.
- Responses that contain roster or submission data are sent with `Cache-Control: no-store`.

## `GET /ClassSubmissions?exam_id=`

```http
GET /ClassSubmissions?exam_id=9007199254740993&limit=100&cursor=<next_cursor from the previous page>
Authorization: Bearer <instructor or TA session token>
```

- `limit`: 1 to 100, default 100.
- `cursor`: omit for the first page; otherwise the `next_cursor` from the previous response, unchanged. It is opaque: do not build or parse it.

```json
{
  "exam_id": "9007199254740993",
  "counts": { "rostered": 3, "submitted": 2, "needs_attention": 1, "invited": 4 },
  "students": [
    {
      "student": { "student_id": "11111111-1111-4111-8111-111111111111", "email": "synthetic.a@vt.edu", "full_name": "Synthetic A" },
      "submission": {
        "submission_id": "21",
        "status": "error",
        "error_message": "Transcription failed",
        "uploaded_at": "2026-10-20T14:00:00Z",
        "duration_ms": null,
        "has_report": false
      }
    },
    {
      "student": { "student_id": "22222222-2222-4222-8222-222222222222", "email": "synthetic.b@vt.edu", "full_name": null },
      "submission": {
        "submission_id": "22",
        "status": "uploaded",
        "error_message": null,
        "uploaded_at": "2026-10-20T15:30:00Z",
        "duration_ms": null,
        "has_report": true
      }
    },
    {
      "student": { "student_id": "33333333-3333-4333-8333-333333333333", "email": "synthetic.c@vt.edu", "full_name": "Synthetic C" },
      "submission": null
    }
  ],
  "next_cursor": null
}
```

- One row per actively rostered student, with their active submission, or `null` when they have not submitted. Roster and submissions are read together, so they always agree. Students removed from the roster are not listed. Sorted by student email, then student ID. An exam with no roster returns `"students": []`.
- `counts` covers the whole exam, not the page, and is the same on every page of one read:
  - `rostered`: actively rostered students (all rows across all pages);
  - `submitted`: of those, students with an active submission;
  - `needs_attention`: of those submissions, ones with status `error`;
  - `invited`: pending invites. Invited people have no account yet, so they cannot have submitted. They are counted only, never listed, so graders never see the emails of people who have not signed up (decision 4).
- Pages hold at most `limit` rows. `next_cursor` is `null` on the last page; otherwise pass it as `cursor` to get the next page. Paging continues from the last row returned, so a student added while paging shows up at most once. If `counts` changes between pages, the roster changed while paging: read again from the first page.
- Never includes view links. Links are created only by `GET /IndividualSubmission`, when someone opens one submission.
- `has_report` says whether the submission has a report attached.
- The full roster with invite emails stays in `GET /StudentList` ([student-list-contract.md](student-list-contract.md)), which remains instructor-only.

## `GET /IndividualSubmission?submission_id=`

```http
GET /IndividualSubmission?submission_id=21
Authorization: Bearer <session token>
```

The response has the `ClassSubmissions` submission fields and `student`, plus `exam_id`, `is_active` and signed view links:

```json
{
  "submission_id": "21",
  "exam_id": "9007199254740993",
  "student": { "student_id": "11111111-1111-4111-8111-111111111111", "email": "synthetic.a@vt.edu", "full_name": "Synthetic A" },
  "status": "error",
  "error_message": "Transcription failed",
  "uploaded_at": "2026-10-20T14:00:00Z",
  "duration_ms": null,
  "has_report": false,
  "is_active": true,
  "video": { "url": "https://example.invalid/signed?synthetic", "expires_at": "2026-10-20T16:15:00Z" },
  "report": null
}
```

- `video` and `report` are short-lived signed `GET` links that last 15 minutes. They are created only when this endpoint is called, that is, when a grader opens this submission, never for a whole class. `report` is `null` when there is no report.
- Treat a link as a secret for its lifetime: do not log or store it. When it expires, call this endpoint again.
- Never includes scores, `final_comment` or object keys. Approved feedback is `GET /Feedback`.

## Who may call

**`GET /ClassSubmissions`:**
- the instructor of the exam's course; or
- a caller with course role `ta` in that course who is listed in `exam_graders` for the exam.

**`GET /IndividualSubmission`:**
- the instructor of the exam's course;
- a caller with course role `ta` in that course who is listed in `exam_graders` for the submission's exam (decision 1); or
- the owning student, with an active profile, course role `student` in the exam's course (Roles §3 step 3), and an `active` assignment for the exam. Students may open their earlier, inactive attempts.

Whoever asks, a submission is readable only while its student has an `active` assignment for the exam: work by a student removed from the roster returns 403 to staff and the student alike (decision 2).

Both endpoints check the course role on every call, so removing a TA's `ta` role or a student's roster entry takes effect at once, even if old `exam_graders` rows remain.

Anyone else gets 403 (Roles §7 case 11).

## Errors

| Status | `code` | When |
| --- | --- | --- |
| 401 | none | Not logged in, or account inactive |
| 403 | none | Not allowed to see this exam or submission |
| 404 | `exam_not_found` | `ClassSubmissions`: no exam with this `exam_id` |
| 404 | `submission_not_found` | `IndividualSubmission`: no submission with this `submission_id` |
| 422 | none | `ClassSubmissions`: `limit` outside 1 to 100 (FastAPI validation) |
| 422 | `invalid_cursor` | `ClassSubmissions`: `cursor` is malformed, or belongs to another exam |
| 503 | none | Database unavailable |
| 503 | `view_links_unavailable` | `IndividualSubmission`: access was allowed, but view links are not set up on the server (no R2 token) |

**403 vs. 404:**
- A caller who asks about an existing exam or submission they may not see gets 403. This includes another student's submission.
- An ID that does not exist gets 404, whoever asks.

## Negative authorization cases

| Endpoint | Caller | Expected |
| --- | --- | --- |
| Both | No token, expired token, inactive account | 401 |
| Both | Instructor of another course; admin not enrolled | 403 |
| `GET /ClassSubmissions` | Student; TA of the course not in `exam_graders`; TA in `exam_graders` whose course role was removed | 403 |
| `GET /IndividualSubmission` | Another student; removed student (owner); instructor or grader TA opening a removed student's work; owner whose course role is now `ta`; TA of the course not in `exam_graders` for the exam; TA in `exam_graders` whose course role was removed | 403 |

## Decisions (2026-11-04, Anil Kommineni)

1. **"Assigned" TA means `exam_graders`.** A TA listed for an exam may list its submissions and open any of them. Reason: nothing writes `submission_graders` yet, so requiring it would block every TA, and the list (`ClassSubmissions`) already uses `exam_graders`, so the list and the detail view agree. `submission_graders` stays reserved for grading actions (scores, approvals, feedback): those routes must check it when they are built.
2. **Work by a student removed from the roster is hidden from everyone:** the student, the instructor and TAs. It is left out of `ClassSubmissions`, and `IndividualSubmission` returns 403. Students may open their own earlier, inactive attempts while rostered. Reason: matches the schema's rule that removal ends access. The submission and its grades are kept (soft remove), so re-adding the student restores access.
3. **Limits: 100 rows per `ClassSubmissions` page, with a cursor for the next page.** View links are created only by `GET /IndividualSubmission`, when a grader opens a submission, and last 15 minutes (configurable). Reason: keeps each response small, and avoids creating video links for a whole class that nobody watches.
4. **`ClassSubmissions` lists rostered students, not submissions, and counts invites (2026-11-04).** Each actively rostered student is one row with their submission or `null`, read in one database statement, with whole-exam counts. Reason: the review page needs "who has and hasn't submitted", and only one read keeps the roster and submissions consistent; joining `GET /StudentList` with a submission list in the browser could mismatch, and the roster has no account IDs. Pending invites appear only in `counts.invited`, so grader TAs never see the emails of people who have not signed up. `GET /StudentList` stays instructor-only.

## Dependencies

- View links are presigned R2 `GET` URLs created by the backend (`backend/src/storage/view_links.py`), signed with a read-only R2 API token for the submission buckets. See the backend README for setup.
