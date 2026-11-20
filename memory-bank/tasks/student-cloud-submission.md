# PR #66 — AI task continuity

## 2026-11-17 — Repeat main synchronization

Active context: the user requested resolving their open PRs again. Live inventory contains only #66 and #67; #65 was merged with its ancestry preserved. Integrated main `032c148`, including #63 hosted-test history, #65 transcript synchronization, #69 request-body/recorder fixes and #70 transcriber diagnostics. The primary checkout and its uncommitted local setup remain separate.

Progress: resolved four recorder/transcript conflicts by using main's controllers and lifecycle bindings unchanged. Removed the parallel `suspend` API from this branch; `deactivate` preserves stopped results, while unmount explicitly discards/resets them. Preserved task-9.6 preview/upload behavior and main's authentication-before-body checks. The memory migration no longer conflicts.

Confirmed decision: use one shared recording lifecycle from main to avoid repeated competing fixes. Regression coverage now drives the actual lifecycle binding with real controllers, verifying ready and still-finishing takes across hidden/pagehide/restore, stopped final transcript text, no automatic restart and unmount cleanup. Active capture is still discarded when hidden. No cloud rollout or SQL application is part of conflict resolution.

Verification: **2,205 frontend tests / 88 files, 1,329 backend tests and 214 SQL tests** pass. The shared transcriber tree passes **33 tests** in #67. Lint, TypeScript, production/all-six-preview builds and all **12 artifact guards** pass. **Seven fresh compiled Chrome groups pass** with synthetic intercepted Auth/API/R2, zero page exceptions and no unexpected requests; see `docs/previews/student-cloud-submission/main-refresh-2026-11-17.json`. The harness waits for draft loading to enable file inputs before selection. Temporary preview stopped after verification. Combined #66/#67 verification passes **2,302 frontend tests / 90 files**, lint, TypeScript, production build and all six production exclusion guards. Both merge orders are clean using normal and squash commits, with identical final content. Latest-head publication and CI require live read-back; November 16/11 evidence retains its original date and scope. Updated migration/backend rollout remains required before frontend release.

## 2026-11-16 — Main synchronization

The user requested conflict resolution for their PRs #65, #66 and #67 only, plus prevention of repeated merge conflicts. Latest fetched main is `df3c4fc`. This work uses an isolated local worktree; the primary checkout and its local setup changes remain separate. No PR merge, cloud deployment, SQL application or shared-data write is part of this update.

### Progress and verification

- Integrated main's student content and legacy report-upload changes with the existing atomic submission implementation. The existing `GET /StudentExam` contract is unchanged; the normal recording page now reads the richer `GET /StudentExamSubmission` context. `/CompleteUpload` remains available for legacy video/report clients.
- Fresh suites: **2,112 frontend tests / 87 files, 1,323 backend tests, 214 SQL tests** pass, as do lint, TypeScript, production and combined six-preview builds and all **12 artifact guards**.
- **Seven fresh compiled Chrome groups** pass with synthetic intercepted Auth/API/R2 and actual native file inputs/previews/XHR: normal saved content; exact-file previews; explicit atomic staging/verification; confirmation/readback; reload without resubmission; denied exam without fallback; separate practice. Zero page exceptions or unexpected requests. Evidence: `docs/previews/student-cloud-submission/main-integration-verification.json`. Temporary preview server stopped after verification.
- Main advanced during verification with only transcriber/deployment changes. Those files are identical across the three updated PRs, and the 31 transcriber tests passed in PR #65. Frontend/backend/database trees remain the verified integration.
- The November 11 hosted reports below remain historical. This integration requires the updated section-27 migration and backend deployment before the frontend, followed by fresh hosted acceptance; none was performed in this conflict-resolution task. Latest-head publication, CI and mergeability require live read-back.

### Confirmed decisions — 2026-11-16

