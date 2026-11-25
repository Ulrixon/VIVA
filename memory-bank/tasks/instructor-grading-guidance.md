# Instructor grading guidance

## 2026-11-24 — Active context and decisions

- Separate branch `fix/instructor-grading-guidance` from verified `origin/main` at `4e5c12f`. The instructor and assigned TA share the roster and scoring components. The entry point for an instructor is **Submissions → choose exam → Grade submission**.
- The primary action is **Save score** because the previous **Override** label also applied when a criterion had never been scored. Level buttons only populate a draft. A supported AI suggestion and a comment-only save have distinct labels. The latter names the points it will keep and preserves other draft points.
- Confirmed criterion scores drive progress. Zero counts as scored. The picker, keyboard navigation and next-unscored action share the workspace's existing selection. Rubric definitions and optional evidence, voice and keyboard tools remain available. Approved submissions show saved points and comments; exam-wide approval stays on the instructor roster.
- The authenticated client continues to submit the existing `accepted`, `overridden` and `annotated` decisions through `POST /SubmitScore`. The rubric reads the caller's saved scores from `GET /SubmissionWorkspace`. Human instructions and synthetic before/after images are in the grading workspace guide.

## Verification

- Node 22, Vitest 2,465 passing tests across 101 files, TypeScript and production/review builds, and 12 artifact checks. Lint completed with its existing `Date.now` warning in `PreliminaryGrading`.
- Chromium exercised synthetic roster navigation, manual/suggested and comment-only saves, draft retention, zero/decimal points, focus, confirmed progress, reopening, voice-command cancellation and approved read-only work. Checked at 1366, 768, 375 and 320 px. Axe reported zero violations in the tested roster and scoring regions after the criterion buttons were given accessible names that include their visible text.
- A separate production-build browser run used synthetic local sign-in and intercepted API responses. Verified the authenticated score payload, retained drafts and zero progress on 409, 422 and mismatched 200 responses, duplicate prevention during a held request, and confirmed readback after a matching 200. No live class grade was used for verification.
