# Preliminary grading jobs: database functions

Schema section 29 in `database/viva_schema.sql`, by Anil Kommineni (schema owner), 2026-11-21. These are the job table and server-only functions that task 13.2 slice B (Rahil Desai) calls from the API. They also write the `ai_grading.*` audit rows for task 12.5. The worker side is `docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md`.

Not covered here: the API routes, `build_request`/`check_reply` (task 13.1), the citation checker (task 13.3), and showing suggestions (task 13.5).

## Flow

1. A grader clicks Start preliminary grading. The API calls `viva_grading_start(actor, submission_id)`.
2. The worker calls `POST /internal/grading/next`. The API calls `viva_grading_claim(lease_seconds)`, builds the ARC body with `build_request` from the returned `questions`, `criteria` and `segments`, and replies `{job_id, request}`. A JSON `null` result means `204`.
3. The worker posts `/internal/grading/result`:
   - With `response`: the API reads `viva_grading_payload(job_id)` again, so the rubric and the speakers are current. A `done` job is a replay and returns `200` without saving; any state other than `running` returns `409`. Then it runs `check_reply` and the 13.3 citation checker. If every criterion failed, it calls `viva_grading_fail(job_id, reason)`; otherwise `viva_grading_complete(job_id, model, prompt_version, suggestions)`.
   - With `error`: the API calls `viva_grading_fail(job_id, error)`.
4. The banner polls `viva_grading_status(actor, submission_id)`.

All functions are `SECURITY INVOKER` with an empty `search_path`, and only `service_role` may execute them. `grading_jobs` has RLS on and no browser grants.

## Routes (task 13.2 slice B, 2026-11-21)

Built by Anil Kommineni in `backend/src/controllers/grading_jobs.py` (plus `services/`, `repositories/` and `schemas/grading_jobs.py`; tests `backend/tests/test_grading_jobs.py`).

| Route | Who | Calls | Reply |
| --- | --- | --- | --- |
| `POST /StartPreliminaryGrading` `{submission_id}` | any signed-in account; the SQL decides | `viva_grading_start` | `200 {job, started}` |
| `GET /PreliminaryGrading?submission_id=` | same | `viva_grading_status` | `200 {job}`, `job` null before any start |
| `POST /internal/grading/next` | grading worker, `Bearer GRADING_WORKER_SECRET` | `viva_grading_claim`, then `build_request` | `200 {job_id, request}` or `204` |
| `POST /internal/grading/result` `{job_id, response}` or `{job_id, error}` | grading worker | see Flow step 3 | `200 {saved, state}` |

- **Errors:** start and status map the SQL errors in the tables below. The 409s carry codes `grades_locked`, `transcript_not_ready` and `rubric_missing`; 404 carries `submission_not_found`.
- **Worker errors:** `/result` returns 404 `job_not_found`, 409 `job_not_running` or 422 `invalid_suggestions`, and the worker does not retry any of these. 503 `grading_unavailable` means the database could not be reached.
- **Lease:** the claim lease is 600 s.
- **Prompt too large:** a prompt over 13.1's limit fails its job with `prompt_too_large`, and `/next` moves on to the next job.
- **Body limit:** `/result` accepts bodies up to 1 MiB.
- **Secrets:** `GRADING_WORKER_SECRET` must differ from `TRANSCRIPTION_WORKER_SECRET`. A missing secret returns 503 `worker_auth_unavailable`.
- **Frontend:** `createSubmissionWorkspaceApi` now has `startGrading` and `gradingStatus` whenever the client can post, so the Start button shows on the real instructor and TA pages.

## Pre-grade class (task 19.1, 2026-11-30)

On the instructor's submissions page, **Pre-grade class** (`frontend/src/components/PreGradeClassPanel.tsx`) goes through the exam's submissions one at a time: `GET /PreliminaryGrading`, then `POST /StartPreliminaryGrading` only when there is no job or the job failed. Done jobs are skipped, because starting them again re-grades. A 409 counts as not ready. No new route or SQL. Only instructors see the button; a TA still starts one submission at a time. The worker grades the queue one job at a time.

## Job states

One `grading_jobs` row per submission.

