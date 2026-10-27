# Exam List API Contract: `GET /Exams`

Status (2026-10-18): proposed by Rahil Desai for task 8.1. Needs review from Anil Kommineni, who implements it in task 8.3, and Cheng-Shun Chuang (task 8.4 page). Not implemented.

## Sources

- `docs/Roles and Permissions.pdf` (PR #7): §3 four-step check, §4.2 `GET /Exams` ("Own: published and rostered"; TA, instructor and admin "No").
- `database/viva_schema.sql`: `exams.is_published`, `exams.due_at`, `exam_assignments.status`, `enrollments.course_role`, `users.is_active`, `submissions.is_active`, `submissions.status`.
- Design: `docs/superpowers/specs/2026-10-18-sprint2-api-contracts-design.md`.
- Consumer proposal: [student-exams.md](student-exams.md) (task 8.4, PR #23).

## Conventions

- JSON is snake_case. BIGINT IDs are decimal strings, user IDs are UUID strings, timestamps are ISO 8601 UTC or `null`. These match the implemented exam-settings API and both mocks. The camelCase upload contract is aligned in the 9.x sub-project.
- Paths have no prefix or version. Parameters for GET go in the query string.
- Authorization follows Roles §3 and stops at the first failure: 401 when not logged in or the account is inactive, 403 for every permission failure (including records the caller may not see), and 404 only when the record does not exist. Identity comes only from the verified token, never from the body.
- Error bodies are FastAPI's `{"detail": "<message>"}`. They add a `code` where the client must branch on it. FastAPI's own schema validation 422 has a list in `detail` and no `code`.
- Responses that contain roster or submission data are sent with `Cache-Control: no-store`.

## Request

The request has no body and no query parameters. The server takes the student's identity from the verified token.

```http
GET /Exams
Authorization: Bearer <student session token>
```

## `200` response

```json
{
  "student_id": "11111111-1111-4111-8111-111111111111",
  "exams": [
    {
      "exam_id": "9007199254740993",
      "course_id": "12",
      "title": "Synthetic oral exam 1",
      "due_at": "2026-11-01T20:00:00Z",
      "is_published": true,
      "submission": { "submission_id": "21", "status": "uploaded" }
    },
    {
      "exam_id": "9007199254740994",
      "course_id": "12",
      "title": "Synthetic oral exam 2",
      "due_at": "2026-11-15T20:00:00Z",
      "is_published": true,
      "submission": null
    },
    {
      "exam_id": "35",
      "course_id": "14",
      "title": "Synthetic practice exam",
      "due_at": null,
      "is_published": true,
      "submission": null
    }
  ]
}
```

A student with no exams gets `200`, not 403 or 404:

```json
{ "student_id": "11111111-1111-4111-8111-111111111111", "exams": [] }
```

- `student_id` is the caller's own user ID.
- `submission` is the caller's active submission for that exam (`submissions.is_active`), or `null` when there is none. It never includes another student's data or any object keys.
- `is_published` is always `true`. It is kept because the 8.4 page checks it.

## Who may call, and which rows

- **Caller:** account role `student` (an empty role counts as `student`). Instructor and admin accounts get 403, because the matrix says "No".
- **Rows:** an exam is listed when all of these are true:
  - the exam is published;
  - the caller's profile is active;
  - the caller has course role `student` in the exam's course;
  - the caller has an `active` assignment for the exam.
- **Effect of the course-role rule:** a TA in course X who is a student in course Y sees only Y's exams.
- **Past-due exams** are still listed. Deadlines are enforced by the upload endpoints, not by this list.

## Sort order

`due_at` ascending with `null` last. Exams with the same `due_at` (or both `null`) are ordered by creation time, oldest first, then by `exam_id` ascending (numeric) for exams created in the same transaction. No pagination.

Tie-break by creation time decided by Anil Kommineni on 2026-10-19; previously "then `exam_id` ascending".

## Errors

| Status | When |
| --- | --- |
| 401 | Not logged in, or account inactive |
| 403 | Not a student account |
| 503 | Database unavailable |

## Submission status values

These are the `submissions.status` values from the schema. How the page shows them is up to task 8.4.

| `status` | Schema meaning |
| --- | --- |
| `uploaded` | File stored, waiting for transcription |
| `transcribing` | Transcription job in progress |
| `ready_for_grading` | Transcript saved |
| `error` | Transcription failed after all retries |
| `graded` | All criteria scored |
| `approved` | Final grades approved by the instructor |

## Matches the 8.4 proposal

This contract accepts the response shape proposed in [student-exams.md](student-exams.md) without changing any field. The 8.4 page needs no changes.

## Negative authorization cases

| Caller | Expected |
| --- | --- |
| No token, expired token, inactive account | 401 |
| Instructor or admin account | 403 |
| Student | Excludes unpublished exams, removed assignments, other courses, and courses where the caller is a TA |
