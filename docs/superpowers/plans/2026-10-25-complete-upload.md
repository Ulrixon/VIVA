# POST /CompleteUpload First Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `POST /CompleteUpload` (task 9.4), which authenticates and validates, then returns `503 storage_unavailable` until C1 exists, plus a tested R2 object check for §8 step 5.

**Architecture:** Same layers as task 9.3: controller → `UploadsService` → `UploadsRepository`, all in the existing `uploads.py` files. The R2 check signs a HEAD with the existing `presign_url` and sends it with httpx from the repository; the service compares the result against expected values.

**Tech Stack:** FastAPI on Cloudflare Python Workers, Pydantic v2, httpx, pytest. Python >= 3.13.

**Spec:** `docs/superpowers/specs/2026-10-25-complete-upload-design.md` (contract: `docs/api/upload-contract.md` §8)

## Global Constraints

- Error bodies use the house shape `{"detail", "code"}` via `CodedHTTPException` (open decision carried from 9.3).
- Token and role are checked before the body is read (`Student` dependency).
- Wire fields are camelCase; the request has only `uploadId`, an opaque non-empty string (no UUID parsing).
- No new dependencies. No new Worker bindings or vars.
- Never echo R2 or database error text.
- Commits list only Rahil; no Claude co-author.

## Review Focus

- A malformed `uploadId` (number, `null`, empty string) → 400 `invalid_request` naming `uploadId`. Pinned in Task 1.
- An instructor posting a garbage body → 403 before the body is read, no `code`. Pinned in Task 1.
- R2 returns 200 without a usable `Content-Length` → 503 `storage_unavailable`, not a crash or a size mismatch. Pinned in Task 2.
- R2 returns 403 (bad signature or credentials) → 503, not `object_missing`. Pinned in Task 2.
- The `read_request` refactor must leave every `/UploadUrl` test green. Checked in Task 1 Step 4.

---

### Task 1: Route, request model, and the C1 shortcut

**Files:**
- Modify: `backend/src/schemas/uploads.py` (add `CompleteUploadRequest`)
- Modify: `backend/src/controllers/uploads.py` (`read_request` generic; new route)
- Modify: `backend/src/services/uploads.py` (`complete_upload`)
- Modify: `backend/src/repositories/uploads.py` (`load_upload`)
- Create: `backend/tests/test_complete_upload.py`

**Interfaces:**
- Produces: `CompleteUploadRequest(upload_id: StrictStr, min_length=1)`, alias `uploadId`; `read_request[T: BaseModel](request: Request, model: type[T]) -> T`; `UploadsService.complete_upload(user: CurrentUser, body: CompleteUploadRequest, now: datetime) -> None`; `UploadsRepository.load_upload(upload_id: str) -> dict[str, Any]` (raises 503 `storage_unavailable` for now).

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_complete_upload.py`. Reuse helpers the way `test_route_guards.py` does: `from test_upload_url import STUDENT, api, make_repository, use` (importing the `api` fixture registers it here).

```python
def complete(client, body): return client.post("/CompleteUpload", json=body)

def test_valid_request_is_503_until_c1(api, monkeypatch):
    client, _ = api
    use(make_repository(monkeypatch, lambda r: httpx.Response(200, json={})))  # real repo: load_upload is the shortcut
    r = complete(client, {"uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e"})
    assert (r.status_code, r.json()["code"]) == (503, "storage_unavailable")

@pytest.mark.parametrize("value", [None, 7, "", ["x"]])
def test_malformed_upload_id_is_400(api, value):
    client, _ = api
    r = complete(client, {"uploadId": value})
    assert (r.status_code, r.json()["code"], r.json()["details"]) == (400, "invalid_request", {"field": "uploadId"})

def test_missing_upload_id_is_400(api): ...          # body {} → 400, details.field == "uploadId"
def test_non_json_body_is_400(api): ...              # content=b"{x", Content-Type text/plain → 400 invalid_request
def test_no_token_is_401(): ...                      # no current_user override → 401
def test_instructors_are_refused_before_the_body_is_read(api): ...
    # role "instructor", content=b"{not json" → 403, "code" not in body
```

And the repository shortcut, mirroring 9.3's `test_pending_upload_storage_is_unavailable_until_c1`:

```python
def test_load_upload_is_unavailable_until_c1(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(200, json={}))
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.load_upload("u"))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")
```

- [ ] **Step 2: Run to confirm failure**

Run: `cd backend && uv run pytest tests/test_complete_upload.py -q`
Expected: FAIL (404 for the route, `AttributeError` for `load_upload`).

- [ ] **Step 3: Implement**
  - `CompleteUploadRequest`: same `model_config` as `UploadUrlRequest`; `upload_id: StrictStr = Field(min_length=1)`.
  - `read_request`: add the `model` parameter; replace `UploadUrlRequest.model_validate` with `model.model_validate`; update the `/UploadUrl` call site.
  - Route `@router.post("/CompleteUpload")` `complete_upload(request, user: Student, service: Service)`: `body = await read_request(request, CompleteUploadRequest)`, then `return await service.complete_upload(user, body, datetime.now(timezone.utc))`. No `response_model` yet (added with C1).
  - `UploadsService.complete_upload`: `await self.repository.load_upload(body.upload_id)`; a one-line comment that the §8 steps follow once C1 defines the row.
  - `UploadsRepository.load_upload`: raise `CodedHTTPException(503, "Upload storage is not available yet", "storage_unavailable")` with `# shortcut: no pending-upload storage until contract C1 is decided (schema owner); replace with the C1 RPC.`

