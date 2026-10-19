# Sprint 2 API contracts: roster, exam list, submissions (design)

Date: 2026-10-18. Sprint 2 tasks 7.1 (`POST /UploadStudentList`, `PUT /UpdateStudentList`), 8.1 (`GET /Exams`) and 11.1 (`GET /ClassSubmissions`, `GET /IndividualSubmission`), owned by Rahil Desai. The output is three contract documents. No code.

Contract choices below were made by Rahil Desai on 2026-10-18. They still need review from Anil Kommineni (schema, Roles document, 8.3) and Cheng-Shun Chuang (7.5, 8.4 UIs).

## Sources

- `docs/Roles and Permissions.pdf` (PR #7): §3 four-step check, §4.2–4.3 matrix, §5 and §6.5 roster process, §7 cases 9, 11, 15–18.
- `database/viva_schema.sql` on `main`: `exam_assignments` (`active`/`removed`), `roster_invites` (`pending`/`claimed`/`cancelled`), `trg_enroll_rostered_student`, `claim_roster_invites`, `submissions` (`is_active`, six statuses), `exam_graders`, `submission_graders`, `enrollments.course_role`.
- Server-only SQL function pattern: `viva_exam_settings_*` (task 6.7), moved into `viva_schema.sql` §12 by Anil's open PR #24. PR #24 also moves the backend into `controllers/services/repositories/schemas`.
- Consumer mocks: `docs/api/student-list-upload.md` (7.5, PR #22) and `docs/api/student-exams.md` (8.4, PR #23).
- `docs/api/upload-contract.md` (9.2, PR #10): signed-URL and R2 assumptions (V1).

## Scope

In scope: request and response shapes, who may call each endpoint, error codes, and negative authorization cases for the five endpoints above. The spec also covers one proposed roster read, `GET /StudentList`.

Out of scope: implementation (7.3, 7.4 are a later sub-project; 8.3 is Anil's), upload endpoints (9.x sub-project), grading and feedback endpoints.

## Deliverables

| File | Task | Consumers |
| --- | --- | --- |
| `docs/api/student-list-contract.md` | 7.1 | Cheng-Shun (7.5), Wei-Ju (7.6), Rahil (7.3, 7.4) |
| `docs/api/exams-contract.md` | 8.1 | Anil (8.3), Cheng-Shun (8.4), Wei-Ju (8.5) |
| `docs/api/submissions-contract.md` | 11.1 | Implementer not yet assigned |

Teammates' handoff docs are not edited. Each contract lists where it differs from the matching mock.

## Conventions (all three documents)

- JSON is snake_case. BIGINT IDs are decimal strings, user IDs are UUID strings, timestamps are ISO 8601 UTC or `null`. These match the implemented exam-settings API and both mocks. The camelCase upload contract is aligned in the 9.x sub-project.
- Paths have no prefix or version. Parameters for GET go in the query string.
- Authorization follows Roles §3 and stops at the first failure: 401 when not logged in or the account is inactive, 403 for every permission failure (including records the caller may not see), and 404 only when the record does not exist. Identity comes only from the verified token, never from the body.
- Error bodies are FastAPI's `{"detail": "<message>"}`. They add a `code` where the client must branch on it. FastAPI's own schema validation 422 has a list in `detail` and no `code`.
- Responses that contain roster or submission data are sent with `Cache-Control: no-store`.

## 7.1 Roster

All three endpoints return the **roster object**:

```json
{
  "exam_id": "42",
  "revision": "<opaque string>",
  "roster": [
    { "email": "a@vt.edu", "full_name": "A B", "status": "active" },
    { "email": "b@vt.edu", "full_name": null, "status": "invited" }
  ]
}
```

- `roster` lists current entries only: active `exam_assignments` (`active`) and pending `roster_invites` (`invited`), sorted by email. Removed assignments, cancelled invites and claimed invites stay in the database. A claimed invite already shows up as its assignment.
- `full_name` comes from the student's profile (`users.full_name`). It is always `null` for an invite.
- `revision` changes whenever the roster's entries or statuses change. Clients compare it for equality only.

**Who may call (all three):** a caller with course role `instructor` in the exam's course. Anyone else gets 403, including that course's TA, students, admins without that enrollment, and instructors of other courses.

### `GET /StudentList?exam_id=` (proposed)

Not in the Roles matrix. Marked proposed (`*`) until Anil approves it. Returns the roster object. The 7.5 form uses it for its first load and to reload after an uncertain outcome.

### `POST /UploadStudentList`

```json
{ "exam_id": "42", "students": [ { "email": "a@vt.edu" } ] }
```

- `students` holds 1 to 1000 entries. Emails are trimmed and lowercased before checking.
- **All-or-nothing.** If any entry is invalid, nothing is saved and the response is `422 invalid_rows` listing every invalid entry.
- Accounts are matched on `lower(users.email)`. An email only counts as an account once that account has verified its email (`auth.users.email_confirmed_at` is set). The `users` row is created at signup, before verification (`handle_new_user`), so an unverified account is treated as having no account. This keeps Roles §6.5 step 4 and §7 case 16 in place. A deactivated, verified account is treated like any other account: it is added, but its requests still get 401.
- For each valid email:
  - A verified account with no assignment gets a new `active` assignment (`added`). The schema trigger enrolls them in the course.
  - A verified account with a `removed` assignment is set back to `active` (`added`). This is interim (see open decisions).
  - A verified account that is already active is left as is (`skipped`).
  - An email with no verified account gets a pending invite, or keeps its existing one (`invited` if new, `skipped` if it already existed). A cancelled invite is followed by a new pending one (interim, see open decisions). The email is never rejected because the student has not signed up or verified (Roles §6.5, §7 case 15).
  - If a verified account still has a pending invite for this exam, that invite is claimed in the same write. This repairs an invite that was missed when an upload and the student's verification happened at the same moment. To trigger the repair, upload that email again; repeating an upload is safe. `GET /StudentList` only reads and repairs nothing.
- `200` returns the roster object plus `{ "added": n, "invited": n, "skipped": n }`.
- Retrying is safe: a repeated upload skips every entry and changes nothing.

### `PUT /UpdateStudentList`

```json
{
  "exam_id": "42",
  "expected_revision": "<from the last roster object>",
  "add": [ { "email": "c@vt.edu" } ],
  "remove": [ "a@vt.edu" ]
}
```

- `add` and `remove` together hold 1 to 1000 entries. `add` follows the POST rules.
- `remove`: an active assignment becomes `removed`, and a pending invite becomes `cancelled`. An email that is not on the roster is `skipped`. Submissions and grades are never touched (schema `exam_assignments` comment).
- If `expected_revision` does not match the current roster, the response is `409 roster_changed` and nothing changes. The client reloads with `GET /StudentList`.
- `200` returns the roster object plus `{ "added": n, "invited": n, "removed": n, "skipped": n }`.

### Roster errors

| Status | `code` | When |
| --- | --- | --- |
| 401 | none | Not logged in, or account inactive |
| 403 | none | Not the instructor of the exam's course |
| 404 | `exam_not_found` | No exam with this `exam_id` |
| 409 | `roster_changed` | PUT only: stale `expected_revision` |
| 422 | `invalid_rows` | Body includes `errors: [{ "index": 0, "code": "invalid_email" }]` |
| 503 | none | Database unavailable. The outcome may be unknown, so the client reloads before retrying |

Row codes:
- `invalid_email`: not a valid `vt.edu` address, or longer than 255 characters.
- `duplicate_email`: the same email appears twice in the request.
- `ineligible_student`: the account holds course role `ta` or `instructor` in this course.
- `conflicting_entry`: PUT only. The same email appears in both `add` and `remove`.

`index` is the zero-based position in `students`. For PUT, `add` entries come first, then `remove` entries.

### Differences from the 7.5 mock

- `row_number` becomes `index`.
- `full_name` and `sis_user_id` are accepted but ignored (see open decisions).
- `revision` and `GET /StudentList` are new.
- `200` only, never `201`.

## 8.1 `GET /Exams`

Same shape as the 8.4 proposal, so 8.4 needs no changes:

```json
{
  "student_id": "<uuid>",
  "exams": [
    {
      "exam_id": "42",
      "course_id": "7",
      "title": "Oral exam 1",
      "due_at": "2026-11-01T20:00:00Z",
      "is_published": true,
      "submission": { "submission_id": "21", "status": "uploaded" }
    }
  ]
}
```

- **Who may call:** account role `student` (an empty role counts as `student`). Instructor and admin accounts get 403, because the matrix says "No".
- **Rows:** exams that are published, where the caller has an active profile, course role `student` in the exam's course, and an `active` assignment. A TA in course X who is a student in course Y sees only Y's exams.
- `submission` is the caller's active submission, or `null`. It never includes another student's data or object keys.
- Past-due exams are still listed, because deadlines are enforced by the upload endpoints. Sort order is `due_at` ascending with nulls last, then `exam_id`. No pagination.
- A student with no exams gets `200` with `exams: []`.
- Errors: 401, 403, 503.

## 11.1 Submissions

### `GET /ClassSubmissions?exam_id=`

```json
{
  "exam_id": "42",
  "submissions": [
    {
      "submission_id": "21",
      "student": { "student_id": "<uuid>", "email": "a@vt.edu", "full_name": "A B" },
      "status": "error",
      "error_message": "Transcription failed",
      "uploaded_at": "2026-10-20T14:00:00Z",
      "duration_ms": null,
      "has_report": false
    }
  ]
}
```

- Lists active submissions only, sorted by email. Students who have not submitted come from `GET /StudentList`.
- **Who may call:** the instructor of the exam's course, or a caller with course role `ta` in that course who is listed in `exam_graders` for the exam. Anyone else gets 403.
- Errors: 401, 403, `404 exam_not_found`, 503.

### `GET /IndividualSubmission?submission_id=`

- Returns the `ClassSubmissions` row fields plus `exam_id` and `is_active`, and signed view links: `"video": { "url": "...", "expires_at": "..." }` and `"report"`, which is the same shape or `null`.
- Never includes scores, `final_comment` or object keys. Approved feedback is `GET /Feedback`.
- **Who may call:**
  - the instructor of the exam's course;
  - a caller with course role `ta` in that course and a `submission_graders` row for the submission (interim, see open decisions);
  - the owning student, with an active profile, course role `student` in the exam's course (Roles §3 step 3), and an `active` assignment for the exam.
  
  Anyone else gets 403 (Roles §7 case 11).
- Errors: 401, 403, `404 submission_not_found`, 503 (also returned when the links cannot be signed).

## Negative authorization cases (for Wei-Ju's 7.6 and 8.5, and for the implementers)

Each case expects the stated status and, for writes, no change. Run each write case on both the first request and a replayed one, so a request that only skips entries cannot bypass the check.

| Endpoint | Caller | Expected |
| --- | --- | --- |
| All | No token, expired token, inactive account | 401 |
| Roster (all three) | Student; TA of the course; instructor of another course; admin not enrolled | 403 |
| Roster (all three) | Instructor, unknown `exam_id` | 404 |
| `POST /UploadStudentList` | Instructor uploads the email of an account that signed up but has not verified | `200`; the email is `invited`, not `active` |
| `GET /Exams` | Instructor or admin account | 403 |
| `GET /Exams` | Student | Excludes unpublished exams, removed assignments, other courses, and courses where the caller is a TA |
| `GET /ClassSubmissions`, `GET /IndividualSubmission` | Instructor of another course; admin not enrolled | 403 |
| `GET /ClassSubmissions` | Student; TA of the course not in `exam_graders`; TA in `exam_graders` whose course role was removed | 403 |
| `GET /IndividualSubmission` | Another student; removed student (owner); owner whose course role is now `ta`; TA without `submission_graders`; TA with a `submission_graders` row whose course role was removed | 403 |

## Open decisions

- Open decision: is a roster upload with invalid rows all-or-nothing, or partial? Options: all-or-nothing `422` (matches the 7.5 UI), or save the valid rows and list the rejected ones (literal reading of Roles §6.5). Interim: all-or-nothing. Confirm with Anil, the Roles author.
- Open decision: does an upload (or `PUT add`) re-add students the instructor removed, and re-invite emails whose invites were cancelled? Options: re-add, or skip them and require a separate explicit restore. Interim: re-add, counted in `added` or `invited`.
- Open decision: should `full_name` and `sis_user_id` from an uploaded roster be stored? Options: ignore them, or have Anil add invite or profile columns. Interim: accepted and ignored; student profiles are never changed by a roster upload.
- Open decision: what does "Assigned" mean for a TA on `GET /IndividualSubmission`? Options: `submission_graders` only, or any exam they grade (`exam_graders`); Roles defines "Assigned" as either. Interim: `submission_graders` only (narrowest).
- Open decision: may a student removed from a roster open their own past submission? Options: yes, or no (the schema says removal ends access). Interim: no.
- Open decision: limits. Options: keep or change the defaults. Interim: at most 1000 roster entries per request (matches 7.5) and 15-minute view links, both configurable.

## Rulings

- `revision` is computed from the current roster. No new column.
- Roster writes run in one transaction per request and lock the exam row, so concurrent writes to one exam run one after another (7.3/7.4 detail, following `viva_exam_settings_save`).
- Row errors use the array index because JSON has no CSV line numbers.
- Sort orders and the lack of pagination follow the expected sizes: the seed has 60 students per class, and a student has a few exams.

## Dependencies

- Dependency: approval of `GET /StudentList` and the all-or-nothing interpretation. Anil Kommineni must provide it.
- Dependency: an implementer for `GET /ClassSubmissions` and `GET /IndividualSubmission`. Not assigned; the team must provide one.
- Dependency: R2 presigning in the Worker (V1, upload contract) for view links. Comes from the 9.x sub-project.
- Dependency: the roster functions need a `SECURITY DEFINER` helper to read `auth.users.email_confirmed_at`. It goes in Anil's schema file, so he must approve it. Checked on 2026-10-18 in a local `supabase/postgres:17.11.0.004` container:
  - Supabase's own init scripts give `service_role` only `USAGE` on schema `auth`.
  - A `SECURITY INVOKER` function called as `service_role` failed with `permission denied for table users`.
  - A `SECURITY DEFINER` function owned by `postgres` succeeded.
  - Supabase's default privileges also let `authenticated` execute a new public function. The helper must therefore `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` and grant execute to `service_role` only, as `claim_roster_invites` does. Otherwise any logged-in user could test whether an email is verified.
  - The hosted project's grants were not read (no Management API token on this machine). The roster functions' 7.3 tests must exercise the helper against hosted dev before release.
- Dependency: the final backend layout. Implementation follows PR #24 once it merges. The contracts do not depend on it.

## Verification

These are documentation deliverables, so they get a factual and consistency check against the sources above: field names, statuses, and access rules checked against the schema and the Roles matrix, plus a cross-check against both mocks. There is no TDD cycle for docs. Tests come with 7.3, 7.4 and the other implementations.
