# Task 9.1 R2 Upload Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the private R2 buckets ready for direct browser uploads: CORS rules, a Worker binding for recordings, S3 credentials as Worker secrets, and a proven presigner (contract item V1).

**Architecture:** CORS is declared in the existing Terraform config next to the buckets. The Worker gets a `RECORDINGS_BUCKET` binding (task 9.4 uses it to verify uploads with `head()`). A standard-library SigV4 presigner lives in `backend/src/storage/presign.py`, so task 9.3 reuses it instead of a throwaway spike. A committed check script proves it against live R2.

**Tech Stack:** Terraform `cloudflare/cloudflare ~> 5.24.0`, Wrangler 4, FastAPI on Python Workers, Python stdlib (`hmac`, `hashlib`, `urllib`), pytest.

**Spec:** `docs/api/upload-contract.md` (sections 7, 9, 11 and 12 V1). Sprint 2 sheet item 9.1: "Create the R2 bucket, CORS rules, and Worker binding". The demo is: show the bucket, the CORS settings, and the binding.

## Facts checked 2026-10-25

- Both buckets exist and are in Terraform (`infra/terraform/main.tf:9-29`). `wrangler r2 bucket cors list` returns `10059 The CORS configuration does not exist` for both.
- Terraform state exists only in Cheng-Shun Chuang's local checkout (infra README). There is no state here and no `terraform` binary. CI runs `fmt` and `validate`.
- `cloudflare_r2_bucket_cors` (provider 5.24) takes `account_id`, `bucket_name`, and `rules[] { id, allowed { methods, origins, headers }, expose_headers, max_age_seconds }`. It has no import, which is fine because no CORS rule exists yet.
- R2 docs: an origin may contain one `*` (`https://*.viva-dev.pages.dev` matches previews). Ports need explicit entries. Expired presigned URLs return `403 ExpiredRequest` **without CORS headers**, so the browser sees a network error, not a 403.
- `.dev.vars` is Git-ignored and `.dev.vars.example` is allowed (root `.gitignore:194-197`).

## Global Constraints

- No `backend/scripts/deploy.sh`, `wrangler secret put` (which deploys a new version), `wrangler r2 bucket cors set`, or other write to the shared account without Rahil's explicit go-ahead at that step.
- Terraform `apply` is run only by the state owner (Cheng-Shun Chuang). Never from this checkout.
- Never print, commit, or paste the R2 secret. Read it only from `backend/.dev.vars` or Worker secrets.
- The live check writes only under the key prefix `spike/` with synthetic content and deletes what it writes.
- Commits list Rahil only. Docs and memory-bank changes ship in this feature PR. Memory-bank edits need Rahil's approval first.

## Decisions

- Ruling: allowed origins are `https://viva-dev.pages.dev`, `https://*.viva-dev.pages.dev` (PR previews), and `http://localhost:5173` (Vite dev). These buckets are development-only. Revisit for production.
- Ruling: CORS allows `PUT` only, with header `Content-Type`, exposes `ETag`, and sets `max_age_seconds = 3600`. Viewing links are plain `GET` navigations and need no CORS. `Content-Length` is set by the browser, so it is not listed.
- Ruling: CORS goes on both buckets, per contract section 11. Reports are uploaded directly too (`kind: report`).
- Ruling: no new binding for reports. `EXAM_DOCUMENTS_BUCKET` already points at `viva-dev-reports`. Task 9.4 decides whether to rename or reuse it.
- Ruling: secret names are `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. The non-secret `R2_ACCOUNT_ID` is a Wrangler var.
- Dependency: Terraform apply of the CORS resources — Cheng-Shun Chuang (state owner).
- Dependency: an R2 API token (Object Read & Write, scoped to `viva-dev-recordings` and `viva-dev-reports`) — someone with token-creation rights on account `9e218d…`, likely Cheng-Shun. Rahil's Wrangler OAuth has `account (read)` and `workers (write)` only.

## Review Focus

1. Expired link: R2 sends no CORS headers, so browser `fetch` throws instead of returning 403. The contract must tell 9.3 clients to treat a failed `PUT` after `expiresAt` as expired. (Task 3 doc step; live check `expired`.)
2. Wrong file size: a `PUT` whose body length differs from the signed `Content-Length` must be rejected. (Task 3 live check `length_mismatch`.)
3. Odd object keys (spaces, `+`, non-ASCII) must be percent-encoded exactly once, or R2 returns `SignatureDoesNotMatch`. (Task 2 test `test_key_encoded_once`.)
4. Disallowed origin: a preflight from `https://evil.example` must get no `Access-Control-Allow-Origin`. (Task 3 live check `foreign_origin`.)
5. Pyodide runtime: `hmac` and `hashlib` are in Pyodide's stdlib, but the signer is only exercised under CPython here. Task 9.3 must call it from `pywrangler dev` before release. (Recorded in contract V1.)