| `state` | Meaning |
| --- | --- |
| `queued` | Waiting for the worker |
| `running` | Claimed; `attempts` counts this claim |
| `done` | Suggestions saved (any mix of supported, unsupported and failed) |
| `failed` | `reason` is a lowercase code: the worker's (`arc_timeout`, `arc_unreachable`, `arc_http_<status>`, `arc_bad_json`, `bad_job`), `check_reply`'s (`invalid_json`, `truncated`, `invalid_shape`, `criteria_mismatch`, `illegal_score`, `bad_citations`, `bad_rationale`), `gave_up` (3 claims without a result) or `not_gradable` (the submission was replaced, the student removed, or the exam approved) |

The job JSON returned by start, status, complete and fail:

```json
{ "job_id": "12", "submission_id": "4001", "state": "failed", "reason": "arc_timeout",
  "requested_at": "2026-11-21T15:00:00Z", "finished_at": "2026-11-21T15:03:00Z" }
```

This matches slice C's `GradingJob` (`jobId`, `state`, `reason`) in `frontend/src/lib/submissionWorkspaceApi.ts`.

## Functions

### `viva_grading_start(p_actor_id uuid, p_submission_id bigint) → {job, started}`

- Who may start: an instructor of the course, or a TA of the course assigned to the submission (`submission_graders`) or its exam (`exam_graders`). This is the same rule as score saves, and matches the roles matrix §4.4 `POST /StartPreliminaryGrading` (TA: Assigned; Instructor: Own course).
- Only an active submission by an actively rostered student can be started.
- An existing queued or running job is returned unchanged, with `started: false` and no audit row.
- A failed or done job is queued again with `attempts` reset to 0, and audited with `old_value {state: failed}` or `{state: done}`. Grading a done job again (re-grade, 2026-11-22) keeps its earlier `ai_suggestions` rows; `GET /SubmissionWorkspace` offers only each criterion's newest one. Who may re-grade is an open decision: until it is settled, the same callers as a first start (course instructor, or an assigned TA).

| Code | HTTP | Message |
| --- | --- | --- |
| PT401 | 401 | Account is inactive or missing |
| PT422 | 422 | A positive submission ID is required |
| PT404 | 404 | Submission not found |
| PT403 | 403 | Preliminary grading is not permitted |
| PT409 | 409 | Grades for this exam are approved / Transcript is not ready / Exam has no rubric |

### `viva_grading_status(p_actor_id uuid, p_submission_id bigint) → {job}`

- The same checks and errors as start, except it has no 409s.
- `job` is `null` before the first start.
- Reads are not audited.
- Decision (Anil Kommineni, 2026-11-21): only graders may read job status, not the owning student. This settles slice C's interim "`/IndividualSubmission` rule". Reason: AI suggestions are grader-only until a grader decides.

### `viva_grading_payload(p_job_id bigint) → job payload or null`

The shape shown under claim, plus `state`. It reads nothing about the caller, so only the worker routes use it.

### `viva_grading_claim(p_lease_seconds integer DEFAULT 600) → job payload or null`

- First closes jobs that can no longer run: `not_gradable`, or `gave_up` for a running job past its lease after 3 claims.
- Then claims the oldest queued job, or a running job whose claim is older than the lease. `SKIP LOCKED` keeps two workers from getting the same job.
- The 600 s default covers the worker's 180 s ARC wait plus posting the result, about 385 s worst case.

```json
{ "job_id": "12", "submission_id": "4001", "attempt": 1,
  "questions": [{ "number": 1, "prompt": "…", "sample_answer": "…" }],
  "criteria": [{ "criterion_id": "101", "name": "…", "description": "…", "max_points": "10",
                 "levels": [{ "label": "Strong", "points": "4", "description": null }] }],
  "segments": [{ "segment_id": "913", "speaker": "student", "text": "…" }] }
```

- Questions are in number order, criteria in rubric order, levels by points (highest first), and segments in transcript order.
- Points are decimal text. Map them onto 13.1's `Question`, `Criterion`, `Level` and `Segment`.

### `viva_grading_complete(p_job_id bigint, p_model_name text, p_prompt_version text, p_suggestions jsonb) → {saved, job}`

`p_suggestions` holds exactly one item per rubric criterion of the exam:

```json
{ "criterion_id": "101", "status": "supported", "points": "8", "rationale": "…", "segment_ids": ["913", "914"] }
```

**Checks, all or nothing (PT422 "Suggestions are invalid for this submission"):**
- **`status`:**
  - `supported` needs `points` between 0 and the criterion's maximum, with at most 2 decimals.
  - `unsupported` and `failed` need `points` null.
