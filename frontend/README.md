# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. The current shell was manually deployed to [viva-dev.pages.dev](https://viva-dev.pages.dev) on 2026-09-29; future releases are planned through GitHub Actions Direct Upload. See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) on `feat/cloud-infra` for deployment details.

Status: app shell (left navigation, top bar, main content area) and a login page using Supabase Auth email and password. Signed-out users see the login page; signed-in users see the shell with their email, role, and a Sign out button. There is no routing, role-based navigation, sign-up, password reset, tests, or deployment workflow yet. The public URL still serves the earlier shell, without the login page.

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
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase dashboard → VIVA → **Project Settings → API Keys** → Publishable key (`sb_publishable_...`) |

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
| `scripts/check-deploy-config.sh [--deploy]` | Check the Cloudflare token, Pages project, API and Supabase values used by the deploy workflow; `--deploy` also uploads a preview to branch `pipeline-test` |

## Layout

- `src/main.tsx` — entry point
- `src/App.tsx` — root component
- `src/components/AppShell.tsx` — shared dashboard layout
- `src/pages/LoginPage.tsx` — email and password sign-in form
- `src/lib/supabase.ts` — the shared Supabase client, configured from `.env.local`
- `src/lib/authErrors.ts` — maps Supabase Auth errors to user-facing messages
- `src/index.css` — Tailwind entry (`@import "tailwindcss"`)
