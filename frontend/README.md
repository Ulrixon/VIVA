# Frontend

Task **11.7** adds criterion-to-transcript evidence navigation using the existing workspace selection and Video.js player. The normal app has no fixture fallback: its citation read/checker API is still a backend dependency. The explicit development demo is `/previews/submission-video/#evidence` in a `VIVA_SUBMISSION_VIDEO_PREVIEW=true` build. See the [navigation guide](../docs/frontend/criterion-evidence-navigation.md) and [proposed typed boundary](../docs/api/criterion-evidence-boundary.md).

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. Reviewed `main` pushes are built and uploaded to [viva-dev.pages.dev](https://viva-dev.pages.dev) by the committed [Pages deployment workflow](../.github/workflows/deploy-frontend.yml). See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) for deployment details.

In **Submissions → Review work → Transcript**, instructors and assigned TAs can use **All Student Speaker** for a solo recording or **Swap Speaker** beside a single segment. A changed segment displays its previous label after saving and reloading. [Grading workspace guide](../docs/frontend/grading-workspace.md#open-the-workspace)

Tasks **11.4–11.6**: **Submissions → Review work** opens the authenticated instructor/assigned-TA grading workspace, with independent rubric and transcript scrolling beside the existing Video.js player. Transcript rows seek by stable backend segment ID, show mapped Student/Examiner roles, highlight actual playback and support pausing/resuming automatic following. Existing speaker swaps, signed-link refresh, media/report reads and criterion selection remain. See the [workspace guide](../docs/frontend/grading-workspace.md) and [three-segment synchronization demo](../docs/frontend/transcript-synchronization.md), including API prerequisites and separate playback/cited-evidence extension points. No sample-data fallback is added to production. The isolated synthetic 11.4 preview remains separate at `/previews/submission-video/` when `VIVA_SUBMISSION_VIDEO_PREVIEW=true`.

Current navigation (2026-10-27): the instructor's left sidebar stays visible while scrolling and at every screen width. Below 768px it uses compact **Exams / Students** links; **Students** opens Student List Upload at `/instructor/students`. Account email and role appear at the top right for every signed-in role. Open the account dropdown to **Sign out**; Escape or a click outside closes it.

Current integration (2026-10-24): **Exams → + New Exam/Edit** opens the Builder with **Exam Settings & Publish** in its right column, bound automatically to the verified saved exam. **Student List Upload** is a separate left-sidebar page at `/instructor/students`, with course/exam selection and CSV preview/confirmation. Sidebar roundtrips retain drafts and recovery state; a new exam starts fresh. Existing authenticated APIs, explicit reloads, revision guards and partial roster feedback remain. The [setup/navigation guide](../docs/frontend/instructor-exam-setup.md) covers real and mock flows. PR #32's rubric editor is preserved; no backend/SQL/cloud resources are added. Older dated snapshots below retain their historical scopes.

Students can open **My Exams → How to submit an exam** for a three-step guide and a practice run. For an assigned exam, choose **Open exam → Prepare response → Upload and submit**. Record or select one whole-exam video or a clip per question, attach a PDF, upload the files, review and choose **Submit answers** to receive confirmation. The signed-in practice route simulates the same controls and stores its receipt locally. [Student submission walkthrough](../docs/frontend/student-cloud-submission.md)

Repository status (2026-10-19): task-14.1 branch `feat/task-14-1-push-to-talk` integrates main `23590a4`, preserving signup/login, role routes, **My Exams** at `/student`, PDF/settings controls, student-list mocks and test/deploy workflows. The instructor's `/instructor` page now mounts the **Exam Builder** from PR #28, with scoped course loading and a proposed create-exam API; the admin home remains a placeholder. This branch adds reusable speech capture and a PR-only/local grader-input preview with typed fallback. A production grader is still unavailable, so grader integration and real microphone/provider acceptance remain pending. Signed-out users see login/signup; signed-in users keep their role route and Sign out. Backend contracts/hosted eligibility and exam creation require separate verification; sample previews do not establish them.

The PDF control remains reusable and unmounted; settings/student-list are now mounted. The roster adapter follows the reviewed response (nullable names, revision, partial200/rejected indices), and settings use the existing saved-exam API. Review previews do not prove hosted persistence. See the [speech guide](../docs/frontend/speech-capture.md), [student exams handoff](../docs/api/student-exams.md), [student-list handoff](../docs/api/student-list-upload.md), [settings handoff](../docs/api/exam-settings-contract.md) and [PDF handoff](../docs/api/exam-document-upload.md).

Student video/PDF review and real cloud submission are described in the [student walkthrough](../docs/frontend/student-cloud-submission.md). Normal exams use authenticated saved content and atomic backend confirmation; only Practice recording uses mock uploads.

## Prerequisites

- Node.js 22.22+ (required by the locked React Router dependency; CI uses Node 24)
- npm

## Getting started

From this folder:

```bash
npm ci
cp .env.example .env.local   # then fill in the publishable key
npm run dev
```

`.env.local` holds the Supabase settings and is Git-ignored:

| Variable | Where to find it |
| --- | --- |
| `VITE_SUPABASE_URL` | Already filled in by `.env.example` |
| `VITE_SUPABASE_ANON_KEY` | Supabase dashboard → VIVA → **Project Settings → API Keys** → Publishable key (`sb_publishable_...`) |
| `VITE_API_BASE_URL` | Backend Worker URL; use `http://localhost:8787` for a local backend |

The publishable key is safe in browser code; Row Level Security protects the data. Never put a secret or `service_role` key here. Restart `npm run dev` after editing `.env.local`.

To sign in, use one of the test accounts created by `database/seed_dev_data.py` (for example `viva.student1@vt.edu`). Ask the database owner for the password; don't commit it.

Then open the local URL Vite prints (by default http://localhost:5173).

## Tasks 6.5 and 6.6: Exam Builder, rubric editor and mock preview

Signed-in instructor route: **`/instructor`**. It opens on **Your Exams**, which lists each of your courses' exams (`GET /exams?course_id=`) with **Edit**, plus **+ New Exam**. The Course menu lists the courses where you are enrolled as instructor, read directly from Supabase under RLS.

The Builder follows the "01 Exam Builder" design: Exam Title, Course, Instructions, questions with an optional sample answer each, and a **Rubric** of up to 20 criteria. Each criterion has a name, max points, an optional description and 1 to 10 score levels (label, points, optional description). Points are typed as text such as `7.5` and sent as `"7.50"`. **Create Exam** validates the form, then sends `POST /UploadAssignment`. **Edit** loads the stored exam (`GET /exams/{exam_id}/content`); the course is then fixed, and **Save Changes** sends `PUT /UpdateAssignment` with the loaded `updated_at`. Once a student has submitted, questions and rubric are read-only and only the title and instructions are sent. Requests go through `VITE_API_BASE_URL`; the rules are in the [6.4 contract](../docs/api/upload-assignment-contract.md). Due date, graders and publishing are the task 6.7 panel.

To try it without a login or backend, run `npm run dev` and open **http://localhost:5173/previews/exam-builder/**. Courses are synthetic, and the create and update requests are answered in memory. After creating an exam, **Edit Exam** reopens it so you can change the rubric and save again. Choose a course scenario (two courses, loading, load failed, none) and a save response (success, 422, 403, 409, network, malformed). The panel at the bottom shows the last request body. The exam list needs a signed-in instructor, so it is not part of the preview.

```bash
VIVA_EXAM_BUILDER_PREVIEW=true npm run build
node scripts/check-exam-builder-preview-build.mjs preview
npm run preview   # http://localhost:4173/previews/exam-builder/
```

Pages CI sets `VIVA_EXAM_BUILDER_PREVIEW` only for PR builds; production builds exclude the preview, and `check-exam-builder-preview-build.mjs production` checks that.

## Task 8.4 My Exams and sample preview

Signed-in student route: **`/student`**. Configure `VITE_API_BASE_URL` and public Supabase settings as usual; requests obtain the current session token each time. The page never falls back to sample data if configuration/auth/the endpoint fails. An October 14 unauthenticated `/Exams` routing probe returned 404; that is historical, not a current service check. Rahil's [October 18 backend proposal](../docs/api/exams-contract.md) is now available; team review, endpoint implementation and real eligibility verification remain separate from this speech task.

For local review, run `npm run dev` and open **http://localhost:5173/previews/student-exams/**. This independent entry needs no `.env`/login. Choose two synthetic students (different eligible lists/own submission states), the empty account, slow loading, failure/retry, wrong-account or unpublished responses. Sample requests are intercepted in memory, with no real Auth/API/database/browser-storage calls. The actual page is reused; this is not proof of real student-account isolation.

```sh
VIVA_EXAM_SETTINGS_PREVIEW=true VIVA_STUDENT_LIST_PREVIEW=true VIVA_STUDENT_EXAMS_PREVIEW=true npm run build
node scripts/check-settings-preview-build.mjs preview
node scripts/check-student-list-preview-build.mjs preview
node scripts/check-student-exams-preview-build.mjs preview
npm run preview
```

Built local sample URL: **http://localhost:4173/previews/student-exams/**. Merged **[PR #23](https://github.com/Ulrixon/VIVA/pull/23)** provided the [synthetic review preview](https://pr-23.viva-dev.pages.dev/previews/student-exams/) (October 15 verification, not a new deployment check). Normal production includes the real My Exams page but excludes sample providers/accounts and review screenshots. The normal-app artifact check needs configured public Supabase/API build values (or explicit synthetic values for an isolated local check), as the preexisting auth client throws if those values are absent. Pages CI includes review entries only on PRs. See the [four synthetic screenshots and review guide](../docs/previews/student-exams.md), [frontend adapter proposal](../docs/api/student-exams.md) and [current backend response contract](../docs/api/exams-contract.md).

Historical October 15 checks on code head `09e5ea5`: 1,003 combined local tests, lint/typecheck, normal/all-preview builds and all three independent single-flag builds; hosted backend/frontend tests and Pages deployment passed. Hosted synthetic A/B/empty/error/retry/stale-response flows passed at 1280/375/320px without external requests/page errors; all four hosted PNGs returned HTTP 200/image/png and matched committed bytes. PR #23 has since merged. Those dated results do not prove real endpoint compatibility or hosted Auth eligibility.

## Tasks 14.1 / 14.3 grader-input preview

Published in [PR #29](https://github.com/Ulrixon/VIVA/pull/29): [open the hosted speech-capture preview](https://pr-29.viva-dev.pages.dev/previews/speech-capture/). No login needed. October 19 hosted checks used synthetic recognizers, not a real microphone; real-provider acceptance and production grader integration remain pending.

Task 14.3 extends this page with a [sample voice-command confirmation section](https://pr-29.viva-dev.pages.dev/previews/speech-capture/#voice-command-confirmation). Propose a sample score change, inspect it, then **Confirm**, **Cancel**, or press **Escape**. Only Confirm invokes the injected handler. Try the rejection outcome and explicit synthetic reload, and check the handler counter. Sample commands/grades are in memory only; task 14.2 parsing and real persistence are not connected. The [integration guide](../docs/frontend/speech-capture.md#task-143--confirm-a-proposed-command) explains context/revision and uncertainty boundaries. Check the latest PR deployment before treating this October 21 addition as hosted.

Run `npm run dev` and open **http://localhost:5173/previews/speech-capture/**, without `.env` or login. The button uses browser speech recognition only while explicitly held; read its privacy notice and use synthetic audio. Hold with mouse/touch/pen or focused Space/Enter, release to finish, Escape to cancel. Final/interim words and actionable errors are displayed. Notes, sample rubric score and local-only save remain usable without microphone permission or browser speech support. Inserting recognized words is explicit; recognition never changes a score or submits a grade.

The reusable hook is `src/hooks/useSpeechRecognition.ts`; `PushToTalkButton.tsx` accepts the hook result so the real grader owns its session and typed draft. Missing production grader integration and a human real-microphone check remain explicit. See the [integration guide, browser captures, privacy and manual checklist](../docs/frontend/speech-capture.md). `VIVA_SPEECH_CAPTURE_PREVIEW=true` includes the compiled entry and three synthetic captures; `scripts/check-speech-preview-build.mjs` verifies inclusion/exclusion. Pages enables it only on PRs, with a speech-preview link in the deployment summary; ordinary main builds exclude the demo and captures. The review screen's sample save is local React memory only, never a real grade submission.

## Task 7.5 student-list mock preview

Run `npm run dev` and open **http://localhost:5173/previews/student-list/**. No `.env`, login or backend is required for this independent entry. Download the synthetic valid/invalid CSV samples, select a file, inspect row-level errors, then Confirm. Existing saved roster rows are always visible. Test success, 403, 422, network interruption, malformed success and loading/unsaved contexts using the mock controls. Only confirmed complete results update the mock roster; unknown outcomes lock retry until a roster reload. Refresh/Reset clears synthetic memory, not real records.

Existing format: UTF-8 `.csv`, required `email`, optional `full_name` / `sis_user_id`, up to 1 MiB/1,000 students. Local validation blocks malformed files; the reviewed server JSON contract permits partial200 with rejected indices. The adapter handles revisions, nullable names and partial counts; names/SIS are accepted but not stored. Real `/instructor` uses authenticated GET/POST, while this preview intercepts them in memory. Use **Reload mock roster** after uncertainty. No automatic removal; PUT add/remove editing remains separate. Product-level file format changes still require team agreement.

Built mock review artifact:

```sh
VIVA_EXAM_SETTINGS_PREVIEW=true VIVA_STUDENT_LIST_PREVIEW=true npm run build
node scripts/check-settings-preview-build.mjs preview
node scripts/check-student-list-preview-build.mjs preview
npm run preview
```

Open **http://localhost:4173/previews/student-list/**. Merged [PR #22](https://github.com/Ulrixon/VIVA/pull/22)'s earlier reviewer preview is **https://pr-22.viva-dev.pages.dev/previews/student-list/** (verified October 14 with synthetic desktop/mobile flows, not a new deployment check). Ordinary production builds exclude all review entries/sample data; Pages CI enables them for PR artifacts only. No login or real backend/database calls in the student-list demo; do not upload real student data. See the [full contract and manual test handoff](../docs/api/student-list-upload.md).

## Task 6.7 manual review preview

On this branch, run `npm ci` then `npm run dev` and open **http://localhost:5173/previews/exam-settings/**. This entry needs no login, `.env`, or backend: it mounts the actual reusable panel using synthetic in-memory settings and graders. Change due date, publication, and grader selections; try the draft/published/new scenarios, roster loading/error/empty/unavailable states, and simulated save failure. Successful mock saves update the badge and displayed payload; failure retains your edits. Refresh resets the demo; it never calls Supabase, R2, or the application API.

To test the built review artifact locally:

```sh
VIVA_EXAM_SETTINGS_PREVIEW=true npm run build
node scripts/check-settings-preview-build.mjs preview
npm run preview
```

Open **http://localhost:4173/previews/exam-settings/**. In PowerShell, set `$env:VIVA_EXAM_SETTINGS_PREVIEW = "true"` before building, then remove it with `Remove-Item Env:VIVA_EXAM_SETTINGS_PREVIEW` before a normal build. Ordinary `npm run build` excludes this entry and its demo code. The Pages workflow enables it only for pull-request builds, at `https://pr-<number>.viva-dev.pages.dev/previews/exam-settings/` once that run succeeds; the production app/login remains separate.

The panel is a task-scoped functional adaptation of [Figma node 10:149](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-149), not a pixel-perfect recreation of the entire Builder. Width, spacing, colors, typography sizes, badge and button styling follow the panel. Real date/toggle/multi-grader controls and time-zone/loading/error guidance are added; question count, additional options and student preview are outside task 6.7. Inter uses a system-font fallback if unavailable. See [design comparison and screenshots](../docs/previews/exam-settings.md).

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload |
| `npm run build` | Type-check (`tsc -b`) and build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Lint with oxlint |
| `npm test` | Run Vitest, including auth/role guards, My Exams/client/response samples, PDF/settings, CSV/roster mocks, speech lifecycle/hold handling and preview tests |
| `scripts/check-deploy-config.sh [--deploy]` | Check the Cloudflare token, Pages project, API and Supabase values used by the deploy workflow; `--deploy` also uploads a preview to branch `pipeline-test` |

## Layout

- `src/main.tsx` — entry point; wraps the app in React Router's `BrowserRouter`
- `src/App.tsx` — root component: session handling and the route table
- `src/pages/StudentHome.tsx` — real existing-session/API wiring for the signed-in student identity
- `src/pages/StudentExamsPage.tsx` — My Exams cards with loading/empty/error/retry/refresh; previous account lists cleared on identity changes
- `src/lib/authenticatedApiClient.ts`, `studentExamsApi.ts`, `studentExamsTypes.ts` — read-only authenticated GET transport and proposed identity/publication-bound response validator
- `previews/student-exams/` and `src/preview/studentExams*` — review-only sample entry/eligible fixture model; no production sample fallback
- `src/components/AppShell.tsx` — shared dashboard layout
- `src/components/InstructorNavigation.tsx` — active Exams/Student List Upload destinations in the persistent expanded/compact left sidebar, disabled during pending writes
- `src/components/AccountMenu.tsx` — top-right account identity and dropdown-only sign-out, with pending/error/retry handling
- `src/components/RequireRole.tsx` — route guard that shows its nested routes only to one role
- `src/hooks/useSpeechRecognition.ts`, `src/lib/speechRecognition.ts` — user-started browser recognition and cancel-safe lifecycle; no app audio storage or grading commands
- `src/components/PushToTalkButton.tsx`, `src/lib/pushToTalkHold.ts` — held pointer/keyboard control, visible words/status and single-owner gesture safeguards
- `src/components/VoiceCommandPreview.tsx`, `src/lib/voiceCommandConfirmation.ts` — temporary reviewed proposal with explicit confirmation/cancellation; injected handler only, no parser or grading API
- `src/preview/VoiceCommandConfirmationPreview.tsx` — sample-command/rejection/reconciliation demo beside local keyboard controls; included only with the speech-review flag
- `previews/speech-capture/`, `src/preview/SpeechCapturePreview.tsx` — PR-only/local browser-speech and typed-grading demonstration, not a real grader or grade API
- `src/lib/roles.ts` — account roles and each role's home path
- `src/pages/InstructorHome.tsx` — account-keyed own-course loading, exam list, content/rubric create/edit, and saved-exam settings/roster mount; shared write lock and revision coordination
- `src/components/InstructorExamSetup.tsx`, `src/lib/instructorExamSetupState.ts` — mounted settings/roster owner, independent reads, explicit reconciliation/navigation locks
- `src/lib/instructorExamSetupApi.ts` — validated own-course saved-exam list and identity-bound settings/graders adapter

- `src/components/InstructorExamList.tsx` — task 6.6 list of each course's exams with Edit and New Exam
- `src/pages/AdminHome.tsx` — remaining placeholder home page
- `src/components/StudentListUpload.tsx` — mounted CSV preview/confirmation with reviewed partial-response contract and parent-owned roster/recovery
- `src/lib/studentListCsv.ts`, `studentListApi.ts`, `studentListTypes.ts`, `studentListUploadState.ts` — bounded provisional parsing, authenticated/injectable POST adapter, types and defensive roster-preservation checks
- `previews/student-list/` and `src/preview/StudentListUploadPreview.tsx` — synthetic CSV samples and mock-only setup review entry; excluded from normal production
- `src/components/ExamDocumentUpload.tsx` — task 6.3's reusable, authenticated PDF attachment control for an already saved exam; not mounted until Exam Builder integration is available
- `src/lib/examDocuments.ts` — safe PDF upload requests and client validation; no R2 or backend database credentials
- `src/components/ExamSettingsPanel.tsx` — controlled due-date, publish, and multi-grader fields for the Builder; parent owns all loading/saving/state
- `src/lib/examSettings.ts` — shared settings types and local-time/UTC payload helpers
- `src/lib/examSettingsApi.ts` — proposed saved-exam settings/graders adapter; pass an API origin and the current session access token, never a storage/database secret
- `previews/exam-settings/index.html` and `src/preview/` — isolated, mock-only task 6.7 review entry; normal production builds exclude it
- `src/pages/LoginPage.tsx` — email and password sign-in form
- `src/lib/supabase.ts` — the shared Supabase client, configured from `.env.local`
- `src/lib/authErrors.ts` — maps Supabase Auth errors to user-facing messages
- `src/index.css` — Tailwind entry (`@import "tailwindcss"`)

## Expo demo links (poster QR codes)

`/demo/instructor`, `/demo/ta` and `/demo/student` sign in to a shared demo account and open that account's start page, so visitors can scan a QR code instead of typing a password. A visitor who is already signed in is signed out first. An unknown role, or a role without an account, shows "This demo link is not available right now."

The links are off unless the build sets `VITE_DEMO_LOGIN=true`. Each role needs `VITE_DEMO_<ROLE>_EMAIL` and `VITE_DEMO_<ROLE>_PASSWORD` (`INSTRUCTOR`, `TA`, `STUDENT`). On Pages, set them in GitHub (Settings → Secrets and variables → Actions): `VITE_DEMO_LOGIN` and the emails as **variables**, the passwords as **secrets**; the deploy workflow passes them to main-site builds only, never PR previews. A build without the flag carries no demo account.

While the links are on, the emails and passwords are in the public JavaScript bundle. Use accounts that only belong to a demo course with synthetic data. After the event: set `VITE_DEMO_LOGIN` to `false` (or delete it), redeploy the frontend, and change the three passwords.

To try it locally: `VITE_DEMO_LOGIN=true VITE_DEMO_STUDENT_EMAIL=... VITE_DEMO_STUDENT_PASSWORD=... npm run dev`, then open `http://localhost:5173/demo/student`.

## Role-based routes (task 4.6)

Each account role has its own section, and only that role can open it:

| Role (`app_metadata.role`) | Home | Can open |
| --- | --- | --- |
| `student`, or no role set | `/student` | `/student` |
| `instructor` | `/instructor` | `/instructor` |
| `admin` | `/admin` | `/admin` |

Opening another role's URL, or an unknown URL, redirects to your own home. For example, a student who opens `/instructor` lands on `/student`. An account with an unrecognized role value is signed out, and the login page explains why. A missing role counts as `student`, the same as the backend, because new signups get their role only in `public.users`. TA is a per-course role, not an account role, so TAs use the student routes.

These guards only decide what the browser shows. The backend checks the role on every API request and is what actually protects data.

To add a page for a role, nest its `<Route>` inside that role's `RequireRole` route in `App.tsx`.

## Exam document attachment control (task 6.3)

See [the integration/API handoff](../docs/api/exam-document-upload.md). Mount `ExamDocumentUpload` inside the future Exam Builder only after saving the exam; pass its BIGINT ID as a decimal string, use `key={exam.id}`, and update the Builder's attachment list in `onUploaded`. `VITE_API_BASE_URL` points at the backend. The component sends the PDF to the authenticated backend route, not to R2 directly, and never receives storage credentials. Client checks give early feedback; server permission/type/actual-size checks are authoritative.

Run `npm test`, `npm run lint`, and `npm run build` with Node 22.22+ to verify the component. Builder integration, attachment listing/download, and the hosted synthetic-upload acceptance check remain pending; this branch does not invent an Exam Builder or create sample hosted exams/accounts.

Verification follow-up (2026-10-12): `npm audit` reports three advisories in the existing Vitest development dependency tree (two critical, one moderate). This task does not upgrade the shared test framework or change the frontend lockfile. Review the proposed Vitest major-version upgrade separately; do not expose a development/test server publicly.
