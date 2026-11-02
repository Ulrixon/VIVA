# `POST /UploadAssignment` contract (create an exam)

Sprint 2 task 6.1 (owner: Anil Kommineni). Status (2026-10-19): **proposed, for team review; implemented in task 6.4** (`backend/src/*/exams.py`, schema section 14). Changes after review update both. Reviewers: Wei-Ju Li (Exam Builder forms, tasks 6.5 and 6.6) and Rahil Desai (backend).

`POST /UploadAssignment` creates one exam, with its questions and rubric, in a single request. The exam is saved as a draft: unpublished, with no due date and no graders. Those are set afterwards through the existing settings API.

## 1. Sources

| Source | What it says |
| --- | --- |
| `docs/Roles and Permissions.pdf`, section 4.2 | `POST /UploadAssignment`: "Create an exam with questions and rubric". Student: No. TA: No. Instructor: Own course. Admin: No. |
| `docs/Roles and Permissions.pdf`, section 3 | Identity and role come only from the verified token. Return 403 for permission failures and 404 only when a record doesn't exist. |
| `docs/VIVA_Design_doc.pdf`, sections 2.2, 2.3, 2.12 | The Exam Builder adds questions, rubric criteria, score levels and sample answers. The Assignment Service saves them in PostgreSQL. |
| `database/viva_schema.sql`, section 2 | Tables `exams`, `questions`, `rubric_criteria`, `rubric_levels`. A level's points must not exceed its criterion's `max_points`; the schema leaves that check to the API. |
| `docs/api/exam-settings-contract.md` | Due date, publication and graders are saved by `PUT /exams/{exam_id}/settings`, which needs the exam's current `updated_at`. |

Everything else in this document is a **proposed decision** (marked **D1** to **D8**) and is open to review.

## 2. What this endpoint does and doesn't do

Does:
- Creates the `exams` row and all its `questions`, `rubric_criteria` and `rubric_levels` rows in one database transaction. Either everything is saved or nothing is.
- Writes one `audit_logs` row (`exam.created`) in the same transaction.
- Returns the saved exam with every new ID.

Doesn't:
- **Due date, publication, graders (D1).** The new exam is always unpublished, with `due_at = null` and no `exam_graders`. The Builder sets these next with `PUT /exams/{exam_id}/settings`, the same call `ExamSettingsPanel` already uses. An unpublished exam is hidden from students, so a failed second call leaves nothing visible.
- **Documents and roster.** PDFs use `POST /exams/{exam_id}/documents` and students use `POST /UploadStudentList`. Both need the `exam_id` this endpoint returns.
- **Editing an exam.** There is no update endpoint yet (see section 9).

## 3. Request

```http
POST /UploadAssignment
Authorization: Bearer <Supabase access token>
Content-Type: application/json
```

```json
{
  "course_id": "12",
  "title": "Data Structures oral exam 1",
  "instructions": "Answer each question in your own words. Aim for 2 to 3 minutes each.",
  "allow_multiple_attempts": true,
  "questions": [
    {
      "question_number": 1,
      "prompt": "Explain the difference between a stack and a queue.",
      "sample_answer": "A stack is last-in, first-out; a queue is first-in, first-out."
    },
    {
      "question_number": 2,
      "prompt": "When would you choose a hash table over a balanced tree?",
      "sample_answer": null
    }
  ],
  "rubric": [
    {
      "position": 1,
      "name": "Conceptual accuracy",
      "description": "Definitions and trade-offs are correct.",
      "max_points": "10.00",
      "levels": [
        { "label": "Proficient", "points": "10.00", "description": "Correct and complete." },
        { "label": "Developing", "points": "5.00", "description": "Mostly correct, with gaps." },
        { "label": "Beginning", "points": "0.00", "description": null }
      ]
    },
    {
      "position": 2,
      "name": "Communication",
      "description": null,
      "max_points": "5.00",
      "levels": [
        { "label": "Clear", "points": "5.00", "description": null },
        { "label": "Unclear", "points": "2.00", "description": null }
      ]
    }
  ]
}
```

### Fields

All fields are required except `allow_multiple_attempts` (default `true`) and `rubric` (default `[]`). Fields that allow `null` must still be present. Unknown fields are rejected (D2), matching the settings API. No text field may contain a NUL character or an unpaired surrogate (such as `\ud800`): Postgres can't store them.

