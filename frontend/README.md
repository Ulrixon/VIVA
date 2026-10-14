# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. Reviewed `main` pushes are built and uploaded to [viva-dev.pages.dev](https://viva-dev.pages.dev) by the committed [Pages deployment workflow](../.github/workflows/deploy-frontend.yml). See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) for deployment details.

Repository status (2026-10-14): app shell, Supabase email/password login, role-based routes (task 4.6), and test/deployment workflows on `main`. This branch starts from pulled main `e208e85`, including [PR #19](https://github.com/Ulrixon/VIVA/pull/19)'s PDF attachment control, [PR #20](https://github.com/Ulrixon/VIVA/pull/20)'s settings work and [PR #21](https://github.com/Ulrixon/VIVA/pull/21)'s role-route guards. Signed-out users see the login page at any URL; signed-in users are sent to their role's placeholder home page, with their email, role, and Sign out. Signup, password reset, and a full exam CRUD/Builder workflow are not implemented here.

Merged [PR #20](https://github.com/Ulrixon/VIVA/pull/20) adds task 6.7's controlled settings panel, proposed saved-exam API adapter, and mock-only manual review preview. This task-7.5 branch starts from pulled main `e208e85` and adds `StudentListUpload.tsx`, a provisional CSV parser/API adapter and mock-only review entry. **None of these controls is mounted in the real application setup screen**: the Exam Builder and shared API contracts remain pending. Mock previews do not prove hosted persistence or teammate agreement. See the [student-list handoff](../docs/api/student-list-upload.md), [settings integration handoff](../docs/api/exam-settings-contract.md) and [PDF upload handoff](../docs/api/exam-document-upload.md).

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

## Task 7.5 student-list mock preview

Run `npm run dev` and open **http://localhost:5173/previews/student-list/**. No `.env`, login or backend is required for this independent entry. Download the synthetic valid/invalid CSV samples, select a file, inspect row-level errors, then Confirm. Existing saved roster rows are always visible. Test success, 403, 422, network interruption, malformed success and loading/unsaved contexts using the mock controls. Only confirmed complete results update the mock roster; unknown outcomes lock retry until a roster reload. Refresh/Reset clears synthetic memory, not real records.

Provisional format: UTF-8 `.csv`, required `email`, optional `full_name` / `sis_user_id`, up to 1 MiB and 1,000 students. No partial imports or automatic removals. The user authorized mocks; Rahil has **not** agreed to this format/payload. The typed adapter targets `POST /UploadStudentList` but the preview intercepts it in memory, never sending HTTP or accessing Supabase. Real `PUT /UpdateStudentList` add/remove behavior and Builder integration remain separate gates.

Built mock review artifact:

```sh
VIVA_EXAM_SETTINGS_PREVIEW=true VIVA_STUDENT_LIST_PREVIEW=true npm run build
node scripts/check-settings-preview-build.mjs preview
node scripts/check-student-list-preview-build.mjs preview
npm run preview
```

Open **http://localhost:4173/previews/student-list/**. Hosted [PR #22](https://github.com/Ulrixon/VIVA/pull/22) reviewer preview: **https://pr-22.viva-dev.pages.dev/previews/student-list/** (verified 2026-10-14 with synthetic desktop/mobile browser flows). Ordinary production builds exclude both demos/sample data; Pages CI enables them for PR artifacts only. No login or real backend/database calls in the student-list demo; do not upload real student data. See the [full contract and manual test handoff](../docs/api/student-list-upload.md).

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
| `npm test` | Run Vitest, including role guards, PDF upload, settings, student CSV/API mocks, roster preservation and preview tests |
| `scripts/check-deploy-config.sh [--deploy]` | Check the Cloudflare token, Pages project, API and Supabase values used by the deploy workflow; `--deploy` also uploads a preview to branch `pipeline-test` |

## Layout

- `src/main.tsx` — entry point; wraps the app in React Router's `BrowserRouter`
- `src/App.tsx` — root component: session handling and the route table
- `src/components/AppShell.tsx` — shared dashboard layout
- `src/components/RequireRole.tsx` — route guard that shows its nested routes only to one role
- `src/lib/roles.ts` — account roles and each role's home path
- `src/components/StudentListUpload.tsx` — reusable student CSV selection/preview/confirmation section; current roster stays parent-owned, provisional mock contract
- `src/lib/studentListCsv.ts`, `studentListApi.ts`, `studentListTypes.ts`, `studentListUploadState.ts` — bounded provisional parsing, authenticated/injectable POST adapter, types and defensive roster-preservation checks
- `previews/student-list/` and `src/preview/StudentListUploadPreview.tsx` — synthetic CSV samples and mock-only setup review entry; excluded from normal production
- `src/pages/StudentHome.tsx`, `InstructorHome.tsx`, `AdminHome.tsx` — placeholder home pages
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
