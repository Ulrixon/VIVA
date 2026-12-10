# Submission workspace read — task 11.5

`GET /SubmissionWorkspace?submission_id=21` returns the submission context, rubric, caller's saved scores, supported AI suggestions with citation IDs, and verdicts for suggestions that cannot be scored. Graders read segment annotations through `GET /Transcript` and save corrections through `POST /Transcript/Speakers`. Video and PDF links come from `GET /IndividualSubmission`. [Transcript API contract](transcription-jobs-contract.md)

The instructor and TA grading pages use this route on main. The backend checks submission access and staff assignment through the service-only `viva_submission_read` and `viva_submission_staff_access` SQL functions. [Grading workspace walkthrough](../frontend/grading-workspace.md)

## Request and access

Send the current Supabase access token as `Authorization: Bearer …`. `submission_id` is a positive PostgreSQL BIGINT encoded as a decimal string. Identity comes from the verified token; no actor or grader ID is accepted from the request.

The backend first runs the existing submission read authorization: active account, readable submission, and an actively rostered student. It then narrows access using the existing SQL staff helper:

- An instructor enrolled in the submission’s course may read the workspace.
- An enrolled course TA assigned through `exam_graders` may read it. A TA’s global account role may still be `student`.
- An owning student’s permission to watch their video or read their transcript does **not** grant rubric/workspace access. Students and admins without the required course role receive 403.
- Work by a removed student is unavailable, as with the submission read API. Earlier inactive attempts follow that API’s existing read policy; this endpoint performs no grading action on them.

After both checks, the service reads the rubric, the caller's saved scores, suggestions and citation references using its backend credential. The response contains no database credential, object key, sample answer, other grader's score, transcript, or signed storage link.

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
  },
  "my_scores": [
    {"criterion_id": "31", "points": "2.50", "decision": "overridden", "comment": "Missed the base case.",
     "ai_suggestion_id": null, "updated_at": "2026-11-13T15:00:00Z"}
  ],
  "ai_suggestions": [
    {"suggestion_id": "71", "criterion_id": "31", "suggested_points": "4.00", "rationale": "Explains LIFO with an example.",
     "segment_ids": ["501", "502"]}
  ],
  "suggestion_verdicts": []
}
```

IDs remain decimal strings and points use two decimal places. Rubric fields match the existing saved-exam `CriterionOut`/`LevelOut` contract. An exam without criteria returns `{"total_points":"0.00","criteria":[]}`; a missing rubric is not replaced with sample criteria. Rubrics above the existing 20-criterion/10-level limits, duplicate criterion/level IDs, invalid positions, or points beyond a criterion’s maximum are rejected rather than shown as complete.

### Scores, suggestions and citations

| Response field | Meaning |
| --- | --- |
| `my_scores` | The caller's saved score for each criterion they have graded. Other graders cannot see those scores through this route. Save a score through `POST /SubmitScore`. [Score contract](submit-score-contract.md) |
| `ai_suggestions` | The latest result for each current rubric criterion appears here if it offers a supported score within the criterion maximum. Each entry has suggested points, a rationale (which can be null), and checked segment IDs. An older supported result stays hidden when a newer result is unsupported or failed. |
| `ai_suggestions[].segment_ids` | IDs from `ai_suggestion_citations`, sorted numerically. At read time the API queries `transcript_segments` for the IDs still labeled `student` on that submission. The browser matches those IDs to timestamps in the separate transcript response. [Evidence contract](criterion-evidence-boundary.md) |
| `suggestion_verdicts` | Unscored results, each containing only `criterion_id` and `status` (`unsupported` or `failed`). A formerly supported suggestion whose cited line is no longer labeled student returns `unsupported`. A score above the criterion maximum returns `failed`. These entries have no points or navigable citations. |

A criterion without a grading result appears in neither suggestion array. For instance, after a speaker correction the example above could return an empty `ai_suggestions` array and `"suggestion_verdicts": [{"criterion_id": "31", "status": "unsupported"}]`. The grader's saved score is independent of that verdict.

`status` is the submission’s processing state (`uploaded`, `transcribing`, `ready_for_grading`, `error`, `graded` or `approved`). `error_message` carries the staff-facing processing error when applicable. Staff can read the rubric while transcription is in progress or after a processing failure. `GET /Transcript` supplies the transcript text and speaker labels. The workspace read only queries segment IDs for citation eligibility.

## Errors

| HTTP | Meaning |
| --- | --- |
| 401 | Missing/invalid token or inactive account. |
| 403 | No current course/TA assignment, removed student, or otherwise unreadable submission. |
| 404 | Submission not found; preserves the existing `submission_not_found` code. |
| 422 | Invalid or out-of-range submission ID. |
| 503 | Database/configuration failure or malformed rubric/context response. |

Database failures, malformed citation rows and invalid saved scores produce a fixed error message. This route is read-only. The transcript API has its own [schema and speaker-correction requirements](transcription-jobs-contract.md#grader-speaker-corrections).
