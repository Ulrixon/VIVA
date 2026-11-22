# Grader transcript speaker corrections

## Active context and decisions, 2026-11-21

Started `feat/grader-speaker-corrections` from fetched main `0176b6e`. Instructor submission review, assigned-TA submission details and the standalone details component share the same transcript panel. Review fixtures exercise the same controls.

Store each effective role in `transcript_segments.speaker` because the grading worker and citation checker already read that column. A nullable `original_speaker` preserves the previous mapping while a correction is active. Restoring the baseline clears the row badge. Earlier recording-wide swaps keep their separate flag. Editing preserves timestamps, stable segment IDs and raw voice identifiers.

All Student Speaker is an explicit grader action for a solo recording. It also covers unknown voices. Swap Speaker changes one segment even when other segments share the raw voice. SQL authorizes the active course instructor or assigned TA before grade approval and checks the transcript revision to protect another grader's edits. The annotated read supplies the edit permission and revision. The write acknowledges the stored transcript.

## Verification and release

Local results on 2026-11-21 were 2,430 frontend tests, 1,609 backend tests and 267 database tests passing. Frontend lint, TypeScript and the production build passed. Browser widths included 1366 px at 900 and 768 px high and a 375 px phone.

The local API and SQL suites cover authorization, audit rows, mixed roles for one detected voice, bulk assignment, replay, conflict handling and restoring unknown labels. Chromium exercised both authenticated route trees against a local FastAPI process and the real SQL functions in PGlite, with synthetic accounts, session verification, media and a loopback PostgREST stand-in. Checked keyboard activation, single/bulk writes, cross-grader page reload, stale-write recovery, unchanged player position and speed, narrow layout and read-only approved work.

Hosted rollout requires the updated sections 23 and 24 together, then the matching backend and frontend. No hosted service or student record was changed in this verification. Human instructions are in `docs/frontend/grading-workspace.md` and `docs/api/transcription-jobs-contract.md`.
