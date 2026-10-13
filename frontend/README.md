# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. Reviewed `main` pushes are built and uploaded to [viva-dev.pages.dev](https://viva-dev.pages.dev) by the committed [Pages deployment workflow](../.github/workflows/deploy-frontend.yml). See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) for deployment details.

Status on this branch: app shell, Supabase email/password login, role-based routes (task 4.6), and task 6.3's reusable PDF attachment control. Signed-out users see the login page at any URL; signed-in users are sent to their role's home page, which is still a placeholder. Exam Builder integration remains pending. Vitest and deployment workflows exist; signup, password reset, and exam CRUD are not implemented on this branch.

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

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload |
| `npm run build` | Type-check (`tsc -b`) and build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Lint with oxlint |
| `npm test` | Run Vitest |
| `scripts/check-deploy-config.sh [--deploy]` | Check the Cloudflare token, Pages project, API and Supabase values used by the deploy workflow; `--deploy` also uploads a preview to branch `pipeline-test` |

## Layout

- `src/main.tsx` — entry point; wraps the app in React Router's `BrowserRouter`
- `src/App.tsx` — root component: session handling and the route table
- `src/components/AppShell.tsx` — shared dashboard layout
- `src/components/RequireRole.tsx` — route guard that shows its nested routes only to one role
- `src/lib/roles.ts` — account roles and each role's home path
- `src/pages/StudentHome.tsx`, `InstructorHome.tsx`, `AdminHome.tsx` — placeholder home pages
- `src/components/ExamDocumentUpload.tsx` — task 6.3's reusable, authenticated PDF attachment control for an already saved exam; not mounted until Exam Builder integration is available
- `src/lib/examDocuments.ts` — safe PDF upload requests and client validation; no R2 or backend database credentials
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

Run `npm test`, `npm run lint`, and `npm run build` with Node 22+ to verify the component. Builder integration, attachment listing/download, and the hosted synthetic-upload acceptance check remain pending; this branch does not invent an Exam Builder or create sample hosted exams/accounts.

Verification follow-up (2026-10-12): `npm audit` reports three advisories in the existing Vitest development dependency tree (two critical, one moderate). This task does not upgrade the shared test framework or change the frontend lockfile. Review the proposed Vitest major-version upgrade separately; do not expose a development/test server publicly.
