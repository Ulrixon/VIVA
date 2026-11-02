# VIVA Memory Bank

Latest user expansion2026-11-02: PR44nowadds full instructor roster/submitted-work review with explicitmockbackend, video+PDF viewing/download/renewal and missing-submission states. Main954e13f incorporated, memoryhistoriespreserved. **1,823frontendtests +37localbrowsergroups**, cleanlint/TS/buildguards; finalexpandedhead CI/hosted checks remain toverify. Sharedsamplemedia intentionallyincludedinordinaryauthenticatedmockflow, standalonefaultentryPR-only. Realclassbackend/student-to-instructorpersistence remainpending; AI memory contains no records/secrets.

Conflict update2026-11-02: task11.4/PR44 incorporates newly fetched main `ca0f831` (PR43 speaker-label evaluation + PR34 Workers AI). Resolved three AI-memory conflicts by retaining both histories and adding a current integration checkpoint; source code has no conflicts. Final player source has1,737frontendtests and24localbrowsergroups; merge-head CI/Pages/hosted read-back still required. Backend IndividualSubmission remains a dependency. Older base/draft/CI notes retain their dates; never infer live completion from this bank.

Publication checkpoint2026-11-02: implementation `f45c075` pushed as open/non-draft [PR #44](https://github.com/Ulrixon/VIVA/pull/44) to main. Screenshot/guide links and explicit backend gate are in the PR. Pages target `https://pr-44.viva-dev.pages.dev/previews/submission-video/`; latest-head CI/deployment/mergeability must be read back before claiming hosted success. Review/approval and real backend acceptance remain separate; no main merge.

Latest task (2026-11-02): task 11.4 starts on `feat/task-11-4-submission-video-player` after fast-forwarding main to `613fcaa` (PR #39 is now merged; older open/draft claims below are history). Adds real Video.js controls/speeds, state-preserving signed-link recovery, authenticated submission readers and a PR-only synthetic media preview. `/IndividualSubmission` remains a proposed contract without a backend implementation on this base; real hosted instructor/TA acceptance is pending. See current active/progress entries; no credentials or media data are stored in this AI-only bank.

Latest task update2026-10-28: user expands existing9.5/PR #39 to whole-exam OR per-question recording, camera/mic/speaker selection, optional live transcript/typing, explicit local Save draft, and9.6 video/PDF upload/progress/retry/review/final submission. Current main6483392 (mergedsidebarPR40) merged normally as e245327, preserving both histories and account dropdown. **1,622 frontend tests**, lint/TS, production/all-five review guards and final15 native-browser groups pass with synthetic devices/Auth/speech and actual IndexedDB File/receipt persistence. Six final screenshots in docs/previews/exam-recording/. Implementation96fd91e published toPR39; Backend/Frontend/Pages green, exactPagesheadconfirmed, hosted same15groups pass andGitHubMERGEABLE. Finaldocs-onlyhead needs itsownchecks. Uploads/finalizer remain mocked by default; real adapter guarded/unactivated, per-question cloud schema/finalizer pending. No backend/SQL/keys/resources/real media writes. Older9.5-only/noSubmit notes below are historical.

Publication update2026-10-26: implementation `9dc6687` is draft [PR #39](https://github.com/Ulrixon/VIVA/pull/39), conflict-free at publication, Backend/Frontend/Pages CI green. [HTTPS practice recorder](https://pr-39.viva-dev.pages.dev/student/recording-demo) passes native12 groups too (15.749s VP9+audibleOpus, secure context, SVG/mobile checks) with synthetic devices/intercepted Auth/API. Local dev5173 restarted for human student login; compiled4194 is test-only. Physical hardware walkthrough/team review remain pending; no main merge or real media/cloud-data write. Later docs-only heads require fresh CI read-back.

This folder exists **only to preserve context for future AI assistant sessions** working on VIVA. It is a dated memory of product intent, decisions, verified status, risks, and next steps. It is not human-facing project documentation or a source of truth for current implementation or cloud state.

Latest navigation fix (2026-10-27): separate `fix/persistent-instructor-sidebar` from current main `ced14ab` adds sticky desktop/compact mobile instructor navigation and top-right account identity with dropdown-only sign-out. **1,281 frontend tests**, lint/TS, production/all-five review guards, compiled actual-route12 groups and Builder review1280/375/320 pass; synthetic original/updated screenshot comparisons committed. Published implementation `8857a07` in open/non-draft [PR #40](https://github.com/Ulrixon/VIVA/pull/40), GitHub MERGEABLE; head `c1ca2f4` passed Backend/Frontend/Pages CI and hosted12 groups/Builder regression. Documentation follow-up head needs its own checks. Recorder PR #39 and its workspace unchanged. See active/progress for current evidence and limits; earlier snapshots below retain their dates.

Latest task (2026-10-26):9.5 browser recording on new `feat/task-9-5-exam-recorder`, from pulled main `ced14ab` (PR #33/#25 merged). Student login → Practice recording, or eligible My Exams → Record response. Native camera/audio capture, RMS meter, timer, playback, replacement, File metadata handoff and cleanup implemented; questions are explicitly mocked, real exam eligibility still authenticated. No uploads/submission or11.4. **1,391 frontend tests**, clean lint/TS/build guards; native-media12 + routing6 browser groups pass with synthetic devices/accounts, including decodable15.68s VP9+audibleOpus. Human guide: `docs/frontend/exam-recording.md`. Active/progress track publication; older PR/layout claims below retain their dates. No credentials/media/student data stored here.

Latest navigation follow-up (2026-10-24, PR #33): user explicitly requests settings integrated with New Exam, roster upload through the left sidebar, and navigation instructions in the PR. Implemented inline settings for New/Edit with automatic verified-ID binding, separate `/instructor/students`, desktop/mobile nav, preserved sidebar drafts/recovery and fresh New state. **1,267 frontend tests**, clean lint/TypeScript, production/all-five artifact guards; compiled synthetic actual-route7 grouped checks and mock5 comprehensive flows pass at1280/375/320. Real instructor sign-in and read-only local navigation also pass after restarting stale Vite; no application data writes. Current server5173. No credential values stored here. See active/progress for publication state; previous counts/layout below are dated history.

Published implementation `dd80a58` to PR #33. Backend/Frontend/Pages CI all green; hosted Builder preview passes the new five comprehensive navigation/save/import/recovery flows. GitHub reports MERGEABLE against current main with Anil still requested; review required, not merged. PR title/body now center inline settings/sidebar upload and explain the exact navigation. Documentation-only follow-up heads require their own CI read-back.

Last memory sync: 2026-10-24 — `feat/instructor-settings-roster-integration` mounts real task6.7/7.5 controls on `/instructor`. Local main was pulled to `c779524` before work, then fast-forwarded to newer main `c30f9f4`; the feature incorporates its PR #32 list/editor/rubric/sample answers through a normal merge. Checkpoint `87bcdee` preserves the pre-merge integration. Final local suites: **1,249 frontend + 581 backend + 93 SQL = 1,923 passes**, clean lint/TypeScript, production exclusion and all-five review inclusion guards. Content/settings use a synchronous page write lock, verified revision handoff, fresh content preflight and explicit settings reload after content saves. No hosted data/SQL/resources/secrets or main merge. Browser/publication evidence and remaining gates are in active context/progress. Earlier status claims below are dated history.

Published as open/non-draft [PR #33](https://github.com/Ulrixon/VIVA/pull/33), implementation `7ad006b`, Anil requested, conflict-free against `c30f9f4` at creation. CI/Pages were running at this documentation checkpoint; verify the latest pushed head and deployment before assuming green. Local dev mock flow at port5198 passed eight steps; compiled full integration passed eleven, including the real route with synthetic intercepted services. This does not establish hosted writes or authorize merging.

Later verification: documentation head `1353f10` passed Backend/Frontend/Pages CI and hosted PR33 mock eight-step review. Extra compiled remount regression12steps confirms stale handoffs do not block reopening/saving without page reload. Final local dev port is **5173**, matching backend CORS; mock eight steps and signed-out login render pass there. Created ignored `.env.local` from only validated public browser variables; never put its contents in this bank. This final documentation update needs its own CI read-back.

Historical task 6.6 branch note (2026-10-21, before PR #32 merged): the rubric editor, per-question sample answers and instructor exam list were implemented on `feat/rubric-editor`, then committed and merged as `c30f9f4`. See the dated history in `active-context.md`.

Task 5.2 branch note: 2026-10-26 — [PR #25](https://github.com/Ulrixon/VIVA/pull/25) (sample rubrics + 60-student synthetic roster, `feat/sample-rubrics-roster`) merged main `90e883a`; it is still open and not merged into main. Its hosted dev seed from 2026-10-18 is unchanged. See `active-context.md`.

Last memory sync: 2026-10-21 (later) — current main is **`3cf3f48`**, including merged Exams API PR #30, roster PR #27 and hosted-read verification PR #31. Main now implements authenticated `GET /Exams`, `POST /UploadAssignment`, `PUT /UpdateAssignment` and instructor content reads, plus SQL sections13–16. Older endpoint-missing claims below are historical. Main CI: 767 frontend + 581 backend + 93 local SQL = **1,441 passes**; Backend deploy/Pages/Database runs all green. Public Pages/health200 and anonymous GET/Exams401 checked; these do not establish hosted SQL installation or authenticated acceptance. See active context/progress for evidence and gates.

Branch distinction: [PR #29](https://github.com/Ulrixon/VIVA/pull/29) contains 14.1/14.3 speech/confirmation work that is **not on main**. User requests the current-main memory summary, not merging that PR or pushing main. Integrate latest main unchanged into this feature branch, retain both memory histories, and verify the resulting PR head independently. No SQL/seed/reset/secret/provisioning operation is authorized/performed.

Current integrated feature checks: **938 frontend + 581 backend + 93 local SQL = 1,612 passes**, lint/TypeScript; frontend source and previously checked production/all-five artifacts are unchanged. Main's smaller1,441 count is separate CI evidence, not the feature total. New merge-head CI/review/mergeability must be verified after push; four incoming EOF blank-line warnings are preserved from main, with own memory edits marker/whitespace-clean.

## Earlier October21 memory conflict resolution — before PR #30

Resolved PR #29's four memory-bank conflicts with main `7dc9872` on existing `feat/task-14-1-push-to-talk`. First fast-forwarded to the existing remote merge `e1fbe17`, preserving its roster implementation and all speech/confirmation work. Resolution `2e13d59` passed its own Backend/Frontend/Pages checks and was conflict-free against that base. Retain both dated histories below; historical local-only, test totals, approval and conflict states are not current-state authority.

Resolved-tree checks: **938 frontend + 285 backend + 61 local SQL = 1,284 tests passed**, lint/TypeScript, normal all-five preview exclusion and combined all-five inclusion. No unmerged entries/markers or source changes; upstream rollout report retained unchanged. Existing Vite/Starlette and PGlite limits remain. No fresh browser/microphone/hosted-data test was performed in this memory-only resolution.

Speech scope preserved: reusable 14.1 capture and 14.3 Confirm-only proposal preview, same PR-only review entry, no automatic speech-to-score wiring. Previously verified implementation `3911c2b` had 938 frontend + 264 backend + 29 SQL = 1,231 local passes and synthetic confirmation11/speech20 browser checks; those counts predate incoming roster tests. **Real microphone/provider testing, parser14.2, production grader integration and real grading persistence remain pending.**

Incoming roster evidence from main/PR #31: PR #27 merged as `03e33b2`; its deployment and read-only hosted function/grant checks plus GET200/403/401 were reported October21. Preserve this as upstream evidence, not a new live check in this resolution. Hosted POST/PUT writes, the 7.5 adapter's `rejected` support and the invite race fix remain pending. No hosted SQL, account, grade, secret or infrastructure change is performed here. See `active-context.md` for the separate evidence and integration gates.

Historical speech-publication evidence: implementation `3911c2b` is pushed; its Backend/Frontend/Pages checks and hosted confirmation11/speech20 synthetic flows passed. Follow-up `0d5937e` also passed its own CI/Pages checks. PR #29 was review-required/conflict-free at that checkpoint, not merged; later main updates caused the conflicts being resolved now. See the October21 blocks in active context/progress for run IDs and limits. This AI bank is not live cloud authority.

## Historical task-8.4 publication snapshot — October 15

Last memory sync: 2026-10-15 — task 8.4 is published as draft [PR #23](https://github.com/Ulrixon/VIVA/pull/23), integration head `09e5ea5`, including main `b6a9f14` (PR #22 student-list and PR #18 Sprint-1 memory). [Hosted synthetic preview](https://pr-23.viva-dev.pages.dev/previews/student-exams/) passed A/B/empty, retry/failure/account-switch and desktop/mobile checks; all four PR PNGs returned 200/image/png and matched committed bytes. Backend/Frontend/Pages CI passed on that implementation head; local 710 frontend + 264 backend + 29 SQL = 1,003 tests and all build/independent-preview guards passed. GitHub reports MERGEABLE, with draft/protection still blocking merge. Documentation-only follow-up heads require their own checks. Real `/Exams` contract/endpoint and hosted eligibility remain pending. No main merge, backend/SQL release, infrastructure or secret/data mutation occurred; AI-only memory never stores credentials/student data or replaces current-state verification.

## Historical task-6.5 implementation snapshot — October 19

Historical pre-publication note: 2026-10-19 — task 6.5 Exam Builder form implemented locally on `feat/exam-builder-form` from main `f21cee1` (Anil's PR #24 backend refactor merged 2026-10-19). Frontend-only; the endpoint is Anil's task 6.4. Not yet committed/pushed/PR'd. Task 5.2 memory lives on open PR #25's branch, not on main. See `active-context.md`.

## Historical local task-8.4 snapshot — October 14

Last memory sync: 2026-10-14 (task 8.4 on new local `feat/student-exam-list`, based on pulled main `31af578`, including merged signup PR #17 and settings PR #20). My Exams is mounted at `/student` with authenticated `GET /Exams`, defensive response validation and loading/empty/error/retry states. The JSON is explicitly proposed: Rahil/Anil's agreed contract was not found, the live uppercase route returned 404 to an unauthenticated routing probe, and hosted student-account eligibility remains pending. Local checks passed: 465 frontend + 264 backend + 29 SQL tests, lint/build/artifact guards, compiled responsive sample checks and actual-route tests with synthetic Supabase sessions/intercepted API responses. No task-8.4 push, PR, cloud deployment or data/schema/secret change occurred. Older task/cloud/preview snapshots retain their dates; never use this AI-only bank as current implementation or cloud authority. No secrets or student data are preserved.

## Historical task-7.5 publication snapshot — October 14

Last memory sync: 2026-10-14 (task 7.5 published). [PR #22](https://github.com/Ulrixon/VIVA/pull/22) is open/non-draft to main from `feat/student-list-upload`, implementation `0443bbd`, Rahil/Wei-Ju requested. Hosted [mock preview](https://pr-22.viva-dev.pages.dev/previews/student-list/) passed synthetic desktop/mobile flows, no external requests/errors; tests/Pages CI passed on that implementation head. Local totals remain 394 frontend + 264 backend + 29 SQL. Documentation-only follow-up heads must have their own CI rechecked. Main remains `e208e85`, PR unmerged. Actual Rahil/Builder/backend/recovery/hosted-persistence gates remain pending. No backend/schema/credential/real-student mutation. This bank is AI-only continuity, not current implementation/cloud authority.

## AI session startup

1. Read [active-context.md](active-context.md) and [progress.md](progress.md) to recover the latest working state.
2. Read [project-brief.md](project-brief.md) and [product-context.md](product-context.md) when product intent matters.
3. Consult [architecture.md](architecture.md) before technical changes and [decisions-and-open-questions.md](decisions-and-open-questions.md) before treating a proposal as settled.
4. Verify dated claims against current files, Git branches, Terraform state, and live services when relevant. Never assume this memory is current simply because it is present.

## Files

- `project-brief.md` — problem, users, goals, MVP, and stretch scope.
- `product-context.md` — workflows, user experience, and product principles.
- `architecture.md` — intended system, data, APIs, integrations, and constraints.
- `active-context.md` — present focus, immediate priorities, and working assumptions.
- `progress.md` — evidence-based implementation status and artifact inventory.
- `decisions-and-open-questions.md` — settled principles, provisional choices, conflicts, and missing decisions.

## Memory rules for AI assistants

- Source files, tests, Git/Terraform state, and verified live service settings take precedence over this memory. The PDFs describe plans, not completed features.
- Record confirmed decisions with date and reason. Keep unresolved contradictions explicit and separate observations from recommendations.
- Update `active-context.md` and `progress.md` after meaningful changes so a later AI session can resume accurately.
- Never store API tokens, passwords, `.env` contents, Terraform state, or student data here.
- Keep human-facing setup and contribution instructions in the root or component READMEs. This folder is for AI memory preservation only.

## Historical preserved state (through 2026-10-10)

[PR #19](https://github.com/Ulrixon/VIVA/pull/19) is open/unmerged from `feat/exam-document-upload` (base `e722ef8`) to `main`; Anil and Rahil are requested reviewers. The reusable PDF control, authenticated backend route, private R2 helper, and PostgREST exam linkage are implemented. Backend 175/frontend 44 tests, lint/build, lock check, and Worker dry-run passed; hosted tests and Pages preview passed on verified head `89eb05e`. Preview: `https://pr-19.viva-dev.pages.dev` (existing login/dashboard, not the unmounted upload control). The dedicated Supabase key is stored as `SUPABASE_SECRET_KEY` in Cloudflare's built-in **Worker Secrets** (`secret_text`), not account-level Secrets Store or plaintext vars. Secret-only configuration changed; upload code/R2 binding remain unreleased. Builder integration, preview CORS, and actual hosted R2/Postgres acceptance are pending. Read `active-context.md` and `progress.md`, then recheck the live PR/head before relying on this snapshot.

## Historical snapshots

The following summaries retain their original dates and are not current deployment/implementation status.

[PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged repository foundations, [PR #2](https://github.com/Ulrixon/VIVA/pull/2) the frontend shell, [PR #3](https://github.com/Ulrixon/VIVA/pull/3) the proposed upload contract, and [PR #5](https://github.com/Ulrixon/VIVA/pull/5) the FastAPI health backend. As of 2026-10-10, `origin/main` is `ec8982a` and PR #4 (cloud foundation, `7211507`) is merged, along with PRs #7–#9 and #12–#14 (schema, backend deploy-on-merge, pytest on PRs, frontend pipeline); task 4.5 auth dependencies were merged on 2026-10-11 via PR #16 (`e722ef8`). The October 1 snapshot follows. The cloud foundation was provisioned and Pages and the API manually deployed. On 2026-10-01 Pages returned 200, API `/health` returned 200 with `2e842aa`, native Postgres login succeeded over TLS 1.3, private R2 denied anonymous access with 401, both Queues had no producers/consumers, and all three budget alerts were enabled. The transcription Worker was undeployed at that time; backend-deploy and deploy-frontend workflows now exist on `main` (hosted runs not checked). Credential-free Terraform validation CI was added to PR #4, with fresh-checkout formatting, backend-disabled readonly initialization, and validation passing locally. The API record now leaves endpoint/preview/log settings to Wrangler so Terraform will not disable them; repeat plan reported no changes. PR #4 has since merged; that is not a claim that all acceptance clauses are complete. Recheck live state before relying on this snapshot.

On 2026-09-30, [cloud-services PR #4](https://github.com/Ulrixon/VIVA/pull/4) opened from `feat/cloud-infra` to `main`. GitHub confirmed review requests for `WeiJuLi`, `rcdesai29`, and `anilkommi`; the PR has since merged (see above). The latest `main` was merged into the infra branch as `9ebc092`, preserving the upload contract unchanged. No cloud apply or deployment was performed to open the PR.

## Reviewed sources

- `README.md`
- `docs/Capstone Project Proposal.pdf` (8 pages)
- `docs/VIVA_Design_doc.pdf` (17 pages, including architecture diagrams, sequence diagrams, and UI sketches)
- Repository structure, Git status, and Git history as observed on 2026-09-22
