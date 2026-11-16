import asyncio
import json
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException

import repositories.uploads as module

STUDENT = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
ENV = {
    "SUPABASE_URL": "https://db.example/", "SUPABASE_SECRET_KEY": "sb_secret_synthetic",
    "R2_ACCOUNT_ID": "acct", "R2_RECORDINGS_BUCKET": "viva-dev-recordings", "R2_REPORTS_BUCKET": "viva-dev-reports",
    "R2_ACCESS_KEY_ID": "synthetic-key-id", "R2_SECRET_ACCESS_KEY": "synthetic-secret",
    "UPLOAD_TOKEN_SECRET": "synthetic-token-secret-0123456789",
}


def make_repository(monkeypatch, handler, **env):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    return module.UploadsRepository(SimpleNamespace(scope={"env": SimpleNamespace(**(ENV | env))}))


def test_repository_posts_the_eligibility_rpc_with_the_server_key(monkeypatch):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"exam_found": False})

    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.eligibility(STUDENT, 42)) == {"exam_found": False}
    [request] = calls
    assert str(request.url) == "https://db.example/rest/v1/rpc/viva_upload_eligibility"
    assert request.headers["apikey"] == "sb_secret_synthetic"
    assert json.loads(request.content) == {"p_actor_id": STUDENT, "p_exam_id": 42}


def test_repository_reads_r2_settings_and_leaves_missing_ones_none(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(200, json={}), R2_SECRET_ACCESS_KEY=None)
    assert (repo.account_id, repo.recordings_bucket, repo.reports_bucket) == ("acct", "viva-dev-recordings", "viva-dev-reports")
    assert repo.access_key_id == "synthetic-key-id"
    assert repo.secret_access_key is None


def test_repository_requires_supabase_settings():
    with pytest.raises(HTTPException) as caught:
        module.UploadsRepository(SimpleNamespace(scope={}))
    assert caught.value.status_code == 503


def test_inactive_account_is_401(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(401, json={"code": "PT401", "message": "inactive"}))
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.eligibility(STUDENT, 42))
    assert caught.value.status_code == 401


@pytest.mark.parametrize("response", [
    httpx.Response(500, json={"code": "XX000", "message": "secret detail"}),
    httpx.Response(200, text="not json"),
    httpx.Response(200, json=["not", "an", "object"]),
])
def test_unexpected_database_replies_are_503_without_detail(monkeypatch, response):
    repo = make_repository(monkeypatch, lambda r: response)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.eligibility(STUDENT, 42))
    assert (caught.value.status_code, caught.value.detail) == (503, "Upload service unavailable")


def test_transport_error_is_503(monkeypatch):
    def handler(request):
        raise httpx.ConnectError("down")

    repo = make_repository(monkeypatch, handler)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.eligibility(STUDENT, 42))
    assert caught.value.status_code == 503


def test_repository_reads_the_upload_token_secret(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(200, json={}))
    assert repo.upload_token_secret == "synthetic-token-secret-0123456789"
    assert not hasattr(repo, "create_pending_upload")


# --- POST /UploadUrl --------------------------------------------------------

import uuid  # noqa: E402
from datetime import timedelta  # noqa: E402
from urllib.parse import parse_qs, urlsplit  # noqa: E402

from services.uploads import COMPLETION_GRACE  # noqa: E402
from storage.upload_token import read_upload_token  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from app import app  # noqa: E402
from core.auth import CurrentUser, current_user  # noqa: E402

OPEN = {
    "exam_found": True, "course_student": True, "rostered": True, "published": True,
    "closed": False, "has_submission": False, "allow_multiple_attempts": True,
}
VIDEO = {"examId": 42, "kind": "video", "contentType": "video/webm", "sizeBytes": 1000}


class FakeRepository:
    def __init__(self, facts=OPEN, **env):
        settings = ENV | env
        self.facts = facts
        self.account_id = settings["R2_ACCOUNT_ID"]
        self.recordings_bucket = settings["R2_RECORDINGS_BUCKET"]
        self.reports_bucket = settings["R2_REPORTS_BUCKET"]
        self.access_key_id = settings["R2_ACCESS_KEY_ID"]
        self.secret_access_key = settings["R2_SECRET_ACCESS_KEY"]
        self.upload_token_secret = settings["UPLOAD_TOKEN_SECRET"]

    async def eligibility(self, actor_id, exam_id):
        return self.facts


@pytest.fixture
def api():
    repo = FakeRepository()
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, "student")
    app.dependency_overrides[module.uploads_repository] = lambda: repo
    with TestClient(app) as client:
        yield client, repo
    app.dependency_overrides.clear()