---

### Task 1: CORS rules in Terraform

**Files:**
- Modify: `infra/terraform/main.tf` (after the `reports` bucket, lines 20-29; update the comment at lines 7-8)
- Modify: `infra/terraform/README.md` (resource table row for R2; add "CORS pending apply")

**Interfaces:**
- Produces: CORS on `viva-dev-recordings` and `viva-dev-reports` once applied. Tasks 2 and 3 rely on it only for the live check.

- [ ] **Step 1: Add `locals.upload_cors_origins` and one `cloudflare_r2_bucket_cors.upload` resource with `for_each` over both buckets (review follow-up; the plan first said two resources)**

Each uses `account_id = var.cloudflare_account_id` and `bucket_name = cloudflare_r2_bucket.<x>.name`, with one rule: `id = "browser-upload"`, `allowed = { methods = ["PUT"], origins = local.upload_cors_origins, headers = ["Content-Type"] }`, `expose_headers = ["ETag"]`, `max_age_seconds = 3600`. Replace the "Signed upload URLs and restrictive CORS belong in the later app/deploy slice" comment with one line naming task 9.1.

- [ ] **Step 2: Validate**

Run `terraform fmt -check && terraform validate`. Locally use `docker run --rm -v "$PWD/infra/terraform:/w" -w /w hashicorp/terraform:1.16.4 init -backend=false` then `... validate`. If Docker isn't available, rely on the CI job.
Expected: `Success! The configuration is valid.`

- [ ] **Step 3: Update the infra README R2 row** to say CORS is declared for browser `PUT` from the three origins, and is applied only after the state owner's apply. Name the apply date once it happens.

- [ ] **Step 4: Commit**

```bash
git add infra/terraform/main.tf infra/terraform/README.md
git commit -m "infra: declare R2 browser-upload CORS rules (task 9.1)"
```

- [ ] **Step 5: Hand off the apply.** Ask Cheng-Shun to run `node run.mjs plan` and confirm it shows exactly 2 to add, 0 to change, and 0 to destroy, then apply. After that, Rahil runs `npx wrangler r2 bucket cors list viva-dev-recordings` (read-only).
Expected: the `browser-upload` rule with the three origins.

### Task 2: SigV4 presigner

**Files:**
- Create: `backend/src/storage/presign.py`
- Test: `backend/tests/test_presign.py`

**Interfaces:**
- Produces (used by Task 3 and task 9.3):
  - `r2_object_url(account_id: str, bucket: str, key: str) -> str` returns `https://{account_id}.r2.cloudflarestorage.com/{bucket}/{encoded key}` (path style; the key is encoded with `quote(key, safe="/-_.~")`).
  - `presign_url(method: str, url: str, *, access_key_id: str, secret_access_key: str, expires_in: int, now: datetime, region: str = "auto", signed_headers: Mapping[str, str] | None = None) -> str` returns the URL with `X-Amz-Algorithm=AWS4-HMAC-SHA256`, `X-Amz-Credential`, `X-Amz-Date`, `X-Amz-Expires`, `X-Amz-SignedHeaders` (always includes `host`, lowercased and sorted), and `X-Amz-Signature`. Service is `s3` and the payload hash is `UNSIGNED-PAYLOAD`. Raises `ValueError` unless `1 <= expires_in <= 604800`.

- [ ] **Step 1: Write the failing tests**

