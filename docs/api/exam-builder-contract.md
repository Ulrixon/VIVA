# Exam Builder API Contract: `POST /UploadAssignment`

Status (2026-10-19): proposed by Wei-Ju Li as the consumer contract for task 6.5 (Exam Builder form). Needs review from Anil Kommineni, who implements the endpoint in task 6.4 and its tests in task 6.8. Not implemented on the backend. The form, adapter and a mock preview are on branch `feat/exam-builder-form`.

## Sources

- `docs/Roles and Permissions.pdf` (PR #7): §3 four-step check, §4.2 `POST /UploadAssignment` ("Create an exam with questions and rubric"; Instructor "Own course", Student/TA/Admin "No").
- `database/viva_schema.sql`: `exams` (`course_id`, `title VARCHAR(255)`, `instructions`, `is_published DEFAULT FALSE`, `created_by`), `questions` (`question_number >= 1`, unique per exam, `prompt`, `sample_answer`), `enrollments.course_role`.
- Conventions: [exams-contract.md](exams-contract.md) (task 8.1).
- Design: "01 Exam Builder" (Basic Information, Questions, Rubrics, Sample Answer, Exam Settings & Publish).

## Conventions

Same as the Sprint 2 contracts: snake_case JSON, BIGINT IDs as decimal strings, no path prefix, 401 → 404 → 403 order, FastAPI `{"detail": ...}` errors, identity only from the verified token.

## Request

```http
POST /UploadAssignment
Authorization: Bearer <instructor session token>
Content-Type: application/json
```

```json
{
  "course_id": "2",
  "title": "Binary Search Trees – Oral Exam 1",
  "instructions": "Answer each question clearly. You have 2 minutes per question.",
  "questions": [
    { "question_number": 1, "prompt": "Explain how insertion works in a binary search tree.", "sample_answer": null },
    { "question_number": 2, "prompt": "When does a BST degrade to O(n) search, and how can you prevent it?", "sample_answer": null }
  ]
}
```

| Field | Rule |
| --- | --- |
| `course_id` | Required BIGINT string. The caller must have course role `instructor` in this course. |
| `title` | Required. Trimmed, 1–255 characters, no control characters. |
| `instructions` | Optional. `null` or trimmed text up to 10,000 characters. Line breaks and tabs allowed. |
| `questions` | Required, 1–20 items. `question_number` must be 1..n in order. |
| `questions[].prompt` | Required. Trimmed, 1–5,000 characters. |
| `questions[].sample_answer` | Optional. `null` or up to 5,000 characters. The 6.5 form always sends `null`; task 6.6 fills it. |

The 10,000 / 5,000 / 20 limits are client-side proposals; the schema only fixes the title length. Anil's pydantic model is the source of truth, and the frontend constants in `frontend/src/lib/examBuilder.ts` will be changed to match it.

Not in this request: `due_at`, `is_published`, graders and `allow_multiple_attempts` (task 6.7, `PUT /UpdateExamSettings` on a saved exam), the roster (task 7.x), and documents (task 6.3). Task 6.6 will propose adding a `rubric` array to this same body, since §4.2 creates the exam "with questions and rubric".

## `201` response

The stored exam, written in one transaction with its questions:

```json
{
  "exam_id": "42",
  "course_id": "2",
  "title": "Binary Search Trees – Oral Exam 1",
  "instructions": "Answer each question clearly. You have 2 minutes per question.",
  "is_published": false,
  "questions": [
    { "question_id": "4201", "question_number": 1, "prompt": "Explain how insertion works in a binary search tree.", "sample_answer": null },
    { "question_id": "4202", "question_number": 2, "prompt": "When does a BST degrade to O(n) search, and how can you prevent it?", "sample_answer": null }
  ]
}
```

- A new exam is always unpublished.
- `created_by` is set from the token and need not be returned.
- The client accepts extra fields, but requires `exam_id`, the same `course_id`, and the questions in order with their own `question_id`. Anything else is shown as "created, but the response could not be verified".

## Who may call

- Account role `instructor` with course role `instructor` in `course_id`. Students, TAs and admins get 403 (§4.2).
- Inactive account → 401. Unknown `course_id` → 404. Course the caller does not teach → 403.

## Errors

| Status | When |
| --- | --- |
| 401 | Not logged in, or account inactive |
| 403 | Not an instructor of this course |
| 404 | Course does not exist |
| 422 | Body fails validation (FastAPI list in `detail`) |
| 503 | Database unavailable |

The exam and its questions must be created atomically: a failure must not leave an exam without its questions.

## Frontend behavior

- The form validates before sending, with the same rules, and sends nothing while a field is invalid.
- The course menu reads the caller's own instructor enrollments directly from Supabase (RLS `enrollments_select_self` and `courses_select_enrolled`). The server must still check the course role; the menu is not authorization.
- A network failure, a 5xx response or an unreadable 201 means the result is unknown. The form keeps the draft and tells the instructor to check before submitting again. It never retries the POST on its own.

## Open questions for Anil

1. Accept the 10,000 / 5,000 / 20 limits, or replace them?
2. Should the server renumber questions, or reject a body whose `question_number` is not 1..n?
3. Is the rubric (task 6.6) part of this POST, or a separate call after the exam exists?

## Answers from Anil (2026-10-21)

`POST /UploadAssignment` is implemented (task 6.4) as described in [upload-assignment-contract.md](upload-assignment-contract.md), which is the full rule set. Checked on 2026-10-21 against a local Worker and Supabase: the exact request this form sends gets `201`, and the reply passes `parseCreatedExam`.

1. **Limits.** The server allows up to 50 questions and 10,000-character sample answers. The form's 20 and 5,000 are stricter, so every request it sends is accepted. Keep or align them; either works.
2. **Numbering.** The server rejects a body whose `question_number` is not 1..n in order (`422`) and never renumbers. The form already numbers questions in display order.
3. **Rubric.** Part of this same POST, as an optional `rubric` array (0 to 20 criteria, each with 1 to 10 levels); see section 3 of the 6.4 contract. Without it the exam is created with no criteria, and there is no endpoint yet to add a rubric to an existing exam.

Correction to "Not in this request": `allow_multiple_attempts` is not part of the settings API (`PUT /exams/{exam_id}/settings` has only `due_at`, `is_published`, `grader_ids` and `expected_updated_at`). It is an optional field of this POST and defaults to `true`, so the form can keep leaving it out.

The 201 response also carries `allow_multiple_attempts`, `due_at`, `total_points`, `created_at`, `updated_at` and `rubric`. The form ignores them today. Pass `updated_at` as `expected_updated_at` to the settings save that follows.

**Opening a saved exam for editing:** list the course's exams with `GET /exams?course_id=...`, then load one with `GET /exams/{exam_id}/content` (section 11 of the 6.4 contract). It returns the same JSON as create and update, including `updated_at` for the next save and `content_locked`: when `true`, show questions and rubric read-only.

**Adding a rubric to a saved exam (task 6.6):** `PUT /UpdateAssignment` with `exam_id`, `expected_updated_at` and `rubric` only; see section 10 of the 6.4 contract. Fields left out are unchanged. Questions and rubric lock once a student has submitted (`409 content_locked`); a stale `expected_updated_at` is `409 exam_changed`.

## How the form uses this (task 6.6, 2026-10-21)

The sections above describe the 6.5 form; this replaces their statements that the form sends no rubric and always sends `sample_answer: null`.

- **Create** sends `rubric` (0 to 20 criteria) and each question's `sample_answer` in `POST /UploadAssignment`. Points are sent as two-decimal strings (`"7.50"`), criteria are numbered by `position` in display order, and blank descriptions are `null`.
- **Reopen** lists exams per course with `GET /exams?course_id=`, then loads one with `GET /exams/{exam_id}/content`.
- **Save** sends `PUT /UpdateAssignment` with `exam_id`, `expected_updated_at` (the loaded `updated_at`), `title`, `instructions`, `questions` and `rubric`. It never sends `course_id`. When `content_locked` is `true`, it sends only `title` and `instructions`.
- The client checks the same rubric rules as the server (unique names and labels ignoring case, level points up to `max_points`, at most two decimals), plus its stricter 20-question and 5,000-character sample-answer limits.
- A `409` shows "This change conflicts with newer data. Reload and try again." The client doesn't tell `exam_changed` and `content_locked` apart, because it doesn't read error bodies.