- Preserve main's existing exam-content response by giving submission context a separate route. Atomic upload callers explicitly request `finalization: "atomic"`; omitted mode keeps the legacy video-first report rule and all authorization/type/size/deadline checks remain.
- Preserve deployment `VITE_R2_UPLOAD_HOSTS` support with strict host validation and no normal-route demo fallback. The account-based development default remains available when the host setting is empty.
- Keep main's schema sections 25/26 intact and place atomic submission in section 27. The updated legacy report function recognizes original atomic report tokens for replay but rejects replacing the report in a committed atomic pair. Atomic submissions record the report timestamp. SQL regressions cover replay, conflicting report, wrong owner and deadline behavior. A failing upgrade regression reproduced NULL legacy replay timestamps for atomic pairs created by the earlier migration; the fixed read uses their original atomic commit timestamp without mutating/backfilling saved records.
- Keep active context, progress and decisions per task under `memory-bank/tasks/`; shared summaries contain stable routing guidance and preserved dated history. This avoids repeated edits at common insertion points without automatic ours/theirs/union policies.

## Preserved branch history

The following existing PR checkpoints were moved verbatim out of shared summaries so parallel tasks no longer compete for the same insertion points. Dated statements retain their original scope.

### History moved from `active-context.md`

## 2026-11-11 — Student final-file previews and real cloud submission

Work is isolated on `feat/student-submission-preview-cloud`, based on main `effe72b`, independently of transcript-sync PR #65. See [student-cloud-submission.md](student-cloud-submission.md) for the implementation/verification checkpoint. This supersedes older mock-only normal-exam descriptions; practice remains explicitly local. AI continuity only; source/tests and live checks take precedence.


### 2026-11-11 — Student preview/cloud acceptance follow-up

Student implementation `3fba84e` now has real development SQL/Worker deployment and nine successful authenticated cloud groups, including complete video/PDF persistence, retry/readback and immutable final bytes. All synthetic fixtures removed; audit guard verified enabled after scoped synthetic transcription cleanup. Latest suites: 2,110 frontend / 1,279 backend / 199 SQL, 15 synthetic browser groups, 12 artifact guards. See student-cloud-submission.md for dated evidence/limits. Publication and latest-head CI read-back remain pending; no main merge.


## 2026-11-11 — PR #66 published separately from transcript sync

