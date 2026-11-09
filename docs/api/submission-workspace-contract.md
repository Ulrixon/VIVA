# Submission workspace read — task 11.5

`GET /SubmissionWorkspace?submission_id=21` supplies the grading workspace’s rubric and mapped transcript. Video and PDF viewing links continue to come from `GET /IndividualSubmission`; renewing a viewing link does not fetch the rubric/transcript again.

Implemented in the repository on 2026-11-09. This change does not deploy the endpoint, apply SQL, or change hosted records. It uses the existing schema and the existing service-only `viva_submission_read` and `viva_submission_staff_access` functions from schema section 18.

## Request and access

Send the current Supabase access token as `Authorization: Bearer …`. `submission_id` is a positive PostgreSQL BIGINT encoded as a decimal string. Identity comes from the verified token; no actor or grader ID is accepted from the request.

The backend first runs the existing submission read authorization: active account, readable submission, and an actively rostered student. It then narrows access using the existing SQL staff helper:

- An instructor enrolled in the submission’s course may read the workspace.
- An enrolled course TA assigned through `exam_graders` may read it. A TA’s global account role may still be `student`.
- An owning student’s permission to watch their video does **not** grant workspace access. Students and admins without the required course role receive 403.
- Work by a removed student is unavailable, as with the submission read API. Earlier inactive attempts follow that API’s existing read policy; this endpoint performs no grading action on them.

Only after these checks does the server read rubric and transcript rows using its backend credential. Frontend code receives no database credential, object key, sample answer, saved score, AI suggestion, or signed storage link from this endpoint.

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
  "transcript": {
    "status": "ready",
    "speakers_swapped": false,
    "attempts": 1,
    "completed_at": "2026-11-09T12:05:00Z",
    "segments": [{
      "segment_id": "101",
      "segment_no": 1,
      "start_ms": 0,
      "end_ms": 4000,
      "raw_speaker": "SPEAKER_00",
      "speaker": "examiner",
      "speaker_confidence": null,
      "text": "Explain your answer."
    }]
  }
}
```

IDs remain decimal strings, points use two decimal places, and transcript times are integer milliseconds. Rubric fields match the existing saved-exam `CriterionOut`/`LevelOut` contract. An exam without criteria returns `{"total_points":"0.00","criteria":[]}`; a missing rubric is not replaced with sample criteria.

`status` at the top is the submission’s existing processing state: `uploaded`, `transcribing`, `ready_for_grading`, `error`, `graded`, or `approved`. `error_message` is the submission read’s staff-facing message.

The transcript has its own state:

| `transcript.status` | Meaning |
| --- | --- |
| `pending` | An uploaded recording is waiting for a saved transcript. |
| `processing` | Transcription is in progress; no partial segments are exposed. |
| `ready` | A completed transcript and its numbered segments are available. |
| `failed` | The submission is in processing state `error` and has no completed transcript. |
| `unavailable` | A submission marked ready/graded/approved has no completed transcript, or a completed transcript has no segments. |

With no transcript row, `attempts` is 0, `speakers_swapped` is false, `completed_at` is null, and `segments` is empty. Incomplete jobs always have an empty segment list. A completed saved transcript takes precedence over an earlier processing state observed during the read.

Mapped `speaker` values are `student`, `examiner`, and `unknown`; display them as Student, Examiner, and Unknown. They describe voices in the recording, not account roles. The pipeline initially maps the raw speaker with the most speech time to `student`, the next to `examiner`, and other voices to `unknown`. The saved swap state and mapped values are returned without changing them. This GET never invokes `POST /SwapSpeakers`.

Segments are read in `segment_no` order across PostgREST pages until an empty page, including when the server’s page cap is lower than the requested 1,000. The response rejects duplicate IDs, gaps, wrong-submission rows, invalid timing, and more than 10,000 segments. Such failures return 503 with no partial transcript. Rubrics above the existing 20-criterion/10-level limits are rejected rather than truncated.

After reading all segment pages, the backend reads the transcript metadata again. If `completed_at`, `speakers_swapped`, or `attempts` changed while the pages loaded, it returns 503 with `The transcript changed while loading. Reload the workspace`, without returning any partial segments or retrying automatically. This prevents a concurrent speaker swap from producing a transcript with mixed old/new role mappings.

The read remains a composition of existing authorized database reads, not a new transactional snapshot RPC. A caller may retry to refresh processing state; video refresh remains independent. Future APIs for saved scores, AI suggestions, and grading ownership are separate work.

## Errors

| HTTP | Meaning |
| --- | --- |
| 401 | Missing/invalid token or inactive account. |
| 403 | No current course/TA assignment, removed student, or otherwise unreadable submission. |
| 404 | Submission not found; preserves the existing `submission_not_found` code. |
| 422 | Invalid or out-of-range submission ID. |
| 503 | Database/configuration failure, malformed response, or transcript exceeding the bounded complete-read limit. |

Database failures return fixed messages without raw database text. An error never substitutes a sample rubric or transcript. No new schema application, storage configuration, transcription job, speaker change, score save, or grade approval is performed by this read.
