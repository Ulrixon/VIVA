# Backend

This folder holds the VIVA API: a FastAPI app running on Cloudflare Python Workers. It will own authorization checks, exam and submission workflows, upload finalization, and grading/audit validation.

Status: scaffold. The only route is `GET /health`, which returns `{"status": "ok", "version": "<build version>"}`. Unknown routes return FastAPI's JSON 404.

The proposed upload contract (`/UploadUrl`, recommended as `POST` pending team confirmation, and upload completion under the working name `POST /UploadMedia`) is in [docs/api/upload-contract.md](../docs/api/upload-contract.md).

## Layout

- `src/app.py` – the FastAPI app. It has no Workers imports, so tests can load it with plain Python.
- `src/entry.py` – the Workers entry point that wraps the app as an ASGI handler.
- `wrangler.jsonc` – Worker configuration. It deploys to the existing `viva-dev-api` Worker.
- `tests/` – pytest tests.

## Prerequisites

- [uv](https://docs.astral.sh/uv/) and Python 3.13 (`uv python install 3.13`)
- Node.js 22 or newer (Wrangler runs through `npx`)
- `npx wrangler login` with access to the VIVA Cloudflare account (deploy only)

## Commands

Run these from `backend/`:

```sh
uv sync                    # install dependencies
uv run pytest              # run tests
uv run pywrangler dev      # local Worker on http://localhost:8787
uv run pywrangler deploy --var BUILD_VERSION:$(git rev-parse --short HEAD)
```

`BUILD_VERSION` defaults to `dev`. Deploys set it to the commit SHA, so commit before deploying.