- [ ] **Step 4: Run all backend tests**

Run: `cd backend && uv run pytest -q`
Expected: all pass (646 before this task + the new ones).

- [ ] **Step 5: Commit**

```bash
git add backend/src/schemas/uploads.py backend/src/controllers/uploads.py backend/src/services/uploads.py backend/src/repositories/uploads.py backend/tests/test_complete_upload.py
git commit -m "feat: POST /CompleteUpload route, 503 until pending uploads exist (task 9.4)"
```

---

### Task 2: R2 object check (§8 step 5)

**Files:**
- Modify: `backend/src/repositories/uploads.py` (`head_object`)
- Modify: `backend/src/services/uploads.py` (`verify_object`)
- Test: `backend/tests/test_complete_upload.py`

**Interfaces:**
- Consumes: `presign_url`, `r2_object_url` from `storage.presign`; `storage_unavailable()` from `services.uploads` (service only).
- Produces: `UploadsRepository.head_object(bucket: str, key: str, now: datetime) -> tuple[int, str] | None`; `UploadsService.verify_object(bucket: str, key: str, expected_type: str, expected_size: int, now: datetime) -> None`. Task 9.4's C1 follow-up calls `verify_object` from `complete_upload`.

- [ ] **Step 1: Write the failing tests**

```python
NOW = datetime(2026, 10, 25, 12, 0, tzinfo=timezone.utc)

def test_head_object_sends_a_signed_head_to_the_object(monkeypatch):
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(200, headers={"Content-Length": "1000", "Content-Type": "video/webm"})
    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.head_object("viva-dev-recordings", "uploads/42/u/x.webm", NOW)) == (1000, "video/webm")
    [request] = calls
    assert request.method == "HEAD"
    assert str(request.url).startswith("https://acct.r2.cloudflarestorage.com/viva-dev-recordings/uploads/42/u/x.webm?")
    assert "X-Amz-Signature" in request.url.params

def test_head_object_missing_is_none(monkeypatch): ...      # 404 → None

@pytest.mark.parametrize("response", [
    httpx.Response(403), httpx.Response(500, text="secret detail"),
    httpx.Response(200, headers={"Content-Type": "video/webm"}),          # no usable Content-Length
])
def test_head_object_unexpected_replies_are_503(monkeypatch, response): ...  # code storage_unavailable

def test_head_object_transport_error_is_503(monkeypatch): ...   # handler raises httpx.ConnectError
def test_head_object_without_r2_settings_is_503(monkeypatch): ...  # R2_SECRET_ACCESS_KEY=None, no request sent

class HeadOnly:   # stand-in repository returning a fixed head_object result
    def __init__(self, result): self.result = result
    async def head_object(self, bucket, key, now): return self.result

@pytest.mark.parametrize("result, code", [
    (None, "object_missing"),
    ((0, "video/webm"), "object_size_mismatch"),
    ((999, "video/webm"), "object_size_mismatch"),
    ((1000, "video/mp4"), "object_type_mismatch"),
])
def test_verify_object_failures(result, code):
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(UploadsService(HeadOnly(result)).verify_object("b", "k", "video/webm", 1000, NOW))
    assert (caught.value.status_code, caught.value.code) == (422, code)

def test_verify_object_accepts_a_match():
    asyncio.run(UploadsService(HeadOnly((1000, "video/webm"))).verify_object("b", "k", "video/webm", 1000, NOW))
```

- [ ] **Step 2: Run to confirm failure**

Run: `cd backend && uv run pytest tests/test_complete_upload.py -q`
Expected: FAIL (`AttributeError: head_object` / `verify_object`).

- [ ] **Step 3: Implement**
  - `head_object`: if any of `account_id`, `access_key_id`, `secret_access_key` is missing, raise `CodedHTTPException(503, "Upload storage is unavailable", "storage_unavailable")` inline (services imports the repository, so importing `storage_unavailable` here would be circular). Sign with `presign_url("HEAD", r2_object_url(self.account_id, bucket, key), ..., expires_in=60, now=now.replace(microsecond=0))`, send `client.head(url)` in `AsyncClient(timeout=10)`. 404 → `None`; 200 with an int `Content-Length` → `(size, response.headers.get("content-type", ""))`; anything else, `HTTPError`, or `ValueError` → 503.
  - `verify_object`: `None` → 422 `object_missing` ("Upload not found in storage"); size `<= 0` or `!= expected_size` → 422 `object_size_mismatch`; content type `!= expected_type` → 422 `object_type_mismatch`. Check in that order.

- [ ] **Step 4: Run all backend tests**

Run: `cd backend && uv run pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add backend/src/repositories/uploads.py backend/src/services/uploads.py backend/tests/test_complete_upload.py
git commit -m "feat: signed HEAD check of the uploaded R2 object (task 9.4)"
```
