# Draft summary jobs (task 19.2)

Task 19.2 (Rahil Desai) computes a draft total from the criterion scores and asks ARC for a feedback summary
built from the grader's scores, comments and cited student segments. The result is a new `grading_summary_drafts`
row. Task 19.3 ([summary review](summary-review.md), Cheng-Shun Chuang) shows the newest draft, and a grader
accepts, edits or discards it there. A draft never becomes a final comment on its own.

SQL: schema section 37 in `database/viva_schema.sql`. It must be applied after the 19.3 block. The flow copies
preliminary grading ([grading jobs](grading-jobs-contract.md)): the CS Launch grading worker pulls jobs, because
ARC only answers on the VT network. Design: `docs/superpowers/specs/2026-11-28-draft-summary-design.md`.

## Routes

| Route | Who | Reply |
| --- | --- | --- |
| `POST /StartDraftSummary` `{submission_id}` | signed-in account; the SQL decides | `200 {job, started}` |
| `GET /DraftSummary?submission_id=` | same | `200 {job}`; `job` is null before any start |
| `POST /internal/summary/next` | grading worker, `Bearer GRADING_WORKER_SECRET` | `200 {job_id, request}` or `204` |
| `POST /internal/summary/result` `{job_id, response}` or `{job_id, error}` | grading worker | `200 {saved, state}` |

The job JSON is the same shape as preliminary grading's: `job_id`, `submission_id`, `state`
(`queued | running | done | failed`), `reason`, `requested_at` and `finished_at`.

**Who may start or read a job.** The rule is the same as for `viva_summary_review`: a course instructor or the
submission's primary TA, never a second grader. The submission must be active and its student actively rostered.

**Start errors:**
- 401: the account is inactive.
- 403: the caller is not permitted.
- 404 `submission_not_found`.
- 409 `not_scored`: some rubric criterion has no score yet.
- 409 `grades_locked`: the exam's grades are approved.

**Starting again.** A queued or running job comes back with `started: false`. A done or failed job is queued again,
and the newest draft wins in 19.3.

## What ARC is sent

For each criterion in rubric order, the request carries:
- the name, the description and the grader's points out of the maximum
- the decision (`accepted`, `overridden` or `annotated`) and the comment
- the student lines cited by the AI suggestion that the grader's score points to

The scores used are the newest score for each criterion from anyone who is not a second grader on the submission.
All of it sits inside a `<<<SCORES>>>` data block. The model is told not to change any score and to reply with
strict JSON `{"summary": string}`.

## What is saved

The saved text is `Draft total: <sum> / <sum of maximums> points.` followed by a blank line and ARC's summary, which
is at most 3,500 characters. The whole draft stays inside 19.3's 4,000-character limit.

**Reasons a job fails:**
- the worker's codes: `arc_timeout`, `arc_unreachable`, `arc_http_<status>`, `arc_bad_json`, `bad_job`
- the reply check's codes: `invalid_shape`, `truncated`, `invalid_json`, `bad_summary`
- `not_scored`: a score was removed after the start
- `not_gradable`: the submission was replaced, or the exam approved, while ARC ran
- `gave_up`: 3 claims came back without a result

**Audit rows:**
- `summary.requested`: actor is the grader
- `summary.drafted`: `new_value.draft_id`
- `summary.failed`: `new_value.reason`
- `summary.gave_up`

Their `target_type` is `summary_job`.

## Open

- Open decision: draft before every criterion is scored? Options: require all, or allow partial scoring.
  Interim: start returns 409 `not_scored`.
- Open decision: keep the draft total in the draft text, or move it to a separate field? Interim: the first line
  of the text, which the grader can edit in 19.3.
- Open decision: include grader-marked intervals (12.2)? Interim: no, because they have no text.
- Deployment requires the summary-review tables and RPCs, followed by section 37, plus a running CS Launch grading worker with summary-job support. Check those steps in the target environment before running a shared-dev grading job. [Database rollout](../../database/README.md)