- **`segment_ids`:** at most 20, unique digit strings.
- **Supported citations:** every cited segment must be a **student** segment of this submission at save time. The submission row is locked first, as `viva_speakers_swap` locks it, so a swap can't land in between.
  - This repeats 13.3's rule as a final guard. 13.3 should still turn a bad citation into `unsupported` rather than let this function reject the whole reply.
- **Unsupported and failed suggestions** keep no citations, because the IDs they cite may not exist.
- **Lengths:** `rationale` at most 1000 characters, `model_name` at most 120, `prompt_version` at most 40.

**Results:**
- `saved: true`:
  - one `ai_suggestions` row per item, plus `ai_suggestion_citations` rows
  - the job becomes `done`
  - an `ai_grading.completed` audit row with counts, suggestion IDs, attempt, model and prompt version
  - earlier suggestion rows are kept, and readers take the newest
- `saved: false` with `state: done`: a replay; nothing changes.
- `saved: false` with `state: failed, reason: not_gradable`: the submission was replaced or the exam approved while ARC ran; nothing is saved.
- PT404 "Grading job not found" for an unknown job.
- PT409 "Grading job is not running" for a queued or failed job. The worker treats any 4xx as final.

### `viva_grading_fail(p_job_id bigint, p_reason text) → {saved, job}`

- `p_reason` must match `^[a-z][a-z0-9_]{0,39}$` (PT422 "A reason code is required").
- A running job becomes `failed`, and an `ai_grading.failed` audit row records the reason and attempt.
- A done or failed job is a replay: `saved: false`, nothing changes.
- PT404 for an unknown job, PT409 for a queued job.

## Citation checker (task 13.3)

`backend/src/llm/citations.py`, by Anil Kommineni, 2026-11-21. Pure functions; tests in `backend/tests/test_citations.py` (task 13.4).

In `/internal/grading/result`, after `check_reply`:

```python
checked = check_citations(check_reply(response, criteria), segments)  # segments: this submission's, read now
reason = failure_reason(checked)
if reason:
    viva_grading_fail(job_id, reason)
else:
    viva_grading_complete(job_id, MODEL, PROMPT_VERSION, to_payload(checked))
```

Read `segments` again at `/result` time, not from the claim. A grader may swap speakers while ARC runs.

| Result | When | `reason` |
| --- | --- | --- |
| `failed` | `check_reply` failed the criterion | `check_reply`'s code |
| `unsupported` | a cited ID is not a segment of this submission (fake, or another submission's) | `unknown_segment` |
| `unsupported` | a cited segment is examiner or unknown speech | `not_student_segment` |
| `unsupported` | the same ID is cited twice | `duplicate_segment` |
| `unsupported` | no citations and a score above 0 (decided by Anil Kommineni, 2026-11-21: a score needs evidence) | `no_evidence` |
| `supported` | every citation is a student segment of this submission, or no citations with score 0 | — |

An unsupported suggestion keeps its rationale but no points and no citations. `viva_grading_complete` has no column for the reason, so the reason is not stored.

## Audit rows (task 12.5)

| `action` | Actor | `new_value` |
| --- | --- | --- |
| `ai_grading.started` | the grader | `{state: queued}`; a restart also has `old_value {state: failed}` |
| `ai_grading.claimed` | none (worker) | `{attempt}` |
| `ai_grading.completed` | none | `{supported, unsupported, failed, citations, suggestion_ids, attempt, model_name, prompt_version}` |
| `ai_grading.failed` | none | `{reason, attempt}` (`{reason}` when closed by a claim) |
| `ai_grading.gave_up` | none | — |

`target_type` is `grading_job`, `target_id` is the job ID, and `submission_id` is set. The `ai_grading.` prefix keeps these apart from section 21's `grading.claimed`, where a grader claims a submission.

## Open

- **Swaps after a save:** a speaker swap after suggestions are saved can turn a cited student segment into an examiner one. Revalidating on read (`docs/api/criterion-evidence-boundary.md` item 3) is not done here.
- **Running again after `done`:** interim (Rahil Desai) is no, the done job is returned.
- **Hosted:** section 29 is applied nowhere yet, not even local Supabase. Apply it on its own in the SQL Editor after sections 1–28, with Anil Kommineni's approval. Then set `GRADING_WORKER_SECRET` on `viva-dev-api` and in the worker's Kubernetes Secret (needs Rahil Desai's go-ahead), and deploy the grader worker.
