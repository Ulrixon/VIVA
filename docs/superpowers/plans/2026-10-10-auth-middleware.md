# Task 4.5 Auth Middleware Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** FastAPI dependencies that authenticate a request via Supabase Auth and enforce the account role.

**Architecture:** `backend/src/auth.py` exposes `current_user` (calls `GET {SUPABASE_URL}/auth/v1/user` with the caller's bearer token) and `require_account_role(*roles)`. Routes opt in with `Depends`; `/health` stays public. Config comes from Worker `vars` in `request.scope["env"]`.

**Tech Stack:** Python 3.13, FastAPI, httpx, Cloudflare Python Workers (pywrangler), pytest, uv.

**Spec:** `docs/superpowers/specs/2026-10-10-auth-middleware-design.md`

## Global Constraints

- All commands run from `backend/`.
- Only new runtime dependency: `httpx` (moved from the dev group). `uv sync --locked` must pass with the updated `uv.lock`.
- Config names: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`. Values: `https://mrfgptvywxcdxqyczxwh.supabase.co` and the publishable key from `frontend/.env.example` on `origin/feat/login-page` (ends `gSn1uB`). No secrets.
- Role comes only from `app_metadata.role`; empty or missing means `student`. Never read `user_metadata`.
- Status codes: 401 (with `WWW-Authenticate: Bearer`) for missing/invalid/expired/signed-out/banned; 403 wrong role; 503 Supabase unreachable or unexpected response; 500 missing config.
- Do not push, open a PR, run `scripts/deploy.sh`, or run `scripts/pre-pr-check.sh` without explicit authorization. Merging to `main` auto-deploys `viva-dev-api`.

## Review Focus

1. Lowercase scheme `bearer <token>`: accepted (auth schemes are case-insensitive). Test in Task 1.
2. `Bearer ` with an empty token: 401 without calling Supabase. Test in Task 1.
3. Supabase 200 with a non-JSON body or no `id`: 503, not a 500 crash. Test in Task 1.
4. `banned_until` in the past: allowed (200). Test in Task 1.
5. Supabase 429 (rate limit): 503, not 401, so the client does not log out. Test in Task 1.

---

### Task 1: `current_user` dependency

**Files:**
- Create: `backend/src/auth.py`
- Create: `backend/tests/test_auth.py`
- Modify: `backend/pyproject.toml`, `backend/uv.lock` (via `uv`), `backend/wrangler.jsonc` (`vars`)

**Interfaces:**
- Produces:
  - `@dataclass(frozen=True) class CurrentUser: id: str; email: str | None; role: str`
  - `async def current_user(request: Request) -> CurrentUser`
  - `auth.py` imports `from httpx import AsyncClient, HTTPError` at module level so tests patch `auth.AsyncClient` only.

- [ ] **Step 1: Move httpx to runtime deps**

Run: `uv remove --dev httpx && uv add httpx`
Expected: `httpx` under `[project] dependencies`, not in `dev`; `uv.lock` updated.

- [ ] **Step 2: Add vars to `wrangler.jsonc`**

Add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` next to `BUILD_VERSION` with the values from Global Constraints and a one-line comment that both are public.

- [ ] **Step 3: Write the failing tests in `tests/test_auth.py`**

Harness (test-only):
- `ENV = SimpleNamespace(SUPABASE_URL="https://example.supabase.co", SUPABASE_PUBLISHABLE_KEY="sb_publishable_test")`
- A `FastAPI()` test app with `GET /me` returning `asdict(Depends(current_user))`, wrapped by an ASGI function that sets `scope["env"] = ENV`; `client = TestClient(wrapper)`.
- Fixture `supabase(monkeypatch)` returning a mutable holder: tests set `holder.response` (an `httpx.Response`) or `holder.error` (an exception), and the fake records `holder.requests`. It patches `auth.AsyncClient` with `functools.partial(httpx.AsyncClient, transport=httpx.MockTransport(handler))`.
- Helper `user(**app_metadata)` → `{"id": "u1", "email": "s@vt.edu", "app_metadata": app_metadata, "user_metadata": {}}`.

Tests and assertions:
- `test_missing_header_401`: no header → 401, `www-authenticate == "Bearer"`, `supabase.requests == []`.
- `test_non_bearer_scheme_401`: `Authorization: Basic abc` → 401, no Supabase call.
- `test_empty_bearer_token_401`: `Authorization: Bearer ` → 401, no Supabase call.
- `test_lowercase_bearer_accepted`: `bearer tok` with Supabase 200 `user()` → 200.
- `test_forwards_token_and_key`: one request to `https://example.supabase.co/auth/v1/user`, headers `apikey == "sb_publishable_test"`, `authorization == "Bearer tok"`.
- `test_supabase_rejects_token_401` parametrized over Supabase 401 and 403 → 401 with `www-authenticate`.
- `test_banned_user_401`: `banned_until` = now + 1 day (ISO, `Z` suffix) → 401.
- `test_past_ban_allowed`: `banned_until` = now − 1 day → 200.
- `test_supabase_unavailable_503` parametrized over Supabase 500, 429, and `holder.error = httpx.ConnectError("down")` → 503.
- `test_malformed_supabase_body_503` parametrized over 200 with body `"not json"` and 200 with `{"email": "x"}` (no `id`) → 503.
- `test_empty_app_metadata_is_student`: 200, body `{"id": "u1", "email": "s@vt.edu", "role": "student"}`.
- `test_user_metadata_role_ignored`: `user_metadata={"role": "instructor"}`, empty `app_metadata` → role `student` (§7 case 2).
- `test_app_metadata_role_read`: `app_metadata={"role": "admin"}` → role `admin`.
- `test_missing_config_500`: client over the test app with no env wrapper and `raise_server_exceptions=False` → 500, no Supabase call.

- [ ] **Step 4: Run tests to verify they fail**

Run: `uv run pytest tests/test_auth.py -v`
Expected: collection error, `ModuleNotFoundError: No module named 'auth'`.

- [ ] **Step 5: Implement `current_user` and `CurrentUser` in `src/auth.py`**

- Header parse: `scheme, _, token = header.partition(" ")`; 401 unless `scheme.lower() == "bearer"` and `token.strip()`.
- Config: `getattr(request.scope.get("env"), name, None)`; raise `RuntimeError` if either is missing (FastAPI turns it into 500).
- `async with AsyncClient(timeout=5) as client:` GET; `HTTPError` → 503.
- 401/403 → 401; any other non-200 → 503; JSON decode error or missing `id` → 503.
- `banned_until`: parse with `datetime.fromisoformat`; future → 401.
- Role: `(data.get("app_metadata") or {}).get("role") or "student"`.

- [ ] **Step 6: Run all backend tests**

Run: `uv run pytest -v`
Expected: all `test_auth.py` tests and both `test_health.py` tests PASS.

- [ ] **Step 7: Commit**

```bash
git add pyproject.toml uv.lock wrangler.jsonc src/auth.py tests/test_auth.py
git commit -m "Add Supabase token verification dependency (task 4.5)"
```

### Task 2: `require_account_role` dependency

**Files:**
- Modify: `backend/src/auth.py`
- Modify: `backend/tests/test_auth.py`

**Interfaces:**
- Consumes: `current_user`, `CurrentUser`, the Task 1 test harness and `supabase` fixture.
- Produces: `def require_account_role(*roles: str) -> Callable[..., Awaitable[CurrentUser]]` — returns an async dependency that depends on `current_user` and raises 403 unless `user.role in roles`.

- [ ] **Step 1: Write the failing tests**

Add `GET /admin-only` (`Depends(require_account_role("admin"))`) and `GET /instructor-only` (`require_account_role("instructor")`) to the test app.

- `test_student_on_admin_route_403`: empty `app_metadata` → 403 (§7 case 9 pattern).
- `test_admin_on_admin_route_200`: `role="admin"` → 200.
- `test_self_set_role_cannot_reach_instructor_route`: `user_metadata={"role": "instructor"}` → 403 (§7 case 2).
- `test_unknown_role_403`: `role="ta"` on `/admin-only` → 403.
- `test_role_route_still_401_without_token`: no header on `/admin-only` → 401, not 403.

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run pytest tests/test_auth.py -v`
Expected: ImportError for `require_account_role`.

- [ ] **Step 3: Implement `require_account_role` in `src/auth.py`**

- [ ] **Step 4: Run all backend tests**

Run: `uv run pytest -v`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/auth.py tests/test_auth.py
git commit -m "Add account role check dependency (task 4.5)"
```

### Task 3: Workers runtime check, docs, and memory bank

**Files:**
- Create: `backend/acceptance/task-4.5.sh`
- Modify: `backend/README.md` (Status line and Layout list)
- Modify: `memory-bank/active-context.md`, `memory-bank/progress.md`, `memory-bank/decisions-and-open-questions.md`

**Interfaces:**
- Consumes: `current_user` from Task 1.

- [ ] **Step 1: Temporary protected route (not committed)**

Add to `src/app.py`: `GET /_authcheck` with `Depends(current_user)` returning `{"ok": True}`.

- [ ] **Step 2: Run the local Worker**

Run (background): `uv run pywrangler dev`
Expected: ready on `http://localhost:8787`.

- [ ] **Step 3: Probe it**

Run: `curl -s -o /dev/null -w '%{http_code}\n' localhost:8787/_authcheck` → `401`
Run: `curl -s -o /dev/null -w '%{http_code}\n' -H 'Authorization: Bearer not-a-real-token' localhost:8787/_authcheck` → `401` (from the real Supabase call; `503` means httpx or outbound fetch failed in the Workers runtime — stop and debug).
Run: `curl -s localhost:8787/health` → `{"status":"ok",...}`

- [ ] **Step 4: Remove the temporary route and stop the dev server**

Run: `git checkout src/app.py && git status --short src/app.py`
Expected: no output.

- [ ] **Step 5: Acceptance script and README**

`acceptance/task-4.5.sh`, in the format of `acceptance/task-1.7.sh`: one `expect GET /health 200 '.status == "ok"' "Public /health still needs no token"`, with a comment that `expect()` cannot send headers and no deployed route uses auth yet, so the auth cases are covered by pytest.
README: Status says auth dependencies exist with no protected routes yet; Layout lists `src/auth.py`; Commands/config mention the two public vars.

- [ ] **Step 6: Memory bank**

Update dated (2026-10-10) entries: task 4.5 implemented on `feat/auth-middleware`, tests and local Workers check results, not pushed/deployed. In `decisions-and-open-questions.md`, cite the spec for the rulings and list its open decisions and dependency. Also correct stale facts verified this session: schema (PR #7), backend deploy (PR #8) and pytest CI (PR #9) are on `main`. No secrets; the publishable key value stays out of the memory bank.

- [ ] **Step 7: Full test run and commit**

Run: `uv run pytest -v` → all PASS.

```bash
git add acceptance/task-4.5.sh README.md ../memory-bank
git commit -m "Document task 4.5 auth dependencies"
```

### Task 4 (gated): push, deploy check, PR

Only after explicit authorization for each: push `feat/auth-middleware`; run `scripts/deploy.sh` and `scripts/pre-pr-check.sh 4.5` against the shared `viva-dev-api`; open the PR with the check report. Report CI only from a completed run for the pushed HEAD SHA.
