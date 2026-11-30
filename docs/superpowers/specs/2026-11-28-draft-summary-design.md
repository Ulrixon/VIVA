# Draft total and ARC feedback summary (task 19.2)

Sprint 4 reach task 19.2 (Rahil Desai): compute the draft total from the criterion scores and have the ARC LLM
write a feedback summary from the grader's scores, comments and cited segments. Sheet demo: "Generate a draft
total and feedback summary from scored criteria."

It is the producer for task 19.3 (Cheng-Shun Chuang, PR #98), which reviews the newest row in
`grading_summary_drafts`. A draft is never a final comment until a grader accepts it there.

## Approaches

- **Stack on PR #98 (chosen by Rahil, 2026-11-28).** Write `grading_summary_drafts` as #98 defines it. This PR
  merges after #98.
- Wait for #98 to merge. This would block the demo.
- Create the table here. This would conflict with #98's migration.

## How it works

1. The grader clicks **Draft summary** under the 19.3 review panel. `POST /StartDraftSummary {submission_id}`
   calls `viva_summary_start`. A queued or running job comes back unchanged. A done or failed job is queued again,
   and the newest draft wins in 19.3.
2. The CS Launch grading worker (`services/grader`) now polls `/internal/summary/next` and `/result` as well as
   `/internal/grading/*`. It uses the same secret and the same model, and it still calls ARC only once per job.
3. The API builds the request from `viva_summary_payload`: each criterion with its max points, the grader's points,
   decision and comment, and the student segments the grader's accepted AI suggestion cited. It computes the draft
   total in Python from those points.
4. The reply is checked as JSON `{summary}`: no blank text, at most 3,500 characters, and nothing
   unstorable. `viva_summary_complete` then writes `"Draft total: X / Y points.\n\n" + summary`, which stays
   inside 19.3's 4,000-character limit.
5. The panel polls `GET /DraftSummary` every 5 seconds while the job is queued or running (reusing
   `watchGradingJob`). When the job finishes, the 19.3 panel reloads.

Rulings (implementation choices):
- Access is the same rule as `viva_summary_review`: a supervising course instructor or the submission's primary
  TA, never a second grader. The submission must be active and its student actively rostered.
- The scores used are the newest score for each criterion from anyone who is not a second grader on that
  submission.
- The draft total is the sum of those points, out of the sum of the rubric maximums.
- Queue behavior copies section 29: a 600 s lease, `gave_up` after 3 claims, `not_gradable` when the submission is
  replaced or the exam is approved, and audit rows `summary.requested` / `summary.drafted` / `summary.failed`.

## Open decisions

- Open decision: summarize before every criterion is scored? Options: require all, or allow partial scoring.
  Interim: start returns 409 `not_scored` until every criterion has a score, because a partial total would read
  as final.
- Open decision: where the draft total lives. Options: the first line of the draft text, or a separate field.
  Interim: the first line of the draft. 19.3 has only `original_text`, and the grader can edit it out before
  accepting.
- Open decision: should grader-marked intervals (12.2) feed the summary? Interim: no. Intervals have no text,
  only times and optional notes.

## Dependencies

- Dependency: `grading_summary_drafts` and the 19.3 panel, from PR #98 (Cheng-Shun Chuang). It must merge first.
- Dependency: SQL review of section 36, from Anil Kommineni (schema owner).
- Dependency: applying section 36 on hosted Supabase and redeploying the grader worker, which needs Rahil's
  go-ahead.

## Non-goals

Student-facing feedback (16.x), changing scores, and editing the summary here (19.3 does that).