| Field | Type | Rules |
| --- | --- | --- |
| `course_id` | string | Positive BIGINT as a string, e.g. `"12"`. Matches `^[1-9][0-9]{0,18}$` and is at most 9223372036854775807. |
| `title` | string | 1 to 255 characters after trimming leading and trailing spaces. No control characters (tabs, newlines and other characters below U+0020 or from U+007F to U+009F). The student exam list page rejects the whole list if any title contains one. |
| `instructions` | string or null | At most 10,000 characters. An empty or all-space string is saved as `null`. |
| `allow_multiple_attempts` | boolean | Optional, default `true` (D10). `true` lets a student resubmit before the deadline; only the latest submission is active. |
| `questions` | array | 1 to 50 items. |
| `questions[].question_number` | integer | Must be exactly 1, 2, 3, ... in array order (D3). |
| `questions[].prompt` | string | 1 to 5,000 characters after trimming. |
| `questions[].sample_answer` | string or null | At most 10,000 characters. Sent to the AI grading assistant as a reference answer. |
| `rubric` | array | Optional, 0 to 20 criteria (D9). Omitted or `[]` creates the exam without a rubric. |
| `rubric[].position` | integer | Must be exactly 1, 2, 3, ... in array order (D3). |
| `rubric[].name` | string | 1 to 255 characters after trimming. No control characters, as for `title`. Unique within the exam, ignoring case (D4). |
| `rubric[].description` | string or null | At most 5,000 characters. Shown to graders at all times. |
| `rubric[].max_points` | decimal string | Greater than 0, at most `"999.99"`, at most 2 decimal places (D5). |
| `rubric[].levels` | array | 1 to 10 levels (D6). |
| `levels[].label` | string | 1 to 80 characters after trimming. No control characters, as for `title`. Unique within its criterion, ignoring case (D4). |
| `levels[].points` | decimal string | From 0 up to the criterion's `max_points`, at most 2 decimal places. |
| `levels[].description` | string or null | At most 2,000 characters. |

The request body may be at most 256 KiB.

## 4. Who may call it

The backend checks these in order and stops at the first failure. This is the four-step order in the Roles and Permissions document.

| Step | Check | Failure |
| --- | --- | --- |
| 1 | Valid, unexpired Supabase token (`current_user`) | `401` |
| 2 | Account role is `instructor` (`require_account_role("instructor")`). Admins, TAs and students are refused. | `403` |
| 3 | Request body is valid (section 3) | `422` |
| 4 | Caller's `public.users` row exists and is active | `401` |
| 5 | Course `course_id` exists | `404` |
| 6 | Caller has `course_role = 'instructor'` in that course's `enrollments` | `403` |

- The body is read only after steps 1 and 2, so a caller without a valid instructor token gets `401` or `403` even when the body is too large, not JSON, or invalid.
- Steps 4 to 6 run inside the database function (section 7), in the same transaction as the insert, so a deactivation or enrollment change can't slip in between the check and the write.
- The caller's ID comes only from the token. A `created_by` or user ID in the body is rejected as an unknown field.
- Step 5 follows the documented rule that 404 means "doesn't exist". Any active instructor can therefore tell whether a course ID exists. Course IDs aren't secret, so that's accepted.

## 5. Successful response

`201 Created`, with headers `Location: /exams/{exam_id}` and `Cache-Control: no-store`.

