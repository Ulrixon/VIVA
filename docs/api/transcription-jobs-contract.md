# Transcription Jobs and Speaker Swap (tasks 10.4 and 10.5)

Status (2026-11-06): written and implemented by Anil Kommineni on branch `submissions-api`, for review by Rahil Desai (worker, tasks 10.1–10.3). Database functions are in `database/viva_schema.sql` sections 21 and 22, applied locally only. Builds on the polling worker in `docs/superpowers/specs/2026-11-05-whisperx-worker-design.md`.

## Submission status (task 10.4)

| Status | Meaning | Set by |
|---|---|---|
| `uploaded` | Waiting for transcription. Claimed oldest first. | upload, or a failed attempt with attempts left |
| `transcribing` | Claimed by the worker; `transcripts.attempts` counts this attempt. | `viva_transcription_claim` |
| `ready_for_grading` | Transcript and segments saved. | `viva_transcript_save` |
| `error` | 3 attempts failed. `submissions.error_message` says why, for staff. | `viva_transcription_fail`, or the claim's give-up |

Retries:
- Each recording gets **3 attempts**. An attempt starts when it is claimed.
- A failed attempt goes back to `uploaded` straight away, so the next poll retries it. The third failure sets `error`.
- A worker that dies mid-job reports nothing. After the claim's **lease (2 hours)** the job is claimed again, or set to `error` with "Transcription did not finish after 3 attempts" if it has had all 3.
- Recordings are never changed or deleted. A transcript that arrives after a job ended in `error` is still saved.
- Once a transcript is saved, a replayed result changes nothing (the first result wins).

Error messages staff see (fixed text, never worker or provider output):

| Reason code | `error_message` after the third failure |
|---|---|
| `no_speech` | No speech was found in the recording (3 attempts) |
| `bad_transcript` | The transcript could not be read (3 attempts) |
| `download_failed` | The recording could not be downloaded (3 attempts) |
| `transcriber_failed` | The transcriber could not process the recording (3 attempts) |

## Worker routes (shared secret)

Unchanged: `POST /internal/transcription/next` and `/result`. Changed and new:

- `/result` with empty or malformed utterances still answers 422 `bad_transcript`, and now also records the failed attempt (`no_speech` or `bad_transcript`).
- **New** `POST /internal/transcription/failure`, body `{"submission_id": "42", "reason": "download_failed" | "transcriber_failed"}` → `200 {"status": "uploaded" | "error", "attempts": n}`. 404 `submission_not_found`, 409 `submission_inactive`, 422 bad body, 503 database unavailable. The worker (`services/transcriber/worker.py`) now posts it when a download or WhisperX fails. That post is best effort: if it fails, the lease recovers the job.

## Speaker mapping (task 10.5)

When the transcript is saved, the raw speaker with the **most speech time** becomes `student`, the next `examiner`, and any others `unknown`. WhisperX's speaker IDs are random (10.6 found the interviewer was `SPEAKER_00` in 5 of 10 logs). In the 10 mock exams of `eval/speaker_labels`, the candidate spoke most in 10 of 10, while "first speaker is the examiner" held in 9. The 10.6 LLM step (ARC) was also 10/10 but needs a network call; talk time needs none. Graders fix a reversed recording with the swap below.

## `POST /SwapSpeakers`

```http
POST /SwapSpeakers
Authorization: Bearer <instructor or TA session token>
Content-Type: application/json

{"submission_id": "21", "speakers_swapped": true}
```

- `speakers_swapped` is the state wanted, not a toggle: sending the current state changes nothing and returns the mapping. The page can use that as its read after a reload.
- Who: the same graders who may score the submission (course instructor, or a TA assigned by `submission_graders` or `exam_graders`), on an active submission of an actively rostered student.

`200`, `Cache-Control: no-store`:

```json
{
  "submission_id": "21",
  "speakers_swapped": true,
  "speakers": [
    {"raw_speaker": "SPEAKER_00", "speaker": "examiner", "speech_ms": 43000},
    {"raw_speaker": "SPEAKER_01", "speaker": "student", "speech_ms": 7000}
  ]
}
```

Speakers are sorted by speech time. Every change writes an audit row `transcript.speakers_swapped`.

| Status | `code` | When |
|---|---|---|
| 401 | | Not signed in, or the account is inactive |
| 403 | | May not grade this submission, or it is an older attempt or a removed student's |
| 404 | `submission_not_found` | No such submission |
| 409 | `transcript_not_ready` | No saved transcript yet |
| 409 | `grades_locked` | The exam's grades are approved |
| 422 | | Bad body (`speakers_swapped` must be a JSON boolean) |
| 503 | | Database unavailable, or its reply failed validation |

## Not covered

- No screen calls `/SwapSpeakers` yet, and no route returns transcript segments (the 10.3 demo "query a submission's numbered segments" still needs one).
- `TRANSCRIPTION_WORKER_SECRET` is not set on `viva-dev-api`, and sections 21–22 are not on the hosted project.
