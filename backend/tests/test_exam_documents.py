"""Attachment route acceptance checks with fake Auth, PostgREST, and private R2.

PDF fixtures are generated in memory. No real accounts, keys, network, or files
are needed, and the actual repository adapter exercises permission rechecks.
"""

import functools
from io import BytesIO
import json
from types import SimpleNamespace
from urllib.parse import quote

import httpx
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter

from app import app
from core import auth
from core.auth import CurrentUser, current_user
import repositories.exam_documents as database
import controllers.exam_documents as exam_documents
from storage.exam_documents import StorageUnavailable, exam_document_storage


USER_ID = "00000000-0000-4000-8000-000000000001"
OTHER_INSTRUCTOR_ID = "00000000-0000-4000-8000-000000000002"
ENV = SimpleNamespace(
    SUPABASE_URL="https://unit.supabase.invalid",
    SUPABASE_PUBLISHABLE_KEY="sb_publishable_unit_test",
    SUPABASE_SECRET_KEY="sb_secret_unit_test",
)
URL = "/exams/7/documents"


def make_pdf(*, pages=1, encrypted=False):
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=72, height=72)
    if encrypted:
        writer.encrypt("test-fixture-only")
    stream = BytesIO()
    writer.write(stream)
    return stream.getvalue()


@pytest.fixture(scope="module")
def pdf():
    return make_pdf()


class RecordingStorage:
    def __init__(self, state):
        self.state = state
        self.objects = {"existing.pdf": b"existing attachment"}
        self.puts = []
        self.deletes = []
        self.fail_put = False
        self.fail_delete = False
        self.after_put = None

    async def put(self, key, content, filename):
        self.puts.append((key, content, filename))
        self.objects[key] = content
        if self.after_put:
            self.after_put()
        if self.fail_put:
            # Model a lost response after the object was written.
            raise StorageUnavailable("fake put failure")

    async def delete(self, key):
        self.deletes.append(key)
        if self.fail_delete:
            raise StorageUnavailable("fake cleanup failure")
        self.objects.pop(key, None)


@pytest.fixture
def harness(monkeypatch):
    state = SimpleNamespace(
        user=CurrentUser(USER_ID, "instructor@example.invalid", "instructor"),
        active=True,
        exam_exists=True,
        course_id=3,
        enrollment_role="instructor",
        requests=[],
        insert_payloads=[],
        rows=[],
        insert_status=201,
        insert_error=None,
        insert_response=None,
        commit_before_error=False,
        auth_status=200,
        auth_calls=[],
    )
    state.storage = RecordingStorage(state)

    def handler(request):
        state.requests.append(request)
        path = request.url.path
        if path == "/auth/v1/user":
            state.auth_calls.append(request)
            return httpx.Response(
                state.auth_status,
                json={
                    "id": USER_ID,
                    "email": "instructor@example.invalid",
                    "app_metadata": {"role": state.user.role},
                },
            )
        if request.method == "GET" and path == "/rest/v1/users":
            return httpx.Response(200, json=[{"id": USER_ID, "is_active": state.active}])
        if request.method == "GET" and path == "/rest/v1/exams":
            rows = (
                [{"id": 7, "course_id": state.course_id, "created_by": OTHER_INSTRUCTOR_ID}]
                if state.exam_exists
                else []
            )
            return httpx.Response(200, json=rows)
        if request.method == "GET" and path == "/rest/v1/enrollments":
            rows = (
                [{"course_id": state.course_id, "user_id": USER_ID, "course_role": "instructor"}]
                if state.enrollment_role == "instructor"
                else []
            )
            return httpx.Response(200, json=rows)
        if request.method == "POST" and path == "/rest/v1/exam_documents":
            payload = json.loads(request.content)
            state.insert_payloads.append(payload)
            if state.insert_status in (200, 201) or state.commit_before_error:
                # A lost response or gateway failure can follow a committed row.
                row = payload | {"id": 55}
                state.rows.append(row)
            if state.insert_error:
                raise state.insert_error
            if state.insert_response is not None:
                return state.insert_response
            return httpx.Response(
                state.insert_status,
                json=state.rows[-1:] if state.insert_status in (200, 201) else {"message": "rejected"},
            )
        raise AssertionError(f"Unexpected mocked endpoint: {request.method} {path}")

    client_factory = functools.partial(
        httpx.AsyncClient, transport=httpx.MockTransport(handler)
    )
    monkeypatch.setattr(database, "AsyncClient", client_factory)
    monkeypatch.setattr(auth, "AsyncClient", client_factory)
    old_overrides = app.dependency_overrides.copy()
    app.dependency_overrides[current_user] = lambda: state.user
    app.dependency_overrides[exam_document_storage] = lambda: state.storage

    async def with_env(scope, receive, send):
        scope["env"] = ENV
        await app(scope, receive, send)

    with TestClient(with_env) as client:
        state.client = client
        yield state
    app.dependency_overrides.clear()
    app.dependency_overrides.update(old_overrides)


