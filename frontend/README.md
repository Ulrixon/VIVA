# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. Its Pages project is [viva-dev.pages.dev](https://viva-dev.pages.dev); deployment uses GitHub Actions Direct Upload. See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) for service connection details. A local feature branch is not evidence of a hosted release.

Repository status (2026-10-12): app shell and Supabase login, with test/deployment workflows on `main`. On `feat/exam-settings-panel`, task 6.7 adds a reusable controlled panel and proposed saved-exam API adapter; it is **not mounted in the shell**, since Wei-Ju's Exam Builder and Anil's shared save contract are not available yet. This branch does not deploy or verify hosted settings. See the [settings integration handoff](../docs/api/exam-settings-contract.md).

## Prerequisites

- Node.js 20.19+ or 22.12+ (required by Vite 8)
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
| `npm test` | Run Vitest tests, including settings dates, controlled state, and API adapter tests on this branch |
| `scripts/check-deploy-config.sh [--deploy]` | Check the Cloudflare token, Pages project, API and Supabase values used by the deploy workflow; `--deploy` also uploads a preview to branch `pipeline-test` |

## Layout

- `src/main.tsx` — entry point
- `src/App.tsx` — root component
- `src/components/AppShell.tsx` — shared dashboard layout
- `src/components/ExamSettingsPanel.tsx` — controlled due-date, publish, and multi-grader fields for the Builder; parent owns all loading/saving/state
- `src/lib/examSettings.ts` — shared settings types and local-time/UTC payload helpers
- `src/lib/examSettingsApi.ts` — proposed saved-exam settings/graders adapter; pass an API origin and the current session access token, never a storage/database secret
- `src/pages/LoginPage.tsx` — email and password sign-in form
- `src/lib/supabase.ts` — the shared Supabase client, configured from `.env.local`
- `src/lib/authErrors.ts` — maps Supabase Auth errors to user-facing messages
- `src/index.css` — Tailwind entry (`@import "tailwindcss"`)
