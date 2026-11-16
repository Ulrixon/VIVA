import asyncio
import json
import re
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import app
from core.auth import CurrentUser, current_user
from core.errors import CodedHTTPException
from repositories.uploads import COMPLETE_ERRORS
from services.uploads import UploadsService
from storage.upload_token import sign_upload_token
from test_upload_url import OTHER, STUDENT, VIDEO, FakeRepository, api, make_repository, use  # noqa: F401  (api is a fixture)

UPLOAD_ID = "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e"


def complete(client, body):
    return client.post("/CompleteUpload", json=body)


SECRET = "synthetic-token-secret-0123456789"
STORED = {"submission_id": 1187, "uploaded_at": "2026-11-04T20:00:00.5+00:00", "replay": False}
ATTACHED = {"submission_id": 1187, "attached_at": "2026-11-04T20:05:00+00:00", "replay": False}


class CompletingRepository(FakeRepository):
    def __init__(self, head=(1000, "video/webm"), result=STORED, report=ATTACHED, **env):
        super().__init__(**env)
        self.head, self.result, self.report, self.heads, self.completions, self.reports = head, result, report, [], [], []

    async def head_object(self, bucket, key, now):
        self.heads.append((bucket, key))
        return self.head

    async def complete_video(self, actor_id, exam_id, key):
        self.completions.append((actor_id, exam_id, key))
        if isinstance(self.result, Exception):
            raise self.result
        return self.result

    async def complete_report(self, actor_id, exam_id, key):
        self.reports.append((actor_id, exam_id, key))
        if isinstance(self.report, Exception):
            raise self.report
        return self.report


def issue(client, body=VIDEO):
    response = client.post("/UploadUrl", json=body)
    assert response.status_code == 200, response.text
    return response.json()["uploadId"]


def token(**claims):
    base = {"sub": STUDENT, "exam": 42, "kind": "video", "type": "video/webm", "size": 1000,
            "key": f"uploads/42/{STUDENT}/x.webm", "exp": 4102444800}
    return sign_upload_token(base | claims, SECRET)


def test_completes_an_issued_upload(api):
    client, _ = api
    repo = use(CompletingRepository())
    upload_id = issue(client)
    response = complete(client, {"uploadId": upload_id})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "uploadId": upload_id, "submissionId": 1187, "kind": "video", "status": "verified",
        "sizeBytes": 1000, "contentType": "video/webm", "verifiedAt": "2026-11-04T20:00:00Z",
    }
    [(bucket, key)] = repo.heads
    assert bucket == "viva-dev-recordings" and key.startswith(f"uploads/42/{STUDENT}/") and key.endswith(".webm")
    assert repo.completions == [(STUDENT, 42, key)]


def test_a_replay_returns_the_same_body(api):
    client, _ = api
    use(CompletingRepository(result=STORED | {"replay": True}))
    upload_id = issue(client)
    assert complete(client, {"uploadId": upload_id}).json()["submissionId"] == 1187


@pytest.mark.parametrize("upload_id", [UPLOAD_ID, token()[:-2] + "xx", token().replace(".", "")])
def test_unknown_or_forged_upload_is_404_before_any_call(api, upload_id):
    client, _ = api
    repo = use(CompletingRepository())
    response = complete(client, {"uploadId": upload_id})
    assert (response.status_code, response.json()["code"]) == (404, "upload_not_found")
    assert repo.heads == repo.completions == []


def test_expired_upload_is_410(api):
    client, _ = api
    repo = use(CompletingRepository())
    response = complete(client, {"uploadId": token(exp=1)})
    assert (response.status_code, response.json()["code"]) == (410, "upload_expired")
    assert repo.heads == repo.completions == []


def test_another_students_upload_is_403(api):
    client, _ = api
    repo = use(CompletingRepository())
    response = complete(client, {"uploadId": token(sub=OTHER)})
    assert (response.status_code, response.json()["code"]) == (403, "not_owner")
    assert repo.heads == repo.completions == []