```json
{
  "exam_id": "42",
  "course_id": "12",
  "title": "Data Structures oral exam 1",
  "instructions": "Answer each question in your own words. Aim for 2 to 3 minutes each.",
  "allow_multiple_attempts": true,
  "is_published": false,
  "due_at": null,
  "total_points": "15.00",
  "created_at": "2026-10-20T14:03:11.482913Z",
  "updated_at": "2026-10-20T14:03:11.482913Z",
  "content_locked": false,
  "questions": [
    { "question_id": "101", "question_number": 1, "prompt": "Explain the difference between a stack and a queue.", "sample_answer": "A stack is last-in, first-out; a queue is first-in, first-out." },
    { "question_id": "102", "question_number": 2, "prompt": "When would you choose a hash table over a balanced tree?", "sample_answer": null }
  ],
  "rubric": [
    {
      "criterion_id": "7",
      "position": 1,
      "name": "Conceptual accuracy",
      "description": "Definitions and trade-offs are correct.",
      "max_points": "10.00",
      "levels": [
        { "level_id": "31", "label": "Proficient", "points": "10.00", "description": "Correct and complete." },
        { "level_id": "32", "label": "Developing", "points": "5.00", "description": "Mostly correct, with gaps." },
        { "level_id": "33", "label": "Beginning", "points": "0.00", "description": null }
      ]
    },
    {
      "criterion_id": "8",
      "position": 2,
      "name": "Communication",
      "description": null,
      "max_points": "5.00",
      "levels": [
        { "level_id": "34", "label": "Clear", "points": "5.00", "description": null },
        { "level_id": "35", "label": "Unclear", "points": "2.00", "description": null }
      ]
    }
  ]
}
```

- Text fields are returned as saved (trimmed; blank optional text as `null`).
- Questions are ordered by `question_number`, criteria by `position`, and levels by `points` from highest to lowest.
- `content_locked` is `true` once the exam has any submission; questions and rubric can then no longer change (section 10). Always `false` for a new exam.
- `total_points` is the sum of `max_points`: `"0.00"` for an exam without a rubric, at most `"19999.80"` (20 criteria at 999.99). `rubric` is `[]` when there are no criteria.
- All IDs are strings, and points are strings with exactly 2 decimal places.
- Timestamps are UTC with microseconds, the same format as `GET /exams/{exam_id}/settings`.
- **Next call:** the Builder passes `updated_at` as `expected_updated_at` in `PUT /exams/{exam_id}/settings` to set the due date, publication and graders.

## 6. Errors

Errors use FastAPI's standard body, `{"detail": ...}`, like the existing exam settings and document routes (D7). Messages never include database errors, SQL, tokens or the request body.

| Status | When | `detail` |
| --- | --- | --- |
| `401` | Missing, invalid or expired token; inactive or missing account. Sent with `WWW-Authenticate: Bearer`. | `"Invalid or missing token"` or `"Account is inactive or unavailable"` |
| `403` | Account role isn't `instructor`, or the caller isn't an instructor in this course | `"Insufficient role"` or `"Instructor access to this course is required"` |
| `404` | `course_id` doesn't exist | `"Course not found"` |
| `413` | Body larger than 256 KiB | `"Request body is too large"` |
| `415` | `Content-Type` isn't `application/json` | `"Use application/json"` |
| `422` | Body isn't valid JSON, or fails any rule in section 3 | `"Request body is not valid JSON"`; FastAPI's list of field errors for shape and type problems (each with `loc` and `msg`, without echoing the rejected value); or a single message for cross-field rules (numbering, duplicate names, points above `max_points`) |
| `503` | Database unavailable, misconfigured, or an unexpected reply | `"Exam service unavailable"` |

**Database 422s.** The database repeats some checks. When it refuses a request, `detail` is its own message when that is one of its fixed messages (for example `"An exam needs questions and a rubric array"`, which usually means the database has an older version of the schema), and `"Invalid question numbering or rubric"` otherwise. Database text is never echoed beyond those fixed messages.

**Unknown outcome.** After a network failure, a timeout or a `503`, the exam may or may not have been saved. The Builder must **not** retry automatically. It should reload the course's exams (`GET /exams?course_id=...`), check for the new title, and let the instructor decide (D8). The Builder should also disable the Save button while a request is in flight, so a double click can't create two exams.

## 7. How 6.4 implements it

These are implementation notes for 6.4, not part of the HTTP contract:

- **Layers**, following `backend/src`:
  - `controllers/exams.py`: route, 413/415 checks, `require_account_role("instructor")`
  - `schemas/exams.py`: Pydantic models with `extra="forbid"`, and the cross-field rules in section 3
  - `services/exams.py`: calls the database function and validates its reply
  - `repositories/exams.py`: database function call through PostgREST with `SUPABASE_SECRET_KEY`
