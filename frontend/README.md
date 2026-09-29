# Frontend

The VIVA web application: React 19, TypeScript, Vite, and Tailwind CSS v4. It is planned to deploy to Cloudflare Pages through GitHub Actions Direct Upload.

Status: empty app shell only (left navigation, top bar, and main content area). There are no pages, routing, API calls, authentication, tests, or deployment workflow yet.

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

## Layout

- `src/main.tsx` — entry point
- `src/App.tsx` — root component
- `src/components/AppShell.tsx` — shared dashboard layout
- `src/index.css` — Tailwind entry (`@import "tailwindcss"`)