```python
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit
import pytest
from storage.presign import presign_url, r2_object_url

AWS_KEY = "AKIAIOSFODNN7EXAMPLE"
AWS_SECRET = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
NOW = datetime(2013, 5, 24, tzinfo=timezone.utc)

def query(url):
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}

def test_matches_aws_documented_example():
    # AWS S3 "Authenticating Requests: Using Query Parameters" example.
    url = presign_url("GET", "https://examplebucket.s3.amazonaws.com/test.txt",
                      access_key_id=AWS_KEY, secret_access_key=AWS_SECRET,
                      expires_in=86400, now=NOW, region="us-east-1")
    q = query(url)
    assert q["X-Amz-Signature"] == "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
    assert q["X-Amz-Credential"] == "AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request"
    assert q["X-Amz-SignedHeaders"] == "host"

def test_signed_headers_sorted_and_lowercased():
    url = presign_url("PUT", r2_object_url("a" * 32, "viva-dev-recordings", "spike/x.webm"),
                      access_key_id=AWS_KEY, secret_access_key=AWS_SECRET, expires_in=60, now=NOW,
                      signed_headers={"Content-Type": "video/webm", "Content-Length": "10"})
    assert query(url)["X-Amz-SignedHeaders"] == "content-length;content-type;host"
    assert "/auto/s3/aws4_request" in query(url)["X-Amz-Credential"]

def test_key_encoded_once():
    url = r2_object_url("a" * 32, "b", "spike/a b+ü.webm")
    assert url == f"https://{'a' * 32}.r2.cloudflarestorage.com/b/spike/a%20b%2B%C3%BC.webm"
    signed = presign_url("PUT", url, access_key_id=AWS_KEY, secret_access_key=AWS_SECRET, expires_in=60, now=NOW)
    assert urlsplit(signed).path == "/b/spike/a%20b%2B%C3%BC.webm"

@pytest.mark.parametrize("seconds", [0, 604801])
def test_rejects_out_of_range_expiry(seconds):
    with pytest.raises(ValueError):
        presign_url("PUT", "https://h/b/k", access_key_id=AWS_KEY, secret_access_key=AWS_SECRET,
                    expires_in=seconds, now=NOW)
```

- [ ] **Step 2: Run** `cd backend && uv run pytest tests/test_presign.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'storage.presign'`.

- [ ] **Step 3: Implement `r2_object_url` and `presign_url` in `backend/src/storage/presign.py`**

Standard SigV4 query signing: canonical request = method, the URL's already-encoded path, the sorted canonical query (each name and value encoded with `quote(..., safe="-_.~")`), `name:value\n` per signed header plus `host`, the signed-header list, and `UNSIGNED-PAYLOAD`. The signing key is the HMAC chain `AWS4+secret → date → region → "s3" → "aws4_request"`. The path is used as given (already encoded once by `r2_object_url`). Use only stdlib, with a one-line module docstring.

- [ ] **Step 4: Run** `cd backend && uv run pytest tests/test_presign.py -v`, then the full `uv run pytest`.
Expected: the 5 new tests pass, and the full suite shows no new failures.

- [ ] **Step 5: Commit**

```bash
git add backend/src/storage/presign.py backend/tests/test_presign.py
git commit -m "feat: stdlib SigV4 presigner for R2 (task 9.1, contract V1)"
```

### Task 3: Worker binding, secrets, and live check

**Files:**
- Modify: `backend/wrangler.jsonc` (`r2_buckets`: add `RECORDINGS_BUCKET` → `viva-dev-recordings`; `vars`: add `R2_ACCOUNT_ID` = `9e218d6992d11d516d1047fae094426d`)
- Create: `backend/.dev.vars.example` (`R2_ACCESS_KEY_ID=replace-me`, `R2_SECRET_ACCESS_KEY=replace-me`)
- Create: `backend/scripts/r2_presign_check.py`
- Modify: `docs/api/upload-contract.md` (section 9 client retry rules; section 11 R2 row; section 12 V1)

