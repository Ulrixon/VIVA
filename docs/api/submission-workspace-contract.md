# Submission workspace read — task 11.5

`GET /SubmissionWorkspace?submission_id=21` supplies the grading workspace’s stored rubric and submission context. Transcript reads and speaker changes use the existing [`GET /Transcript` and `POST /SwapSpeakers`](transcription-jobs-contract.md); video and PDF viewing links continue to come from `GET /IndividualSubmission`. Refreshing any one of these reads does not reload the other panels or reset the player.

Implemented in the repository on 2026-11-09, then narrowed during integration with main’s transcript API to avoid duplicate transcript reads. This endpoint remains an unreleased PR contract. The change does not deploy the endpoint, apply SQL, or change hosted records. It uses the existing schema and service-only `viva_submission_read` and `viva_submission_staff_access` functions from schema section 18.

## Request and access

Send the current Supabase access token as `Authorization: Bearer …`. `submission_id` is a positive PostgreSQL BIGINT encoded as a decimal string. Identity comes from the verified token; no actor or grader ID is accepted from the request.

The backend first runs the existing submission read authorization: active account, readable submission, and an actively rostered student. It then narrows access using the existing SQL staff helper:

- An instructor enrolled in the submission’s course may read the workspace.
- An enrolled course TA assigned through `exam_graders` may read it. A TA’s global account role may still be `student`.
- An owning student’s permission to watch their video or read their transcript does **not** grant rubric/workspace access. Students and admins without the required course role receive 403.
- Work by a removed student is unavailable, as with the submission read API. Earlier inactive attempts follow that API’s existing read policy; this endpoint performs no grading action on them.

Only after these checks does the server read rubric rows using its backend credential. The response contains no database credential, object key, sample answer, saved score, AI suggestion, transcript, or signed storage link.

## Response

`200`, `Cache-Control: no-store`:

```json
{
  "submission_id": "21",
  "exam_id": "501",
  "exam_title": "Synthetic oral exam",
  "status": "ready_for_grading",
  "error_message": null,
  "rubric": {
    "total_points": "5.00",
    "criteria": [{
      "criterion_id": "31",
      "position": 1,
      "name": "Explanation",
      "description": "Explain the reasoning.",
      "max_points": "5.00",
      "levels": [
        {"level_id": "41", "label": "Complete", "points": "5.00", "description": "Clear reasoning"},
        {"level_id": "42", "label": "Partial", "points": "2.50", "description": null}
      ]
    }]
  }
}
```

IDs remain decimal strings and points use two decimal places. Rubric fields match the existing saved-exam `CriterionOut`/`LevelOut` contract. An exam without criteria returns `{"total_points":"0.00","criteria":[]}`; a missing rubric is not replaced with sample criteria. Rubrics above the existing 20-criterion/10-level limits, duplicate criterion/level IDs, invalid positions, or points beyond a criterion’s maximum are rejected rather than shown as complete.

`status` is the submission’s existing processing state: `uploaded`, `transcribing`, `ready_for_grading`, `error`, `graded`, or `approved`. `error_message` is its staff-facing processing message. Rubric access does not depend on transcription finishing: a processing or failed transcript does not hide the saved rubric.

The transcript panel uses the main API’s mapped `student`, `examiner`, and `unknown` roles, its not-ready/error states, and its existing speaker-swap controls. This endpoint never reads transcript tables or calls `POST /SwapSpeakers`. The read remains a composition of existing authorized database reads, not a new transactional snapshot RPC. Future APIs for saved scores, AI suggestions, and grading ownership are separate work.

## Errors

| HTTP | Meaning |
| --- | --- |
| 401 | Missing/invalid token or inactive account. |
| 403 | No current course/TA assignment, removed student, or otherwise unreadable submission. |
| 404 | Submission not found; preserves the existing `submission_not_found` code. |
| 422 | Invalid or out-of-range submission ID. |
| 503 | Database/configuration failure or malformed rubric/context response. |

Database failures return fixed messages without raw database text. An error never substitutes sample criteria. No new schema application, storage configuration, transcription job, speaker change, score save, or grade approval is performed by this read. The separate transcript API still requires its existing section 24 schema/runtime prerequisites.