def report_token(**claims):
    return token(kind="report", type="application/pdf", key=f"uploads/42/{STUDENT}/r.pdf", **claims)


def test_a_report_is_checked_in_the_reports_bucket_and_linked(api):
    client, _ = api
    repo = use(CompletingRepository(head=(1000, "application/pdf")))
    upload_id = report_token()
    response = complete(client, {"uploadId": upload_id})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "uploadId": upload_id, "submissionId": 1187, "kind": "report", "status": "verified",
        "sizeBytes": 1000, "contentType": "application/pdf", "verifiedAt": "2026-11-04T20:05:00Z",
    }
    assert repo.heads == [("viva-dev-reports", f"uploads/42/{STUDENT}/r.pdf")]
    assert repo.reports == [(STUDENT, 42, f"uploads/42/{STUDENT}/r.pdf")] and repo.completions == []


def test_a_report_needs_the_reports_bucket(api):
    client, _ = api
    repo = use(CompletingRepository(head=(1000, "application/pdf"), R2_REPORTS_BUCKET=None))
    response = complete(client, {"uploadId": report_token()})
    assert (response.status_code, response.json()["code"]) == (503, "storage_unavailable")
    assert repo.heads == repo.reports == []


def test_a_report_without_a_video_is_refused(api):
    client, _ = api
    use(CompletingRepository(head=(1000, "application/pdf"),
                             report=CodedHTTPException(409, "Upload your video before your report", "submission_required")))
    response = complete(client, {"uploadId": report_token()})
    assert (response.status_code, response.json()["code"]) == (409, "submission_required")


@pytest.mark.parametrize("reply", [{"submission_id": 1187}, ATTACHED | {"attached_at": None}, STORED])
def test_an_unexpected_report_reply_is_503(api, reply):
    client, _ = api
    use(CompletingRepository(head=(1000, "application/pdf"), report=reply))
    assert complete(client, {"uploadId": report_token()}).status_code == 503


@pytest.mark.parametrize("head, code", [
    (None, "object_missing"), ((999, "video/webm"), "object_size_mismatch"), ((1000, "video/mp4"), "object_type_mismatch"),
])
def test_object_problems_are_422_and_nothing_is_linked(api, head, code):
    client, _ = api
    repo = use(CompletingRepository(head=head))
    response = complete(client, {"uploadId": token()})
    assert (response.status_code, response.json()["code"]) == (422, code)
    assert repo.completions == []


def test_database_refusals_pass_through(api):
    client, _ = api
    use(CompletingRepository(result=CodedHTTPException(403, "The deadline for this exam has passed", "exam_closed")))
    response = complete(client, {"uploadId": token()})
    assert (response.status_code, response.json()["code"]) == (403, "exam_closed")


@pytest.mark.parametrize("missing", ["UPLOAD_TOKEN_SECRET", "R2_RECORDINGS_BUCKET"])
def test_missing_settings_are_503(api, missing):
    client, _ = api
    repo = use(CompletingRepository(**{missing: None}))
    response = complete(client, {"uploadId": token()})
    assert (response.status_code, response.json()["code"]) == (503, "storage_unavailable")
    assert repo.heads == repo.completions == []


def test_short_token_secret_is_503(api):
    client, _ = api
    repo = use(CompletingRepository(UPLOAD_TOKEN_SECRET="replace-me"))
    response = complete(client, {"uploadId": token()})
    assert (response.status_code, response.json()["code"]) == (503, "storage_unavailable")
    assert repo.heads == repo.completions == []


# --- viva_upload_complete RPC (schema section 19) ---------------------------

def test_complete_video_posts_the_rpc(monkeypatch):
    seen = {}

    def handler(request):
        seen.update(url=str(request.url), apikey=request.headers["apikey"], body=json.loads(request.content))
        return httpx.Response(200, json=STORED)

    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.complete_video(STUDENT, 42, "uploads/42/x.webm")) == STORED
    assert seen == {
        "url": "https://db.example/rest/v1/rpc/viva_upload_complete", "apikey": "sb_secret_synthetic",
        "body": {"p_actor_id": STUDENT, "p_exam_id": 42, "p_video_r2_key": "uploads/42/x.webm"},
    }