**Interfaces:**
- Consumes: `presign_url` and `r2_object_url` from Task 2. Needs Task 1 applied.
- Produces: the `env.RECORDINGS_BUCKET` binding (for 9.4 `head()`), `env.R2_ACCOUNT_ID`, and the secrets `env.R2_ACCESS_KEY_ID` and `env.R2_SECRET_ACCESS_KEY` (for 9.3).

- [ ] **Step 1: Add the binding, the var, and `.dev.vars.example`.** Add a one-line comment above the binding: "Task 9.1: student recordings; browser uploads use presigned URLs, the Worker only verifies."

- [ ] **Step 2: Confirm the config loads.** Run `cd backend && uv run pywrangler dev` and `curl -s localhost:8787/health`.
Expected: HTTP 200, and Wrangler's startup lists `env.RECORDINGS_BUCKET (viva-dev-recordings)` and `env.R2_ACCOUNT_ID`.

- [ ] **Step 3: Write `backend/scripts/r2_presign_check.py`**

It reads `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` from `backend/.dev.vars` (simple `KEY=value` parse, never printed), and `R2_ACCOUNT_ID` from the argument `--account-id`. It uses `urllib.request` only. Each check prints `PASS`/`FAIL <name> <status>`, and the script exits non-zero on any FAIL. Checks, against `viva-dev-recordings` with key `spike/<uuid4>.txt` and body `b"viva-presign-check"`:
- `upload`: presigned `PUT` (`expires_in=120`, signed `Content-Type: text/plain`, `Content-Length: 18`) → 200.
- `length_mismatch`: the same URL with a 19-byte body → 403.
- `preflight`: `OPTIONS` on the URL with `Origin: https://viva-dev.pages.dev`, `Access-Control-Request-Method: PUT`, `Access-Control-Request-Headers: content-type` → `Access-Control-Allow-Origin` equals that origin.
- `foreign_origin`: the same with `Origin: https://evil.example` → no `Access-Control-Allow-Origin`.
- `expired`: `expires_in=1`, sleep 2 s, `PUT` → 403 with `ExpiredRequest` in the body.
- `cleanup`: a presigned `DELETE` of every key written → 204. Run it in `finally`.

- [ ] **Step 4: Get the credentials in place (Dependency).** The token owner creates the R2 API token. Rahil copies the Access Key ID and Secret into `backend/.dev.vars` himself, not through chat. Then run `git status --porcelain --ignored -- backend/.dev.vars`.
Expected: `!! backend/.dev.vars`.

- [ ] **Step 5: Run the live check.** `cd backend && uv run python scripts/r2_presign_check.py --account-id 9e218d6992d11d516d1047fae094426d`
Expected: 7 PASS lines (including `preview_origin`), one `INFO expired_cors` line, and exit 0. If `length_mismatch` returns 200, stop: R2 does not enforce the signed length, and the contract's section 6 step 7 needs a change. Report it to Rahil before going on.

- [ ] **Step 6: Store the secrets on the Worker. Ask Rahil first, because this deploys a new version of `viva-dev-api`.** Run `npx wrangler secret put R2_ACCESS_KEY_ID` and `npx wrangler secret put R2_SECRET_ACCESS_KEY` (interactive prompt), then `npx wrangler secret list`.
Expected: both names are listed, and `/health` on the dev Worker is still 200.

- [ ] **Step 7: Update the contract.**
  - V1 → the result, with the date and the live-check outcome, plus "Pyodide call still to be checked in 9.3".
  - Section 11 R2 row → CORS rule and secrets in place (task 9.1).
  - Section 9 client retry rules → add one line: an expired URL returns 403 without CORS headers, so browsers report a network error, and clients treat a failed `PUT` after `expiresAt` as expired and request a new URL.

- [ ] **Step 8: Commit**

```bash
git add backend/wrangler.jsonc backend/.dev.vars.example backend/scripts/r2_presign_check.py docs/api/upload-contract.md docs/superpowers/plans/2026-10-25-r2-upload-setup.md
git commit -m "feat: recordings binding, R2 presign live check, contract V1 result (task 9.1)"
```

- [ ] **Step 9: Propose memory-bank updates** (`active-context.md`, `progress.md`, and `decisions-and-open-questions.md` with the rulings above, dated 2026-10-25) to Rahil. Apply and commit only after approval.
