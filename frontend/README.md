# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. Reviewed `main` pushes are built and uploaded to [viva-dev.pages.dev](https://viva-dev.pages.dev) by the committed [Pages deployment workflow](../.github/workflows/deploy-frontend.yml). See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) for deployment details.

Repository status (2026-10-13): app shell and Supabase email/password login, with test/deployment workflows on `main`. [PR #19](https://github.com/Ulrixon/VIVA/pull/19) merged task 6.3's reusable PDF attachment control into `main` (`a73bffd`); this branch includes those changes. Signed-out users see the login page; signed-in users see their email, role, and Sign out. Signup, password reset, role-based navigation, and a full exam CRUD/Builder workflow are not implemented here.

Open [PR #20](https://github.com/Ulrixon/VIVA/pull/20), `feat/exam-settings-panel`, adds task 6.7's controlled settings panel, proposed saved-exam API adapter, and mock-only manual review preview. **Neither the upload control nor settings panel is mounted in the application shell**: Wei-Ju's Exam Builder and Anil's shared save contract remain pending. The review preview is not a deployed Builder or proof of hosted settings/upload acceptance. See the [settings integration handoff](../docs/api/exam-settings-contract.md) and [upload integration handoff](../docs/api/exam-document-upload.md).

## Prerequisites

- Node.js 22.12+ (Vite and the locked Supabase client must both be supported)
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
| `npm test` | Run Vitest, including PDF upload, settings dates, controlled state, API adapter, and mock preview tests |
| `scripts/check-deploy-config.sh [--deploy]` | Check the Cloudflare token, Pages project, API and Supabase values used by the deploy workflow; `--deploy` also uploads a preview to branch `pipeline-test` |

## Layout

- `src/main.tsx` — entry point
- `src/App.tsx` — root component
- `src/components/AppShell.tsx` — shared dashboard layout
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

## Exam document attachment control (task 6.3)

See [the integration/API handoff](../docs/api/exam-document-upload.md). Mount `ExamDocumentUpload` inside the future Exam Builder only after saving the exam; pass its BIGINT ID as a decimal string, use `key={exam.id}`, and update the Builder's attachment list in `onUploaded`. `VITE_API_BASE_URL` points at the backend. The component sends the PDF to the authenticated backend route, not to R2 directly, and never receives storage credentials. Client checks give early feedback; server permission/type/actual-size checks are authoritative.

Run `npm test`, `npm run lint`, and `npm run build` with Node 22+ to verify the component. Builder integration, attachment listing/download, and the hosted synthetic-upload acceptance check remain pending; this branch does not invent an Exam Builder or create sample hosted exams/accounts.

Verification follow-up (2026-10-12): `npm audit` reports three advisories in the existing Vitest development dependency tree (two critical, one moderate). This task does not upgrade the shared test framework or change the frontend lockfile. Review the proposed Vitest major-version upgrade separately; do not expose a development/test server publicly.
