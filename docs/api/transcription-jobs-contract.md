# Transcription Jobs, Speaker Swap and Transcript Read (tasks 10.3–10.5)

Status (2026-11-06): written and implemented by Anil Kommineni on branch `submissions-api`, for review by Rahil Desai (worker, tasks 10.1–10.3). Database functions are in `database/viva_schema.sql` sections 22 and 23 (merged to main), and section 24 for `GET /Transcript` (added 2026-11-08). None are on the hosted project yet. Builds on the polling worker in `docs/superpowers/specs/2026-11-05-whisperx-worker-design.md`.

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

## Grader speaker corrections

The instructor and assigned TA workspaces load `GET /Transcript?submission_id=21&annotations=true`. The response includes `speaker_revision` and the current viewer's `can_correct_speakers`. Each segment's `speaker` is its effective label. A changed row also includes `original_speaker`, the label it had before individual corrections relative to the recording-wide mapping. Returning a row to that label clears the marker. Two segments with the same `raw_speaker` can have different effective labels.

Send one of these bodies to authenticated `POST /Transcript/Speakers`. Use the revision from the latest transcript.

```json
{"submission_id":"21","expected_revision":0,"scope":"segment","segment_id":"901","speaker":"student"}
```

```json
{"submission_id":"21","expected_revision":1,"scope":"all_student"}
```

The first request sets one segment to `student` or `examiner`. A segment originally labeled `unknown` can also be restored to `unknown`. The second sets every segment in that submission to `student`, including unknown voices. The response is the updated annotated transcript. A write that changes labels advances the revision and records the actor, scope and changed segment count in the audit log. An already-satisfied write returns the current snapshot. A stale write that would change a label returns HTTP 412 with `speaker_revision_conflict`. Reload before editing again.

Writes require a course instructor or assigned TA, an active submission, an active roster entry and a completed transcript before grade approval. Students who can read their own transcript receive read-only labels. Unknown segment IDs and IDs belonging to another submission return HTTP 422.

For an existing database, apply the updated sections 23 and 24 of `database/viva_schema.sql` together in one transaction, then release the backend and frontend. Existing rows start at revision zero and keep their stored roles, including earlier recording-wide swaps.

## Legacy recording-wide `POST /SwapSpeakers`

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

## `GET /Transcript`

Added 2026-11-08 for the 10.3 demo ("query a submission's numbered segments") and the review page's transcript panel. Database function `viva_transcript_read` (section 24).

```http
GET /Transcript?submission_id=21
Authorization: Bearer <session token>
```

- Who: whoever may read the submission through `GET /IndividualSubmission` (course instructor, a TA through `exam_graders`, or the student who owns it), plus a TA assigned through `submission_graders`. Hidden from everyone if the student was removed from the roster.
- Earlier attempts and approved exams stay readable. Nothing is written; reads are not audited.

`200`, `Cache-Control: no-store`:

```json
{
  "submission_id": "21",
  "speakers_swapped": false,
  "speakers": [
    {"raw_speaker": "SPEAKER_00", "speaker": "student", "speech_ms": 43000},
    {"raw_speaker": "SPEAKER_01", "speaker": "examiner", "speech_ms": 7000}
  ],
  "speech_model": "whisperx-large-v3",
  "completed_at": "2026-11-08T10:00:00Z",
  "segments": [
    {"segment_id": "901", "segment_no": 1, "start_ms": 0, "end_ms": 4000,
     "speaker": "examiner", "raw_speaker": "SPEAKER_01", "text": "Tell me about stacks."},
    {"segment_id": "902", "segment_no": 2, "start_ms": 4000, "end_ms": 30000,
     "speaker": "student", "raw_speaker": "SPEAKER_00", "text": "A stack is last in, first out."}
  ]
}
```

- `segments` are in order, numbered from 1. `speaker` already reflects any swap. `segment_id` is the ID AI suggestions cite; `start_ms` is where the video player seeks.
- `speakers` describes the baseline mapping of each detected voice. Render each segment's own `speaker`. The `speakers_swapped` flag records earlier recording-wide flips.
- All segments come in one reply (no paging).

| Status | `code` | When |
|---|---|---|
| 401 | | Not signed in, or the account is inactive |
| 403 | | May not read this submission, or the student was removed from the roster |
| 404 | `submission_not_found` | No such submission |
| 409 | `transcript_not_ready` | No saved transcript yet (`status` is `uploaded`, `transcribing` or `error`) |
| 422 | | `submission_id` missing or not a positive BIGINT |
| 503 | | Database unavailable, or its reply failed validation |

## Not covered

- Open question: whether students should see their own transcript. Allowed now to match `GET /IndividualSubmission`; removing it is a one-line change in section 24.
- `TRANSCRIPTION_WORKER_SECRET` is not set on `viva-dev-api`, and sections 19–24 are not on the hosted project.
