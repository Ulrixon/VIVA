# Task 4.5: Backend auth middleware (design)

Date: 2026-10-10. Sprint 1 task 4.5: "Backend auth middleware: verify the token, read the role, reject bad requests."

## Sources

- `docs/Roles and Permissions.pdf` (merged in PR #7), §3, §6.1, §6.6, §7.
- `database/viva_schema.sql`: `users.role` mirrors `app_metadata.role`; new accounts start as `student`.
- Supabase project `mrfgptvywxcdxqyczxwh`: tokens are signed with ES256 (public JWKS checked 2026-10-10; dashboard shows ECC P-256 as the current key).
- Publishable key and project URL: already committed in `frontend/.env.example` on `feat/login-page` (Wei-Ju Li); the dashboard value was confirmed current on 2026-10-10.

## Scope

In scope: steps 1 and 2 of the spec's request check (§3).

1. Logged in: token present, valid, unexpired, account active. Otherwise 401.
2. Account role: `app_metadata.role` from the verified user. Empty means `student` (§6.1). Wrong role returns 403.

Out of scope: step 3 (course role) and step 4 (assignment or ownership). Both need database reads and resource endpoints that do not exist yet.

## Design

New module `backend/src/auth.py` with two FastAPI dependencies. Routes opt in; `/health` stays public.

- `current_user(request) -> CurrentUser` (`id`, `email`, `role`):
  - Reads `Authorization: Bearer <token>`. Missing or malformed: 401.
  - Calls `GET {SUPABASE_URL}/auth/v1/user` with headers `apikey: SUPABASE_PUBLISHABLE_KEY` and `Authorization: Bearer <token>` through `httpx`. Supabase Auth checks the signature, expiry, and that the session still exists.
  - Supabase 401 or 403: 401. Deactivation (§6.6) signs the user out of all sessions, so an old token is rejected here (§7 case 13).
  - `banned_until` in the future: 401.
  - Network error, timeout, or any other non-200 status: 503. The request is still rejected; 503 tells the client to retry instead of logging out.
  - Role: `app_metadata.role`, or `student` when empty. `user_metadata` is never read, so a self-set role is ignored (§7 case 2).
- `require_account_role(*roles)` returns a dependency that runs `current_user` and returns 403 unless the role is in `roles`.
- 401 responses include `WWW-Authenticate: Bearer`.

Configuration: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `backend/wrangler.jsonc` `vars`, read from `request.scope["env"]` like `BUILD_VERSION`. Both values are public. No new secrets. Missing configuration fails closed with 500.

`httpx` moves from dev to runtime dependencies.

## Testing

pytest with a test-only FastAPI app, an ASGI wrapper that sets `scope["env"]`, and `httpx.MockTransport` in place of Supabase:

- No header, or not `Bearer`: 401 (§7 case 12).
- Supabase 401 (invalid, expired, or signed-out token): 401 (cases 12, 13).
- Future `banned_until`: 401.
- Supabase 500 or a connection error: 503.
- Valid user with empty `app_metadata`: role `student`.
- `user_metadata.role = instructor` with empty `app_metadata`: instructor-only route returns 403 (case 2).
- Student on an admin-only route: 403 (case 9 pattern). Admin: 200.
- Unknown role value: 403 on a route that does not list it.
- The outgoing request uses the configured URL, `apikey`, and bearer token.
- `/health` still returns 200 without a token.

Runtime check: `pywrangler dev` locally with a temporary, uncommitted protected route. A fake token must return 401 via the real Supabase call, which shows that `httpx` works inside the Workers runtime. No deployment.

## Rulings (implementation choices)

- Ask Supabase Auth per request instead of verifying the JWT locally. Local verification alone would let a deactivated user's token work until it expires (§7 case 13). Cost: one network call per protected request.
- FastAPI dependencies instead of global ASGI middleware, so each route declares its own role.
- Supabase unreachable: 503, not 401.
- An unrecognized role value passes only a route that lists it.

## Open decisions

- Should the backend also read `users.is_active` on each request? Options: rely on §6.6 ban plus sign-out, or add a database lookup once a backend database client exists. Interim: rely on §6.6.
- `GET /Me` is marked proposed in the spec; it is not added here.

## Dependencies

- Backend database client for steps 3–4 and any `users.is_active` read. No Sprint 1 task owns it.

## Unverified

- Access-token expiry is assumed to be the Supabase default of 3600 s; the spec's one-hour role-change window (§6.3) relies on it. This design does not depend on the value.
- Merging backend changes to `main` triggers `backend-deploy.yml`, which deploys to `viva-dev-api`.
- The 503 mapping for network errors and the 5 s timeout were exercised only on CPython with httpx `MockTransport`; the local `pywrangler dev` check observed only the 401 path, so error/timeout behavior inside the Workers (Pyodide fetch-based) runtime is unverified until a deployed route exists.