Student final-preview/cloud implementation is open/non-draft [PR #66](https://github.com/Ulrixon/VIVA/pull/66) against main `effe72b`, independent of [Task11.6 PR #65](https://github.com/Ulrixon/VIVA/pull/65). GitHub reports MERGEABLE at publication. Six synthetic screenshots, real cloud acceptance and backend pre-PR report are linked in the description. Preview target is https://pr-66.viva-dev.pages.dev/student; an eligible signed-in student is required for the normal cloud flow. Latest-head CI/Pages and mergeability must be read live; this bank is not release state. No merge or frontend production deployment is performed.


## 2026-11-11 — Actual local browser to hosted cloud verified

User explicitly requested testing the local UI against cloud. On PR66 branch, Vite at localhost:5173 used real Supabase authentication, hosted Worker3fba84e, private R2 and Postgres, with no Auth/API/storage request interception. Selected MP4+PDF upload, server-confirmed submission and reload passed; a separate narrowed camera WebM+PDF browser run passed through MyExams review. Saved bytes matched original SHA-256 hashes, actual native XHR progress events fired, and the final camera run had zero page errors or failed cloud requests. Physical devices were synthetic; no load test. Test harness selectors were scoped to the visible recorder because inactive whole/per-question cards intentionally remain mounted; no application code fix was required.

All synthetic R2/SQL/Auth fixtures were removed with zero counts and the audit guard enabled. No test credentials or identities retained in this bank. Sanitized human evidence: docs/previews/student-cloud-submission/local-cloud-verification.json. Local frontend left running for the user at http://localhost:5173/student; use an existing eligible student account because ephemeral test accounts were removed. No main merge, redeployment, infrastructure change or secret change was needed.

### History moved from `progress.md`

## 2026-11-11 — Student final-file previews and real cloud submission

Work is isolated on `feat/student-submission-preview-cloud`, based on main `effe72b`, independently of transcript-sync PR #65. See [student-cloud-submission.md](student-cloud-submission.md) for the implementation/verification checkpoint. This supersedes older mock-only normal-exam descriptions; practice remains explicitly local. AI continuity only; source/tests and live checks take precedence.


### 2026-11-11 — Student preview/cloud acceptance follow-up

Student implementation `3fba84e` now has real development SQL/Worker deployment and nine successful authenticated cloud groups, including complete video/PDF persistence, retry/readback and immutable final bytes. All synthetic fixtures removed; audit guard verified enabled after scoped synthetic transcription cleanup. Latest suites: 2,110 frontend / 1,279 backend / 199 SQL, 15 synthetic browser groups, 12 artifact guards. See student-cloud-submission.md for dated evidence/limits. Publication and latest-head CI read-back remain pending; no main merge.


## 2026-11-11 — PR #66 published separately from transcript sync

Student final-preview/cloud implementation is open/non-draft [PR #66](https://github.com/Ulrixon/VIVA/pull/66) against main `effe72b`, independent of [Task11.6 PR #65](https://github.com/Ulrixon/VIVA/pull/65). GitHub reports MERGEABLE at publication. Six synthetic screenshots, real cloud acceptance and backend pre-PR report are linked in the description. Preview target is https://pr-66.viva-dev.pages.dev/student; an eligible signed-in student is required for the normal cloud flow. Latest-head CI/Pages and mergeability must be read live; this bank is not release state. No merge or frontend production deployment is performed.


## 2026-11-11 — Actual local browser to hosted cloud verified

User explicitly requested testing the local UI against cloud. On PR66 branch, Vite at localhost:5173 used real Supabase authentication, hosted Worker3fba84e, private R2 and Postgres, with no Auth/API/storage request interception. Selected MP4+PDF upload, server-confirmed submission and reload passed; a separate narrowed camera WebM+PDF browser run passed through MyExams review. Saved bytes matched original SHA-256 hashes, actual native XHR progress events fired, and the final camera run had zero page errors or failed cloud requests. Physical devices were synthetic; no load test. Test harness selectors were scoped to the visible recorder because inactive whole/per-question cards intentionally remain mounted; no application code fix was required.

All synthetic R2/SQL/Auth fixtures were removed with zero counts and the audit guard enabled. No test credentials or identities retained in this bank. Sanitized human evidence: docs/previews/student-cloud-submission/local-cloud-verification.json. Local frontend left running for the user at http://localhost:5173/student; use an existing eligible student account because ephemeral test accounts were removed. No main merge, redeployment, infrastructure change or secret change was needed.

### History moved from `decisions-and-open-questions.md`

## 2026-11-11 — Student cloud submission boundary

Confirmed: normal assigned exams use authenticated student-safe content and real upload/verification/finalization/readback APIs. Practice retains explicit mocks. The current database supports one whole-exam video plus a PDF; per-question cloud submission remains unavailable rather than silently discarding clips. Finalization requires both verified files and an explicit review checkbox. Conditional private final copies prevent a still-valid staging PUT URL from replacing submitted bytes; SQL commits the pair atomically and recognizes retries from both new and legacy completion paths. Successful uploads survive retry of the other file. Opening PDF previews suspends live devices while preserving completed recordings/drafts. No blanket staging-object deletion policy is safe because legacy submissions may reference staging keys.


Confirmed 2026-11-11 by real cloud test: old staging PUT grants cannot mutate final copies; identical new/legacy completion retries preserve the canonical video/PDF pair. Synthetic acceptance cleanup must account for background transcription's append-only audit references. General retention/real-user audit policy is unchanged. No blanket staging deletion or frontend credentials were introduced.


Confirmed 2026-11-11 by actual local-browser cloud test: selected MP4 and browser-recorded WebM can both complete the real video/PDF pipeline. Browser tests must scope timer/recorder selectors to the visible answer wrapper; inactive answer cards are intentionally mounted to preserve mode state. No application code or cloud configuration change was needed.
