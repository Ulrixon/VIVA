# Student submission guidance — AI continuity only

## 2026-11-09 implementation

- User requested visible file-selection controls and beginner-friendly submission instructions, then explicitly requested a fix PR with before/after screenshots.
- Branch `fix/student-submission-guidance` was created from freshly fetched main `4712d9b` in `/tmp/viva-student-submission-clarity`. Task 11.5 was preserved independently in the original worktree and published as PR #59; its backend/workspace changes are not included in this fix branch.
- Source changes are scoped to `SubmissionUpload.tsx`/CSS and focused view tests. Real, keyboard-operable **Choose video file / Choose PDF report** buttons open hidden native file inputs. Selected names remain visible in React state; the reset native input no longer displays a misleading empty selection. Numbered instructions, file type/size hints and a next-required-action message explain upload, verification, review and final submission.
- Existing validators, file limits, recording/source modes, draft behavior, upload/retry/confirmation controller and backend selection are unchanged. Both current UI modes require a PDF. Per-question mode requires every question's video. The page still explicitly uses mock uploads and local demo receipts; no hosted exam submission or R2 write is established by these tests.
- Verified locally: **2,024 frontend tests / 79 files**, including 25 SubmissionUpload view cases (13 new); clean oxlint, production/TypeScript and all-six-preview builds. **11 compiled browser groups plus 3 final capture checks** pass with synthetic Auth/API/media: actual mouse/Enter file choosers, correct accepts/cancel, rejected PDF retains valid files, clear remove/replace/next-step states, normal whole-video upload→verify→review→demo-submit/reload, 375/320 px wrapping/no overflow, real synthetic-device capture locks and recovery, per-question completeness and demo submission, native recovery disclosure. The first visual pass prompted shorter repeated instructions, reducing the sidebar from 2,110 to 1,647 px without removing the four numbered sections. Capture/guard/publication details belong below when completed.
- Before/after evidence lives outside this bank in `docs/previews/student-submission-guidance/`; human instructions are in `docs/frontend/exam-recording.md` and frontend README. No credentials, environment contents, or student records are stored here.

## Publication checkpoint

Implementation verified locally; commit/push/PR and latest-head CI read-back pending. User explicitly authorized the fix PR. Backend/SQL/cloud resources and secrets require no changes for this presentation fix.