- **One SQL function**, `viva_exam_create(p_actor_id uuid, p_exam jsonb)`, in section 14 of `database/viva_schema.sql`:
  - `SECURITY INVOKER`, `search_path = ''`, and `EXECUTE` granted only to `service_role`, like section 12
  - checks steps 4 to 6
  - repeats the points-not-above-`max_points` and numbering checks as a last line of defense
  - inserts the four tables and the audit row
  - returns the response body as JSON
  - error codes `PT401`, `PT403`, `PT404` and `PT422`, mapped by the repository the same way as the settings API
- **Audit row:**
  - `action = 'exam.created'`, `target_type = 'exam'`, `target_id = <exam_id>`, `actor_user_id = <caller>`
  - `new_value = {"course_id", "title", "question_count", "criterion_count", "total_points"}`
  - The full exam text isn't copied into the audit log.
- **Tests (6.8):**
  - pytest for every row in sections 4 and 6
  - PGlite database tests for the function: permission matrix, rollback when any insert fails, points above `max_points`, and inactive callers

## 8. Proposed decisions for review

| # | Decision | Reason |
| --- | --- | --- |
| D1 | Create saves content only. Due date, publication and graders go through the existing settings API. | Reuses the merged `ExamSettingsPanel` and its stale-save check. A new exam is unpublished until the settings call, so a failure in between leaves nothing visible to students. |
| D2 | Unknown fields are rejected. | Catches client typos and stops the client from sending fields like `created_by` or `is_published`. |
| D3 | `question_number` and `position` must be 1..n in array order. | The client controls the order, and the server never has to renumber or guess. |
| D4 | Criterion names and level labels are unique, ignoring case. | "Accuracy" and "accuracy" would confuse graders and AI suggestions. The schema only enforces exact-case uniqueness for labels. |
| D5 | Points are decimal strings such as `"7.50"`. | Matches `NUMERIC(5,2)` exactly with no floating-point rounding, like the BIGINT-as-string IDs. The server also accepts JSON numbers with at most 2 decimals. |
| D6 | Each criterion needs 1 to 10 levels. | The design doc's Builder always defines score levels. The schema itself allows zero. |
| D7 | Errors use FastAPI's `{"detail": ...}`. | Matches the merged settings and document routes the frontend already handles. The student upload contract proposes a different error envelope; the team should pick one for all new endpoints. |
| D8 | No idempotency key for now. | It would need a new column. The Builder's in-flight button lock and the reload-before-retry rule cover the MVP. |
| D9 | `rubric` is optional (decided 2026-10-21). | The task 6.5 Exam Builder has no rubric step; task 6.6 adds `rubric` to this same request. Until an edit endpoint exists (question 1), an exam created without a rubric keeps none (question 5). |
| D10 | `allow_multiple_attempts` is optional, default `true` (decided 2026-10-21). | Matches the schema default. The settings API has no field for it, so requiring it here only blocked the Builder. |

## 9. Open questions

1. **Editing.** Resolved on 2026-10-21: `PUT /UpdateAssignment` (section 10). Questions and rubric lock after the first submission.
2. **Reading a full exam.** Resolved on 2026-10-21: `GET /exams/{exam_id}/content` (section 11).
3. **Path style.** The PDFs name this `POST /UploadAssignment`, while the merged settings routes use lowercase REST paths (`/exams/...`). This contract keeps the documented name. Should new endpoints follow the PDFs or the REST style?
4. **Limits.** The limits in section 3 (50 questions, 20 criteria, 10 levels and the text lengths) are first guesses. The Builder currently allows fewer (20 questions, 5,000-character sample answers), which the API accepts. Keep both, or align them?
5. **Publishing without a rubric.** Decided on 2026-10-21: allowed. The settings save publishes an exam with no criteria; a rubric can be added first with `PUT /UpdateAssignment`.

## 10. `PUT /UpdateAssignment` (change a saved exam)

Implemented on 2026-10-21 (`backend/src/*/exams.py`, schema section 15). Changes the content of an exam created with `POST /UploadAssignment`: its title, instructions, attempts setting, questions or rubric. The Builder uses it to add a rubric to an exam created without one, or to correct questions. The Roles matrix (section 4.2) gets a matching row: Student No, TA No, Instructor Own course, Admin No (confirmed by Anil Kommineni on 2026-10-21).

```http
PUT /UpdateAssignment
Authorization: Bearer <instructor session token>
Content-Type: application/json
```