def use(repo):
    app.dependency_overrides[module.uploads_repository] = lambda: repo
    return repo


def post(client, body):
    return client.post("/UploadUrl", json=body)


def test_issues_a_presigned_put_for_a_video(api):
    client, repo = api
    before = datetime.now(timezone.utc).replace(microsecond=0)
    response = post(client, VIDEO)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    url = urlsplit(body["uploadUrl"])
    assert f"{url.scheme}://{url.netloc}" == "https://acct.r2.cloudflarestorage.com"
    object_id = url.path.rsplit("/", 1)[1].removesuffix(".webm")
    assert url.path == f"/viva-dev-recordings/uploads/42/{STUDENT}/{object_id}.webm"
    assert str(uuid.UUID(object_id)) == object_id
    query = parse_qs(url.query)
    assert query["X-Amz-Expires"] == ["1800"]
    assert query["X-Amz-SignedHeaders"] == ["content-length;content-type;host"]
    assert body["requiredHeaders"] == {"Content-Type": "video/webm"}
    assert body["maxSizeBytes"] == 524288000
    expires = datetime.fromisoformat(body["expiresAt"].replace("Z", "+00:00"))
    assert body["expiresAt"].endswith("Z")
    assert before + timedelta(seconds=1800) <= expires <= before + timedelta(seconds=1802)
    claims = read_upload_token(body["uploadId"], "synthetic-token-secret-0123456789", now=int(expires.timestamp()))
    assert claims == {
        "sub": STUDENT, "exam": 42, "kind": "video", "type": "video/webm", "size": 1000,
        "key": f"uploads/42/{STUDENT}/{object_id}.webm",
        "exp": int(expires.timestamp()) + COMPLETION_GRACE,
    }


def test_a_report_goes_to_the_reports_bucket(api):
    client, _ = api
    use(FakeRepository(OPEN | {"has_submission": True}))
    response = post(client, VIDEO | {"kind": "report", "contentType": "application/pdf"})
    assert response.status_code == 200, response.text
    path = urlsplit(response.json()["uploadUrl"]).path
    assert path.startswith(f"/viva-dev-reports/uploads/42/{STUDENT}/") and path.endswith(".pdf")
    assert response.json()["maxSizeBytes"] == 26214400


def test_a_student_id_in_the_body_is_ignored(api):
    client, repo = api
    response = post(client, VIDEO | {"studentId": OTHER, "userId": OTHER})
    assert response.status_code == 200
    assert read_upload_token(response.json()["uploadId"], "synthetic-token-secret-0123456789", now=0)["sub"] == STUDENT
    assert f"/{STUDENT}/" in response.json()["uploadUrl"]


@pytest.mark.parametrize("facts, status, code", [
    ({"exam_found": False}, 404, "exam_not_found"),
    (OPEN | {"course_student": False, "rostered": False}, 403, "not_course_student"),
    (OPEN | {"rostered": False, "published": False}, 403, "not_rostered"),
    (OPEN | {"published": False, "closed": True}, 403, "exam_not_published"),
    (OPEN | {"closed": True}, 403, "exam_closed"),
])
def test_eligibility_failures_in_contract_order(api, facts, status, code):
    client, _ = api
    repo = use(FakeRepository(facts))
    response = post(client, VIDEO | {"contentType": "video/quicktime"})
    assert (response.status_code, response.json()["code"]) == (status, code)
    assert "uploadId" not in response.text


@pytest.mark.parametrize("value", ["42", True, 0, -1, 1.5, None])
def test_exam_id_must_be_a_positive_integer(api, value):
    client, _ = api
    response = post(client, VIDEO | {"examId": value})
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"
    assert response.json()["details"] == {"field": "examId"}


@pytest.mark.parametrize("field, value", [("kind", "audio"), ("sizeBytes", 0), ("sizeBytes", "10"), ("contentType", None)])
def test_other_malformed_fields_name_the_field(api, field, value):
    client, _ = api
    response = post(client, VIDEO | {field: value})
    assert (response.status_code, response.json()["code"], response.json()["details"]) == (400, "invalid_request", {"field": field})


def test_a_missing_field_is_named(api):
    client, _ = api
    body = dict(VIDEO)
    del body["sizeBytes"]
    response = post(client, body)
    assert (response.status_code, response.json()["details"]) == (400, {"field": "sizeBytes"})


