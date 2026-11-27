# Dev API CPU-limit outage: pin httpx (2026-11-26)

## Facts
- After the #102 merge (14:07 EST, 2026-11-26), viva-dev-api deployed version `d5d84dd` and polling requests failed with `raise_cpu_limit_exceeded` (trace through anyio `_timeout` -> `call_later`). Requests took over 30 s.
- A Cloudflare rollback to the build of `d2018b3` (#94, deployed 10:02 EST) stopped the errors.
- The only backend source difference between `d2018b3` and `d5d84dd` is the Canvas column-name change in `grade_export.py`, which runs only on `GET /ExportGrades`.
- `pywrangler deploy` runs `pywrangler sync`, which installs `pyproject.toml` dependencies from PyPI and ignores `uv.lock`. CI tests use `uv.lock` (httpx 0.28.1), so they did not see the deployed versions.
- httpx 0.29.0 was published 2026-11-26 15:58 UTC (10:58 EST), between the two deploys. A scratch `pywrangler sync` before the pin bundled httpx 0.29.0; the other packages (fastapi 0.165.0, starlette 1.10.0, anyio 4.16.0, pydantic 2.14.4) were already out before the good deploy.
- Not verified directly: that httpx 0.29.0 itself causes the CPU limit (inferred from timing, the trace, and the rollback).

## Change (uncommitted, for the user to commit)
- `backend/pyproject.toml`: `fastapi==0.165.0`, `httpx==0.28.1`, with a comment why. `uv lock` moved fastapi 0.142.2 -> 0.165.0 so tests match the deployed build.
- Verified: backend `uv run pytest` 1864 passed; scratch `pywrangler sync` bundles httpx 0.28.1, fastapi 0.165.0, pypdf 6.21.4.

## Recommendations
- Merge the pin before any other backend change; every backend merge auto-deploys.
- After deploy, check `/health` reports the new version and Observability shows no `exceededCpu`.
- Transitive packages (starlette, anyio, pydantic, httpcore) still float in the deployed bundle; consider pinning them or generating requirements from `uv.lock`.