@pytest.mark.parametrize("start, end", [
    ("-- 19. SERVER-ONLY UPLOAD COMPLETION", "-- 20. SERVER-ONLY GRADE EXPORT"),
    ("-- 25. SERVER-ONLY REPORT ATTACHMENT", None),
])
def test_every_coded_refusal_in_the_schema_is_mapped(start, end):
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index(start):schema.index(end) if end else None]
    found = re.findall(r"ERRCODE = 'PT(40[349])', MESSAGE = '([a-z_]+)'", section)
    assert found and all(message in COMPLETE_ERRORS[int(status)] for status, message in found)


def test_complete_report_posts_the_rpc(monkeypatch):
    seen = {}

    def handler(request):
        seen.update(url=str(request.url), body=json.loads(request.content))
        return httpx.Response(200, json=ATTACHED)

    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.complete_report(STUDENT, 42, "uploads/42/r.pdf")) == ATTACHED
    assert seen == {
        "url": "https://db.example/rest/v1/rpc/viva_report_attach",
        "body": {"p_actor_id": STUDENT, "p_exam_id": 42, "p_report_r2_key": "uploads/42/r.pdf"},
    }


@pytest.mark.parametrize("status, message, expected", [
    (403, "not_course_student", (403, "not_course_student")),
    (403, "not_rostered", (403, "not_rostered")),
    (403, "not_owner", (403, "not_owner")),
    (403, "exam_not_published", (403, "exam_not_published")),
    (403, "exam_closed", (403, "exam_closed")),
    (404, "exam_not_found", (404, "exam_not_found")),
    (409, "resubmission_not_allowed", (409, "resubmission_not_allowed")),
    (409, "submission_required", (409, "submission_required")),
    (409, "grades_locked", (409, "grades_locked")),
])
def test_complete_video_maps_contract_errors(monkeypatch, status, message, expected):
    body = {"code": f"PT{status}", "message": message}
    repo = make_repository(monkeypatch, lambda r: httpx.Response(status, json=body))
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.complete_video(STUDENT, 42, "k"))
    assert (caught.value.status_code, caught.value.code) == expected


def test_complete_video_inactive_account_is_401(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(401, json={"code": "PT401", "message": "x"}))
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.complete_video(STUDENT, 42, "k"))
    assert caught.value.status_code == 401


@pytest.mark.parametrize("response", [
    httpx.Response(403, json={"code": "PT403", "message": "secret other text"}),
    httpx.Response(500, json={"code": "XX000", "message": "secret"}),
    httpx.Response(200, text="secret not json"),
    httpx.Response(200, json=[1]),
    httpx.Response(409, json={"code": ["PT409"]}),
])
def test_complete_video_unexpected_replies_are_503(monkeypatch, response):
    repo = make_repository(monkeypatch, lambda r: response)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.complete_video(STUDENT, 42, "k"))
    assert caught.value.status_code == 503 and "secret" not in str(caught.value.detail)


@pytest.mark.parametrize("value", [None, 7, "", ["x"]])
def test_malformed_upload_id_is_400(api, value):
    client, _ = api
    response = complete(client, {"uploadId": value})
    assert (response.status_code, response.json()["code"], response.json()["details"]) == (
        400, "invalid_request", {"field": "uploadId"},
    )


def test_missing_upload_id_is_400(api):
    client, _ = api
    response = complete(client, {})
    assert (response.status_code, response.json()["details"]) == (400, {"field": "uploadId"})


def test_non_json_body_is_400(api):
    client, _ = api
    response = client.post("/CompleteUpload", content=b"{x", headers={"Content-Type": "text/plain"})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_request")


def test_malformed_json_is_400(api):
    client, _ = api
    response = client.post("/CompleteUpload", content=b"{x", headers={"Content-Type": "application/json"})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_request")