@pytest.mark.parametrize("raw, content_type", [(b"{not json", "application/json"), (json.dumps(VIDEO).encode(), "text/plain"), (b"[1]", "application/json")])
def test_non_json_bodies_are_invalid_requests(api, raw, content_type):
    client, _ = api
    response = client.post("/UploadUrl", content=raw, headers={"Content-Type": content_type})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_request")


def test_an_oversized_body_is_413(api):
    client, _ = api
    response = post(client, VIDEO | {"padding": "x" * 5000})
    assert response.status_code == 413


@pytest.mark.parametrize("kind, content_type", [
    ("video", "video/webm;codecs=vp8"), ("video", "application/pdf"), ("report", "video/mp4"), ("video", "VIDEO/WEBM"),
])
def test_unsupported_content_types(api, kind, content_type):
    client, repo = api
    response = post(client, VIDEO | {"kind": kind, "contentType": content_type})
    assert (response.status_code, response.json()["code"]) == (400, "unsupported_content_type")
    assert "uploadId" not in response.text


@pytest.mark.parametrize("kind, content_type, limit", [("video", "video/mp4", 524288000), ("report", "application/pdf", 26214400)])
def test_size_limit_is_inclusive(api, kind, content_type, limit):
    client, _ = api
    use(FakeRepository(OPEN | {"has_submission": True}))
    body = VIDEO | {"kind": kind, "contentType": content_type}
    assert post(client, body | {"sizeBytes": limit}).status_code == 200
    response = post(client, body | {"sizeBytes": limit + 1})
    assert response.status_code == 413
    assert response.json()["code"] == "file_too_large"
    assert response.json()["details"] == {"maxSizeBytes": limit}


def test_single_attempt_exam_blocks_a_second_video_but_not_a_report(api):
    client, _ = api
    use(FakeRepository(OPEN | {"allow_multiple_attempts": False, "has_submission": True}))
    response = post(client, VIDEO)
    assert (response.status_code, response.json()["code"]) == (409, "resubmission_not_allowed")
    assert post(client, VIDEO | {"kind": "report", "contentType": "application/pdf"}).status_code == 200


def test_a_report_needs_a_video_first(api):
    client, _ = api
    response = post(client, VIDEO | {"kind": "report", "contentType": "application/pdf"})
    assert (response.status_code, response.json()["code"]) == (409, "submission_required")
    assert "uploadUrl" not in response.text


def test_atomic_report_can_be_staged_before_any_submission_exists(api):
    client, _ = api
    response = post(client, VIDEO | {"kind": "report", "contentType": "application/pdf", "finalization": "atomic"})
    assert response.status_code == 200
    assert "submissionId" not in response.json()


def test_unknown_finalization_mode_does_not_issue_a_grant(api):
    client, _ = api
    response = post(client, VIDEO | {"finalization": "unknown"})
    assert response.status_code == 400
    assert "uploadUrl" not in response.text


def test_multiple_attempt_exam_allows_another_video(api):
    client, _ = api
    use(FakeRepository(OPEN | {"has_submission": True}))
    assert post(client, VIDEO).status_code == 200


@pytest.mark.parametrize("missing", ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_ACCOUNT_ID", "R2_RECORDINGS_BUCKET"])
def test_missing_r2_settings_are_503_without_a_url(api, missing):
    client, _ = api
    use(FakeRepository(**{missing: None}))
    response = post(client, VIDEO)
    assert (response.status_code, response.json()["code"]) == (503, "storage_unavailable")
    assert "uploadUrl" not in response.text


def test_the_real_repository_issues_a_url_without_pending_storage(api, monkeypatch):
    client, _ = api
    real = make_repository(monkeypatch, lambda r: httpx.Response(200, json=OPEN))
    use(real)
    response = post(client, VIDEO)
    assert response.status_code == 200, response.text
    assert read_upload_token(response.json()["uploadId"], "synthetic-token-secret-0123456789", now=0)["exam"] == 42


@pytest.mark.parametrize("secret", [None, "replace-me"])
def test_missing_or_short_token_secret_is_503_without_a_url(api, secret):
    client, _ = api
    use(FakeRepository(UPLOAD_TOKEN_SECRET=secret))
    response = post(client, VIDEO)
    assert (response.status_code, response.json()["code"]) == (503, "storage_unavailable")
    assert "uploadUrl" not in response.text


def test_instructors_are_refused_before_the_body_is_read(api):
    client, repo = api
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, "instructor")
    response = client.post("/UploadUrl", content=b"{not json", headers={"Content-Type": "application/json"})
    assert response.status_code == 403
    assert "code" not in response.json()
    assert "uploadId" not in response.text