def upload(harness, pdf, *, filename="exam instructions.pdf", headers=None, url=URL):
    request_headers = {
        "Content-Type": "application/pdf",
        "X-Filename": quote(filename, safe=""),
    }
    request_headers.update(headers or {})
    return harness.client.post(url, content=pdf, headers=request_headers)


def assert_no_writes(harness):
    assert harness.storage.puts == []
    assert harness.storage.deletes == []
    assert harness.insert_payloads == []
    assert harness.rows == []
    assert harness.storage.objects == {"existing.pdf": b"existing attachment"}


@pytest.mark.parametrize("authorization", [None, "Bearer invalid-test-token"])
def test_real_auth_dependency_rejects_missing_or_invalid_token_without_writes(harness, pdf, authorization):
    app.dependency_overrides.pop(current_user)
    harness.auth_status = 401
    headers = {} if authorization is None else {"Authorization": authorization}
    response = upload(harness, pdf, headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert_no_writes(harness)
    assert len(harness.auth_calls) == (authorization is not None)
    assert all(request.url.path == "/auth/v1/user" for request in harness.requests)


def test_real_verified_auth_identity_is_the_uploaded_by_identity(harness, pdf):
    app.dependency_overrides.pop(current_user)
    response = upload(harness, pdf, headers={"Authorization": "Bearer test-session"})
    assert response.status_code == 201
    assert len(harness.auth_calls) == 1
    assert harness.auth_calls[0].headers["authorization"] == "Bearer test-session"
    assert harness.insert_payloads[0]["uploaded_by"] == USER_ID


@pytest.mark.parametrize("account_role", ["instructor", "admin"])
def test_course_coinstructor_can_attach_to_exam_created_by_someone_else(harness, pdf, account_role):
    harness.user = CurrentUser(USER_ID, "instructor@example.invalid", account_role)
    response = upload(harness, pdf, filename="考試 notes.pdf")
    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    row = response.json()
    assert row["id"] == "55"
    assert row["exam_id"] == "7"
    assert row["file_name"] == "考試 notes.pdf"
    assert row["content_type"] == "application/pdf"
    assert row["size_bytes"] == len(pdf)
    key = row["r2_object_key"]
    assert key.startswith("courses/3/exams/7/documents/")
    assert key.endswith(".pdf")
    assert "考試" not in key and USER_ID not in key
    assert harness.storage.puts == [(key, pdf, "考試 notes.pdf")]
    assert harness.storage.objects[key] == pdf
    assert harness.rows == [
        {
            "id": 55,
            "exam_id": 7,
            "r2_object_key": key,
            "file_name": "考試 notes.pdf",
            "content_type": "application/pdf",
            "size_bytes": len(pdf),
            "uploaded_by": USER_ID,
        }
    ]
    assert harness.storage.deletes == []


@pytest.mark.parametrize(
    "account_role,course_role",
    [("student", "student"), ("student", "ta"), ("instructor", None), ("admin", None)],
)
def test_roles_without_course_instructor_membership_cannot_write(harness, pdf, account_role, course_role):
    harness.user = CurrentUser(USER_ID, "user@example.invalid", account_role)
    harness.enrollment_role = course_role
    assert upload(harness, pdf).status_code == 403
    assert_no_writes(harness)


def test_inactive_profile_cannot_write(harness, pdf):
    harness.active = False
    assert upload(harness, pdf).status_code == 401
    assert_no_writes(harness)


def test_missing_exam_cannot_write(harness, pdf):
    harness.exam_exists = False
    assert upload(harness, pdf).status_code == 404
    assert_no_writes(harness)


@pytest.mark.parametrize("exam_id", ["0", "-1", "9223372036854775808", "not-an-id"])
def test_invalid_exam_identifier_cannot_write(harness, pdf, exam_id):
    assert upload(harness, pdf, url=f"/exams/{exam_id}/documents").status_code == 422
    assert_no_writes(harness)


@pytest.mark.parametrize(
    "headers,status",
    [
        ({"Content-Type": "text/plain"}, 415),
        ({"Content-Type": "application/octet-stream"}, 415),
        ({"Content-Encoding": "gzip"}, 415),
        ({"Content-Length": "invalid"}, 400),
        ({"Content-Length": "9" * 5000}, 400),
        ({"Content-Length": "1"}, 400),
    ],
)
def test_rejected_upload_headers_have_no_write_side_effects(harness, pdf, headers, status):
    assert upload(harness, pdf, headers=headers).status_code == status
    assert_no_writes(harness)


@pytest.mark.parametrize("content,status", [(b"", 400), (b"not a PDF", 415), (b"%PDF-1.7\nforged header only\n%%EOF", 415)])
def test_empty_non_pdf_and_forged_header_are_rejected_before_storage(harness, content, status):
    assert upload(harness, content).status_code == status
    assert_no_writes(harness)


@pytest.mark.parametrize("content", [make_pdf(pages=0), make_pdf(encrypted=True)])
def test_unusable_pdf_is_rejected_before_storage(harness, content):
    assert upload(harness, content).status_code == 415
    assert_no_writes(harness)


def test_actual_page_limit_is_enforced(harness, monkeypatch):
    monkeypatch.setattr(exam_documents, "MAX_DOCUMENT_PAGES", 1)
    assert upload(harness, make_pdf(pages=2)).status_code == 415
    assert_no_writes(harness)


def test_pdf_at_exact_byte_limit_is_accepted(harness, pdf, monkeypatch):
    monkeypatch.setattr(exam_documents, "MAX_DOCUMENT_BYTES", len(pdf))
    assert upload(harness, pdf).status_code == 201


@pytest.mark.parametrize("lying_length", [False, True])
def test_actual_body_above_limit_is_rejected_even_when_content_length_lies(harness, pdf, monkeypatch, lying_length):
    monkeypatch.setattr(exam_documents, "MAX_DOCUMENT_BYTES", len(pdf) - 1)
    headers = {"Content-Length": "1"} if lying_length else {}
    assert upload(harness, pdf, headers=headers).status_code == 413
    assert_no_writes(harness)


@pytest.mark.parametrize("filename", ["../notes.pdf", "folder\\notes.pdf", " notes.pdf", "notes.pdf ", "notes.txt", ".pdf", "notes\r\n.pdf", "x" * 256 + ".pdf"])
def test_unsafe_or_non_pdf_filename_is_rejected_without_writes(harness, pdf, filename):
    assert upload(harness, pdf, filename=filename).status_code == 400
    assert_no_writes(harness)


@pytest.mark.parametrize("encoded_filename", ["", "bad%2gfilename.pdf", "%FF.pdf"])
def test_bad_filename_encoding_is_rejected_without_writes(harness, pdf, encoded_filename):
    assert upload(harness, pdf, headers={"X-Filename": encoded_filename}).status_code == 400
    assert_no_writes(harness)


def test_timed_out_r2_put_cleans_only_new_object_without_db_insert(harness, pdf):
    harness.storage.fail_put = True
    assert upload(harness, pdf).status_code == 503
    assert len(harness.storage.puts) == 1
    key = harness.storage.puts[0][0]
    assert harness.storage.deletes == [key]
    assert harness.storage.objects == {"existing.pdf": b"existing attachment"}
    assert harness.insert_payloads == [] and harness.rows == []


@pytest.mark.parametrize("status", [400, 403, 409])
def test_explicit_db_rejection_deletes_new_file_and_no_attachment_commits(harness, pdf, status):
    harness.insert_status = status
    assert upload(harness, pdf).status_code == 503
    assert len(harness.insert_payloads) == 1 and harness.rows == []
    key = harness.storage.puts[0][0]
    assert harness.storage.deletes == [key]
    assert harness.storage.objects == {"existing.pdf": b"existing attachment"}


@pytest.mark.parametrize("changed,status", [("active", 401), ("enrollment_role", 403), ("course_id", 403)])
def test_permission_or_exam_changes_after_r2_put_remove_uncommitted_file(harness, pdf, changed, status):
    values = {"active": False, "enrollment_role": None, "course_id": 4}
    harness.storage.after_put = lambda: setattr(harness, changed, values[changed])
    assert upload(harness, pdf).status_code == status
    assert harness.insert_payloads == [] and harness.rows == []
    key = harness.storage.puts[0][0]
    assert harness.storage.deletes == [key]
    assert harness.storage.objects == {"existing.pdf": b"existing attachment"}


@pytest.mark.parametrize("uncertain", ["transport", "malformed-success"])
def test_ambiguous_db_write_returns_conflict_and_keeps_possibly_committed_file(harness, pdf, uncertain):
    if uncertain == "transport":
        harness.insert_error = httpx.ReadTimeout("fake lost database response")
    else:
        harness.insert_response = httpx.Response(201, json=[])
    response = upload(harness, pdf)
    assert response.status_code == 409
    assert response.json()["detail"] == "Upload status uncertain; check the exam before retrying"
    assert len(harness.rows) == 1
    key = harness.rows[0]["r2_object_key"]
    assert harness.storage.objects[key] == pdf
    assert harness.storage.deletes == []


@pytest.mark.parametrize("status", [500, 502, 503, 504, 408, 202, 204, 302, 307])
def test_uncertain_http_status_keeps_file_referenced_by_committed_attachment(harness, pdf, status):
    harness.insert_status = status
    harness.commit_before_error = True
    response = upload(harness, pdf)
    assert response.status_code == 409
    assert response.json()["detail"] == "Upload status uncertain; check the exam before retrying"
    assert len(harness.rows) == 1
    key = harness.rows[0]["r2_object_key"]
    assert harness.storage.objects[key] == pdf
    assert harness.storage.deletes == []
    assert harness.storage.objects["existing.pdf"] == b"existing attachment"


def test_failed_compensation_reports_operator_attention(harness, pdf):
    harness.insert_status = 400
    harness.storage.fail_delete = True
    response = upload(harness, pdf)
    assert response.status_code == 503
    assert "cleanup requires attention" in response.json()["detail"]
    assert harness.rows == []
    assert harness.storage.puts[0][0] in harness.storage.objects


def test_browser_preflight_is_allowed_only_for_known_origins(harness):
    headers = {
        "Origin": "https://viva-dev.pages.dev",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,x-filename",
    }
    allowed = harness.client.options(URL, headers=headers)
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == headers["Origin"]
    denied = harness.client.options(URL, headers=headers | {"Origin": "https://untrusted.invalid"})
    assert denied.status_code == 400
    assert "access-control-allow-origin" not in denied.headers
    assert_no_writes(harness)