def test_no_token_is_401():
    with TestClient(app) as client:
        response = complete(client, {"uploadId": UPLOAD_ID})
    assert response.status_code == 401


def test_instructors_are_refused_before_the_body_is_read(api):
    client, _ = api
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, "instructor")
    response = client.post("/CompleteUpload", content=b"{not json", headers={"Content-Type": "application/json"})
    assert response.status_code == 403
    assert "code" not in response.json()


# --- R2 object check (contract section 8, step 5) ---------------------------

NOW = datetime(2026, 10, 25, 12, 0, tzinfo=timezone.utc)
KEY = "uploads/42/u/x.webm"


def ranged(size="1000", content_type="video/webm"):
    return httpx.Response(206, content=b"\x1a", headers={"Content-Range": f"bytes 0-0/{size}", "Content-Type": content_type})


def test_head_object_sends_a_signed_one_byte_get_to_the_object(monkeypatch):
    # Not a HEAD: httpx on Python Workers fails on replies without a body.
    calls = []

    def handler(request):
        calls.append(request)
        return ranged()

    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.head_object("viva-dev-recordings", KEY, NOW)) == (1000, "video/webm")
    [request] = calls
    assert request.method == "GET"
    assert request.headers["Range"] == "bytes=0-0"
    assert str(request.url).startswith(f"https://acct.r2.cloudflarestorage.com/viva-dev-recordings/{KEY}?")
    assert "X-Amz-Signature" in request.url.params


def test_head_object_reads_the_full_size_of_a_500_mib_object(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: ranged("524288000"))
    assert asyncio.run(repo.head_object("b", KEY, NOW)) == (524288000, "video/webm")


def test_head_object_missing_is_none(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(404, text="<Error><Code>NoSuchKey</Code></Error>"))
    assert asyncio.run(repo.head_object("b", KEY, NOW)) is None


def test_head_object_empty_object_is_size_zero(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(416, headers={"Content-Type": "video/webm"}))
    assert asyncio.run(repo.head_object("b", KEY, NOW)) == (0, "video/webm")


@pytest.mark.parametrize("response", [
    httpx.Response(403),
    httpx.Response(500, text="secret detail"),
    httpx.Response(200, content=b"whole object", headers={"Content-Type": "video/webm"}),
    httpx.Response(206, content=b"\x1a", headers={"Content-Type": "video/webm"}),
    ranged("-1"),
    ranged("*"),
    httpx.Response(206, content=b"\x1a", headers={"Content-Range": "items 0-0/1000"}),
])
def test_head_object_unexpected_replies_are_503(monkeypatch, response):
    repo = make_repository(monkeypatch, lambda r: response)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.head_object("b", KEY, NOW))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")
    assert "secret" not in str(caught.value.detail)


def test_head_object_transport_error_is_503(monkeypatch):
    def handler(request):
        raise httpx.ConnectError("down")

    repo = make_repository(monkeypatch, handler)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.head_object("b", KEY, NOW))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")


def test_head_object_without_r2_settings_is_503(monkeypatch):
    calls = []
    repo = make_repository(monkeypatch, lambda r: calls.append(r) or httpx.Response(200), R2_SECRET_ACCESS_KEY=None)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.head_object("b", KEY, NOW))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")
    assert calls == []


class HeadOnly:
    def __init__(self, result):
        self.result = result

    async def head_object(self, bucket, key, now):
        return self.result


@pytest.mark.parametrize("result, code", [
    (None, "object_missing"),
    ((0, "video/webm"), "object_size_mismatch"),
    ((999, "video/webm"), "object_size_mismatch"),
    ((1000, "video/mp4"), "object_type_mismatch"),
])
def test_verify_object_failures(result, code):
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(UploadsService(HeadOnly(result)).verify_object("b", KEY, "video/webm", 1000, NOW))
    assert (caught.value.status_code, caught.value.code) == (422, code)


def test_verify_object_accepts_a_match():
    asyncio.run(UploadsService(HeadOnly((1000, "video/webm"))).verify_object("b", KEY, "video/webm", 1000, NOW))
