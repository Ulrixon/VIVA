# `POST /UploadAssignment` contract (create an exam)

Sprint 2 task 6.1 (owner: Anil Kommineni). Status (2026-10-18): **proposed, for team review.** Not implemented yet; the implementation is task 6.4. Reviewers: Wei-Ju Li (Exam Builder forms, tasks 6.5 and 6.6) and Rahil Desai (backend).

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

All fields are required. Fields that allow `null` must still be present. Unknown fields are rejected (D2), matching the settings API.

| Field | Type | Rules |
| --- | --- | --- |
| `course_id` | string | Positive BIGINT as a string, e.g. `"12"`. Matches `^[1-9][0-9]{0,18}$` and is at most 9223372036854775807. |
| `title` | string | 1 to 255 characters after trimming leading and trailing spaces. No control characters (tabs, newlines and other characters below U+0020 or from U+007F to U+009F). The student exam list page rejects the whole list if any title contains one. |
| `instructions` | string or null | At most 10,000 characters. An empty or all-space string is saved as `null`. |
| `allow_multiple_attempts` | boolean | `true` lets a student resubmit before the deadline; only the latest submission is active. |
| `questions` | array | 1 to 50 items. |
| `questions[].question_number` | integer | Must be exactly 1, 2, 3, ... in array order (D3). |
| `questions[].prompt` | string | 1 to 5,000 characters after trimming. |
| `questions[].sample_answer` | string or null | At most 10,000 characters. Sent to the AI grading assistant as a reference answer. |
| `rubric` | array | 1 to 20 criteria. |
| `rubric[].position` | integer | Must be exactly 1, 2, 3, ... in array order (D3). |
| `rubric[].name` | string | 1 to 255 characters after trimming. Unique within the exam, ignoring case (D4). |
| `rubric[].description` | string or null | At most 5,000 characters. Shown to graders at all times. |
| `rubric[].max_points` | decimal string | Greater than 0, at most `"999.99"`, at most 2 decimal places (D5). |
| `rubric[].levels` | array | 1 to 10 levels (D6). |
| `levels[].label` | string | 1 to 80 characters after trimming. Unique within its criterion, ignoring case (D4). |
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

- One exception to this order: a body that isn't valid JSON gets `422` before the token is checked, because FastAPI decodes JSON before it runs dependencies. That `422` reveals nothing about the caller or the course. A body that is valid JSON but breaks the rules gets `401` or `403` first.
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
- `total_points` is the sum of `max_points`.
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
| `422` | Body fails any rule in section 3 | FastAPI's list of field errors for shape and type problems; a single message for cross-field rules (numbering, duplicate names, points above `max_points`) |
| `503` | Database unavailable, misconfigured, or an unexpected reply | `"Exam service unavailable"` |

**Unknown outcome.** After a network failure, a timeout or a `503`, the exam may or may not have been saved. The Builder must **not** retry automatically. It should reload the course's exams (`GET /exams?course_id=...`), check for the new title, and let the instructor decide (D8). The Builder should also disable the Save button while a request is in flight, so a double click can't create two exams.

## 7. How 6.4 implements it

These are implementation notes for 6.4, not part of the HTTP contract:

- **Layers**, following `backend/src`:
  - `controllers/exams.py`: route, 413/415 checks, `require_account_role("instructor")`
  - `schemas/exams.py`: Pydantic models with `extra="forbid"`, and the cross-field rules in section 3
  - `services/exams.py`: calls the database function and validates its reply
  - `repositories/exams.py`: database function call through PostgREST with `SUPABASE_SECRET_KEY`
- **One SQL function**, `viva_exam_create(p_actor_id uuid, p_exam jsonb)`, in a new section 13 of `database/viva_schema.sql`:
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
| D1 | Create saves content only. Due date, publication and graders go through the existing settings API. | Reuses the merged `ExamSettingsPanel` and its stale-save check. A new exam can't be published before it has questions and a rubric. |
| D2 | Unknown fields are rejected. | Catches client typos and stops the client from sending fields like `created_by` or `is_published`. |
| D3 | `question_number` and `position` must be 1..n in array order. | The client controls the order, and the server never has to renumber or guess. |
| D4 | Criterion names and level labels are unique, ignoring case. | "Accuracy" and "accuracy" would confuse graders and AI suggestions. The schema only enforces exact-case uniqueness for labels. |
| D5 | Points are decimal strings such as `"7.50"`. | Matches `NUMERIC(5,2)` exactly with no floating-point rounding, like the BIGINT-as-string IDs. The server also accepts JSON numbers with at most 2 decimals. |
| D6 | Each criterion needs 1 to 10 levels. | The design doc's Builder always defines score levels. The schema itself allows zero. |
| D7 | Errors use FastAPI's `{"detail": ...}`. | Matches the merged settings and document routes the frontend already handles. The student upload contract proposes a different error envelope; the team should pick one for all new endpoints. |
| D8 | No idempotency key for now. | It would need a new column. The Builder's in-flight button lock and the reload-before-retry rule cover the MVP. |

## 9. Open questions

1. **Editing.** The matrix has no update endpoint. Should the Builder edit a saved exam (for example `PUT /UpdateAssignment`)? Editing a rubric after grading has started is unsafe, because `criterion_scores` references criteria that can't be deleted. A likely rule: edits allowed only while the exam has no submissions.
2. **Reading a full exam.** `GET /exams/{exam_id}` returns metadata only. The Builder needs questions and the rubric to reload a saved exam, and so do 6.8's read tests. Proposal: `GET /exams/{exam_id}/content`, same permissions as the settings read, returning the section 5 body.
3. **Path style.** The PDFs name this `POST /UploadAssignment`, while the merged settings routes use lowercase REST paths (`/exams/...`). This contract keeps the documented name. Should new endpoints follow the PDFs or the REST style?
4. **Limits.** The limits in section 3 (50 questions, 20 criteria, 10 levels and the text lengths) are first guesses. Wei-Ju, do they fit the Builder design?
