# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. The current shell was manually deployed to [viva-dev.pages.dev](https://viva-dev.pages.dev) on 2026-09-29; future releases are planned through GitHub Actions Direct Upload. See the [infrastructure handoff](../infra/terraform/README.md#deployment-and-cicd-handoff) on `feat/cloud-infra` for deployment details.

Status: empty app shell only (left navigation, top bar, and main content area). There are no feature pages, routing, API calls, authentication, tests, or deployment workflow yet. The public URL proves static hosting, not a working VIVA service.

## Prerequisites

- Node.js 20.19+ or 22.12+ (required by Vite 8)
- npm

## Getting started

From this folder:

```bash
npm ci
npm run dev
```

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
- `src/index.css` — Tailwind entry (`@import "tailwindcss"`)
