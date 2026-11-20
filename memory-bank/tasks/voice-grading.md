# Voice grading in the workspace — AI task continuity

Branch `feat/voice-grading`, from `feat/task-12-3-score-controls` (PR #72, base 11.8 PR #64). Not committed; the user commits and pushes.

## 2026-11-18 — Implemented locally

- User asked to put grading and voice-to-text on the real pages, not only previews. Grading (11.8, 12.3) is already in the real instructor/TA `GradingWorkspace`; voice (14.1–14.4) existed only in `/previews/speech-capture/`.
- Hosted fact (user-run SQL query, 2026-11-18): `viva_score_submit` (section 21) exists; `/SubmitScore` returns 401 without a token.
- Added `VoiceGradingCommand` under the selected criterion's 12.3 controls: one `useSpeechRecognition({ lang: 'en-US' })` per workspace (in `GradingScoreControls`), `PushToTalkButton` in a new `compact` mode, editable command box, `parseGradingCommand`, `VoiceCommandPreview` (14.3) for accept/set-score, a small Confirm/Cancel box for comments.
- `GradingScoreControls.save` now takes optional points/comment and returns a `SaveOutcome` (`saved|invalid|rejected|unknown|skipped`); `scoreFailure` in `gradingScores.ts` maps 4xx to rejected, else unknown. Unknown makes `onConfirm` throw so 14.3 blocks the proposal.
- Decisions (assistant, within the user's request): confirmation always required; no AI interpreter (no backend route); a comment with no score goes to the draft.

## Verification

- 2,264 frontend tests (new: `VoiceGradingCommand.test.tsx` 6, `scoreFailure`, one-box check), tsc, oxlint, production + all-preview builds, 12 guards. Shell default was Node 20; checks ran with `~/.nvm` Node 22.23.3 (project requires ≥ 22.22).
- Real Chrome on the dev server with an injected fake `SpeechRecognition` (real microphone not automated): spoken "accept" → review → Confirm saved 10/10; "set score to three" → Cancel saved nothing; "set score to 9" refused; typed correction then Confirm saved 3/5; spoken comment annotated; typing "a" in the box did not trigger Accept; reload kept 13/15; no overflow at 375 px; no page errors.
- Not verified: a real microphone and Google's speech service; hosted saving with a real grader token.