```json
{
  "exam_id": "42",
  "expected_updated_at": "2026-10-20T14:03:11.482913Z",
  "rubric": [
    {
      "position": 1, "name": "Conceptual accuracy", "description": null, "max_points": "10.00",
      "levels": [
        { "label": "Proficient", "points": "10.00", "description": null },
        { "label": "Developing", "points": "5.00", "description": null }
      ]
    }
  ]
}
```

**Fields:**
- `exam_id` and `expected_updated_at` are required. `expected_updated_at` is the `updated_at` from the last create, update or settings response, as an ISO 8601 timestamp with an offset.
- Then any of `title`, `instructions`, `allow_multiple_attempts`, `questions` and `rubric`, at least one, with the same rules as section 3.
- **A field left out is unchanged.** A field that is sent replaces the stored value: `questions` replaces all questions and `rubric` replaces the whole rubric (`[]` removes it). Replaced questions and criteria get new IDs.
- `instructions: null` clears the instructions. `null` for any other field is a `422`.
- `course_id`, `is_published`, `due_at` and graders can't be changed here; sending them is a `422` (unknown field). Publication, due date and graders use `PUT /exams/{exam_id}/settings`.

**Who may call:** as section 4. Account role `instructor` (`403` otherwise), an active account (`401`), an existing exam (`404`), and course role `instructor` in the exam's course (`403`).

**Locking (D11).** Once the exam has any submission, active or not, `questions` and `rubric` can't change: students recorded answers to those questions, and grades reference the criteria. `title`, `instructions` and `allow_multiple_attempts` stay editable.

**Response.** `200` with the whole exam in the section 5 format and `Cache-Control: no-store`. `updated_at` always moves forward; the next update or settings save needs the new value. Each update writes one `exam.updated` audit row listing the changed fields (`changed`), with the new question count, criterion count and total points, but not the text.

**Errors**, in addition to section 6:

| Status | `code` | When |
| --- | --- | --- |
| `404` | none | `"Exam not found"` |
| `409` | `exam_changed` | `expected_updated_at` is not the exam's current `updated_at`: someone saved in between. Reload, then apply the change again. |
| `409` | `content_locked` | `questions` or `rubric` sent for an exam that has a submission |
| `422` | none | No editable field sent (`"Change at least one of: ..."`), a field rule failed, or an unknown field |

A failed update changes nothing. As with create, a `503` means the outcome is unknown: reload the exam before trying again.

| # | Decision | Reason |
| --- | --- | --- |
| D11 | Questions and rubric lock after the first submission. | Answers and grades depend on them, and the schema blocks deleting criteria that have scores or AI suggestions. |
| D12 | Fields left out are unchanged; sent fields replace. | Lets the Builder's rubric step send only `rubric`, and never resets a field the client didn't load. |
| D13 | `exam_id` in the body, `PUT /UpdateAssignment`. | Matches the PDF naming and `PUT /UpdateStudentList`. |

## 11. `GET /exams/{exam_id}/content` (open an exam for editing)

Implemented on 2026-10-21 (`backend/src/*/exams.py`, schema section 16). Returns the whole saved exam so the Builder can open it for editing. To find the exam, the Builder lists the course's exams with `GET /exams?course_id=...`, which shows instructors every exam, drafts included.

```http
GET /exams/42/content
Authorization: Bearer <instructor session token>
```

- **Who may call:** as section 4: account role `instructor` (`403` otherwise), an active account (`401`), an existing exam (`404`), and course role `instructor` in the exam's course (`403`). TAs, students and admins get `403`: the content includes sample answers, which students must never see. Roles matrix row: Student No, TA No, Instructor Own course, Admin No.
- **Response:** `200` with the whole exam in the section 5 format and `Cache-Control: no-store`: the same JSON that create and update return, so reading an exam right after saving it gives back exactly the saved response.
- **Editing:** pass `updated_at` from this response as `expected_updated_at` to `PUT /UpdateAssignment` or the settings save. When `content_locked` is `true`, the Builder should show questions and rubric read-only; sending them anyway is `409 content_locked`.
- **Errors:** `401`, `403`, `404 "Exam not found"`, `422` for an exam ID that isn't a positive BIGINT, and `503` when the database is unavailable or replies unexpectedly.

