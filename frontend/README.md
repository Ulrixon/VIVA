# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. Reviewed `main` pushes are built and uploaded to [viva-dev.pages.dev](https://viva-dev.pages.dev) by the committed [Pages deployment workflow](../.github/workflows/deploy-frontend.yml). See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) for deployment details.

Repository status (2026-10-14): this task-8.4 branch starts from pulled main `31af578`, including merged signup PR #17, PDF upload PR #19, settings PR #20 and role guards PR #21. The student's `/student` home now mounts **My Exams**; instructor/admin homes are still placeholders. Signed-out users see login/signup; signed-in users keep their own role route and Sign out. Password reset and the real exam CRUD/Builder remain unavailable. My Exams is wired to the existing Supabase session and authenticated `GET /Exams`; the real endpoint/contract and hosted two-student acceptance are pending.

Merged [PR #20](https://github.com/Ulrixon/VIVA/pull/20) adds task 6.7's controlled settings panel/proposed API and review preview. Neither instructor control is mounted in a real Builder. Student-list mock work remains separate in [PR #22](https://github.com/Ulrixon/VIVA/pull/22), not copied into this main-based branch. Review previews do not prove hosted persistence or team API agreement. See the [student exams handoff](../docs/api/student-exams.md), [settings handoff](../docs/api/exam-settings-contract.md) and [PDF handoff](../docs/api/exam-document-upload.md).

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

## Task 8.4 My Exams and sample preview

Signed-in student route: **`/student`**. Configure `VITE_API_BASE_URL` and public Supabase settings as usual; requests obtain the current session token each time. The page never falls back to sample data if configuration/auth/the endpoint fails. Current hosted `/Exams` returned 404 to an unauthenticated routing probe; Rahil/Anil must agree the contract and implement it before real eligibility can be verified.

For local review, run `npm run dev` and open **http://localhost:5173/previews/student-exams/**. This independent entry needs no `.env`/login. Choose two synthetic students (different eligible lists/own submission states), the empty account, slow loading, failure/retry, wrong-account or unpublished responses. Sample requests are intercepted in memory, with no real Auth/API/database/browser-storage calls. The actual page is reused; this is not proof of real student-account isolation.

```sh
VIVA_EXAM_SETTINGS_PREVIEW=true VIVA_STUDENT_EXAMS_PREVIEW=true npm run build
node scripts/check-settings-preview-build.mjs preview
node scripts/check-student-exams-preview-build.mjs preview
npm run preview
```

Built sample URL: **http://localhost:4173/previews/student-exams/**. Normal production includes the real My Exams page but excludes sample providers/accounts. The normal-app artifact check needs configured public Supabase/API build values (or explicit synthetic values for an isolated local check), as the preexisting auth client throws if those values are absent. Pages CI includes sample entries only on PRs. No task-8.4 PR/hosted preview has been published yet. See the [response proposal, sources and acceptance checklist](../docs/api/student-exams.md).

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
| `npm test` | Run Vitest, including auth/role guards, My Exams/client/response/sample cases, PDF upload and settings tests |
| `scripts/check-deploy-config.sh [--deploy]` | Check the Cloudflare token, Pages project, API and Supabase values used by the deploy workflow; `--deploy` also uploads a preview to branch `pipeline-test` |

## Layout

- `src/main.tsx` — entry point; wraps the app in React Router's `BrowserRouter`
- `src/App.tsx` — root component: session handling and the route table
- `src/pages/StudentHome.tsx` — real existing-session/API wiring for the signed-in student identity
- `src/pages/StudentExamsPage.tsx` — My Exams cards with loading/empty/error/retry/refresh; previous account lists cleared on identity changes
- `src/lib/authenticatedApiClient.ts`, `studentExamsApi.ts`, `studentExamsTypes.ts` — read-only authenticated GET transport and proposed identity/publication-bound response validator
- `previews/student-exams/` and `src/preview/studentExams*` — review-only sample entry/eligible fixture model; no production sample fallback
- `src/components/AppShell.tsx` — shared dashboard layout
- `src/components/RequireRole.tsx` — route guard that shows its nested routes only to one role
- `src/lib/roles.ts` — account roles and each role's home path
- `src/pages/InstructorHome.tsx`, `AdminHome.tsx` — remaining placeholder home pages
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
