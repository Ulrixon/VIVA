# Submission Read API Contract: `GET /ClassSubmissions` and `GET /IndividualSubmission`

Status (2026-10-18): proposed by Rahil Desai for task 11.1. Needs review from Anil Kommineni (Roles document, schema). No implementer is assigned yet (see dependencies). Not implemented.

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
GET /ClassSubmissions?exam_id=9007199254740993
Authorization: Bearer <instructor or TA session token>
```

```json
{
  "exam_id": "9007199254740993",
  "submissions": [
    {
      "submission_id": "21",
      "student": { "student_id": "11111111-1111-4111-8111-111111111111", "email": "synthetic.a@vt.edu", "full_name": "Synthetic A" },
      "status": "error",
      "error_message": "Transcription failed",
      "uploaded_at": "2026-10-20T14:00:00Z",
      "duration_ms": null,
      "has_report": false
    },
    {
      "submission_id": "22",
      "student": { "student_id": "22222222-2222-4222-8222-222222222222", "email": "synthetic.b@vt.edu", "full_name": null },
      "status": "uploaded",
      "error_message": null,
      "uploaded_at": "2026-10-20T15:30:00Z",
      "duration_ms": null,
      "has_report": true
    }
  ]
}
```

- Lists active submissions only, sorted by student email. An exam with no submissions returns `"submissions": []`.
- Rostered students who have not submitted come from `GET /StudentList` ([student-list-contract.md](student-list-contract.md)).
- `has_report` says whether the submission has a report attached.

## `GET /IndividualSubmission?submission_id=`

```http
GET /IndividualSubmission?submission_id=21
Authorization: Bearer <session token>
```

The response has the `ClassSubmissions` row fields, plus `exam_id`, `is_active` and signed view links:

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

- `video` and `report` are short-lived signed `GET` links that last 15 minutes. `report` is `null` when there is no report.
- Treat a link as a secret for its lifetime: do not log or store it. When it expires, call this endpoint again.
- Never includes scores, `final_comment` or object keys. Approved feedback is `GET /Feedback`.

## Who may call

**`GET /ClassSubmissions`:**
- the instructor of the exam's course; or
- a caller with course role `ta` in that course who is listed in `exam_graders` for the exam.

**`GET /IndividualSubmission`:**
- the instructor of the exam's course;
- a caller with course role `ta` in that course and a `submission_graders` row for the submission (interim, see open decisions); or
- the owning student, with an active profile, course role `student` in the exam's course (Roles §3 step 3), and an `active` assignment for the exam.

Anyone else gets 403 (Roles §7 case 11).

## Errors

| Status | `code` | When |
| --- | --- | --- |
| 401 | none | Not logged in, or account inactive |
| 403 | none | Not allowed to see this exam or submission |
| 404 | `exam_not_found` | `ClassSubmissions`: no exam with this `exam_id` |
| 404 | `submission_not_found` | `IndividualSubmission`: no submission with this `submission_id` |
| 503 | none | Database unavailable, or the view links cannot be signed |

**403 vs. 404:**
- A caller who asks about an existing exam or submission they may not see gets 403. This includes another student's submission.
- An ID that does not exist gets 404, whoever asks.

## Negative authorization cases

| Endpoint | Caller | Expected |
| --- | --- | --- |
| Both | No token, expired token, inactive account | 401 |
| Both | Instructor of another course; admin not enrolled | 403 |
| `GET /ClassSubmissions` | Student; TA of the course not in `exam_graders`; TA in `exam_graders` whose course role was removed | 403 |
| `GET /IndividualSubmission` | Another student; removed student (owner); owner whose course role is now `ta`; TA without `submission_graders`; TA with a `submission_graders` row whose course role was removed | 403 |

## Open decisions

- Open decision: what does "Assigned" mean for a TA on `GET /IndividualSubmission`? Options: `submission_graders` only, or any exam they grade (`exam_graders`); Roles defines "Assigned" as either. Interim: `submission_graders` only (narrowest).
- Open decision: may a student removed from a roster open their own past submission? Options: yes, or no (the schema says removal ends access). Interim: no.
- Open decision: limits. Options: keep or change the defaults. Interim: at most 1000 roster entries per request (matches 7.5) and 15-minute view links, both configurable.

## Dependencies

- Dependency: an implementer for `GET /ClassSubmissions` and `GET /IndividualSubmission`. Not assigned; the team must provide one.
- Dependency: R2 presigning in the Worker (V1, upload contract) for view links. Comes from the 9.x sub-project.
