"""PostgREST authorization and write-outcome checks with no live services."""

import asyncio
import functools
import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException

import repositories.exam_documents as database
from core.auth import CurrentUser
from repositories.exam_documents import (
    AttachmentWriteUncertain,
    DatabaseUnavailable,
    ExamAccess,
    ExamDocumentRepository,
)


USER = CurrentUser(
    id="00000000-0000-4000-8000-000000000001",
    email="instructor@example.invalid",
    role="instructor",
)
ENV = SimpleNamespace(
    SUPABASE_URL="https://example.supabase.co/",
    SUPABASE_SECRET_KEY="sb_secret_fake_test_only",
)
ACCESS = ExamAccess(exam_id=44, course_id=7)
OBJECT_KEY = "courses/7/exams/44/documents/synthetic-test.pdf"
FILENAME = "assignment.pdf"
SIZE = 300


def run(coroutine):
    return asyncio.run(coroutine)


@pytest.fixture
def postgrest(monkeypatch):
    holder = SimpleNamespace(
        rows={
            "users": [{"id": USER.id, "is_active": True}],
            "exams": [{"id": ACCESS.exam_id, "course_id": ACCESS.course_id}],
            "enrollments": [
                {
                    "course_id": ACCESS.course_id,
                    "user_id": USER.id,
                    "course_role": "instructor",
                }
            ],
        },
        requests=[],
        read_response=None,
        read_error=None,
        write_response=None,
        write_error=None,
    )

    def handler(request):
        holder.requests.append(request)
        if request.method == "GET":
            if holder.read_error is not None:
                raise holder.read_error
            if holder.read_response is not None:
                return holder.read_response
            table = request.url.path.rsplit("/", 1)[-1]
            return httpx.Response(200, json=holder.rows[table])
        assert request.method == "POST"
        assert request.url.path == "/rest/v1/exam_documents"
        if holder.write_error is not None:
            raise holder.write_error
        if holder.write_response is not None:
            return holder.write_response
        payload = json.loads(request.content)
        return httpx.Response(201, json=[{"id": 99} | payload])

    monkeypatch.setattr(
        database,
        "AsyncClient",
        functools.partial(httpx.AsyncClient, transport=httpx.MockTransport(handler)),
    )
    return holder


def repository():
    return ExamDocumentRepository(ENV)


def attach(repo=None, access=ACCESS):
    return run((repo or repository()).attach(access, USER, OBJECT_KEY, FILENAME, SIZE))


def inserted_payload():
    return {
        "exam_id": ACCESS.exam_id,
        "r2_object_key": OBJECT_KEY,
        "file_name": FILENAME,
        "content_type": "application/pdf",
        "size_bytes": SIZE,
        "uploaded_by": USER.id,
    }


@pytest.mark.parametrize(
    "env",
    [
        None,
        SimpleNamespace(),
        SimpleNamespace(SUPABASE_URL=ENV.SUPABASE_URL),
        SimpleNamespace(SUPABASE_SECRET_KEY=ENV.SUPABASE_SECRET_KEY),
        SimpleNamespace(SUPABASE_URL=ENV.SUPABASE_URL, SUPABASE_SECRET_KEY=""),
    ],
)
def test_configuration_required(env):
    with pytest.raises(DatabaseUnavailable, match="not configured"):
        ExamDocumentRepository(env)


def test_secret_key_uses_apikey_only_and_exact_filtered_reads(postgrest):
    assert run(repository().authorize(ACCESS.exam_id, USER)) == ACCESS
    assert [request.url.path for request in postgrest.requests] == [
        "/rest/v1/users",
        "/rest/v1/exams",
        "/rest/v1/enrollments",
    ]
    assert [dict(request.url.params) for request in postgrest.requests] == [
        {"id": f"eq.{USER.id}", "select": "id,is_active", "limit": "1"},
        {"id": "eq.44", "select": "id,course_id", "limit": "1"},
        {
            "course_id": "eq.7",
            "user_id": f"eq.{USER.id}",
            "course_role": "eq.instructor",
            "select": "course_id,user_id,course_role",
            "limit": "1",
        },
    ]
    for request in postgrest.requests:
        assert request.headers["apikey"] == ENV.SUPABASE_SECRET_KEY
        assert "authorization" not in request.headers


def test_legacy_service_role_header_and_secret_key_precedence(postgrest):
    legacy = SimpleNamespace(
        SUPABASE_URL=ENV.SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY="fake_legacy_service_key_only",
    )
    run(ExamDocumentRepository(legacy).authorize(ACCESS.exam_id, USER))
    assert postgrest.requests[0].headers["apikey"] == legacy.SUPABASE_SERVICE_ROLE_KEY
    assert postgrest.requests[0].headers["authorization"] == (
        "Bearer fake_legacy_service_key_only"
    )
    postgrest.requests.clear()
    both = SimpleNamespace(**vars(legacy), SUPABASE_SECRET_KEY=ENV.SUPABASE_SECRET_KEY)
    run(ExamDocumentRepository(both).authorize(ACCESS.exam_id, USER))
    assert postgrest.requests[0].headers["apikey"] == ENV.SUPABASE_SECRET_KEY
    assert "authorization" not in postgrest.requests[0].headers


def test_another_enrolled_instructor_can_attach_to_exam(postgrest):
    # Course membership grants access, independent of who created the exam.
    postgrest.rows["exams"][0]["created_by"] = "another-instructor"
    assert run(repository().authorize(ACCESS.exam_id, USER)) == ACCESS
    assert "created_by" not in postgrest.requests[1].url.params["select"]


@pytest.mark.parametrize("profiles", [[], [{"is_active": False}], [{}], [{"is_active": 1}]])
def test_missing_or_inactive_profile_is_401_and_stops_reads(postgrest, profiles):
    postgrest.rows["users"] = profiles
    with pytest.raises(HTTPException) as error:
        run(repository().authorize(ACCESS.exam_id, USER))
    assert error.value.status_code == 401
    assert error.value.headers == {"WWW-Authenticate": "Bearer"}
    assert len(postgrest.requests) == 1


def test_missing_exam_is_404_before_course_check(postgrest):
    postgrest.rows["exams"] = []
    with pytest.raises(HTTPException) as error:
        run(repository().authorize(ACCESS.exam_id, USER))
    assert error.value.status_code == 404
    assert len(postgrest.requests) == 2


@pytest.mark.parametrize(
    "exam",
    [
        {},
        {"id": 45, "course_id": 7},
        {"id": 44, "course_id": None},
        {"id": 44, "course_id": True},
        {"id": 44, "course_id": 7.0},
        {"id": 44, "course_id": "07"},
        {"id": 44, "course_id": 0},
        {"id": 44, "course_id": 9223372036854775808},
    ],
)
def test_malformed_exam_is_service_error_not_404(postgrest, exam):
    postgrest.rows["exams"] = [exam]
    with pytest.raises(DatabaseUnavailable, match="Unexpected database response"):
        run(repository().authorize(ACCESS.exam_id, USER))
    assert len(postgrest.requests) == 2


@pytest.mark.parametrize(
    "enrollments",
    [
        [],
        [{}],
        [{"course_id": 8, "user_id": USER.id, "course_role": "instructor"}],
        [{"course_id": 7, "user_id": "another-user", "course_role": "instructor"}],
        [{"course_id": 7, "user_id": USER.id, "course_role": "student"}],
        [{"course_id": 7, "user_id": USER.id, "course_role": "ta"}],
    ],
)
def test_missing_or_wrong_course_membership_is_403(postgrest, enrollments):
    postgrest.rows["enrollments"] = enrollments
    with pytest.raises(HTTPException) as error:
        run(repository().authorize(ACCESS.exam_id, USER))
    assert error.value.status_code == 403
    assert len(postgrest.requests) == 3


@pytest.mark.parametrize("status", [201, 204, 401, 403, 404, 429, 500])
def test_upstream_read_failure_is_service_error_not_permission_failure(postgrest, status):
    postgrest.read_response = httpx.Response(status, json={"message": "fake private details"})
    with pytest.raises(DatabaseUnavailable) as error:
        run(repository().authorize(ACCESS.exam_id, USER))
    assert str(error.value) == "Database service unavailable"
    assert error.value.__cause__ is None


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, content=b"not-json"),
        httpx.Response(200, json={}),
        httpx.Response(200, json=[None]),
        httpx.Response(200, json=["invalid"]),
    ],
)
def test_malformed_read_body_is_sanitized_service_error(postgrest, response):
    postgrest.read_response = response
    with pytest.raises(DatabaseUnavailable, match="^Database service unavailable$"):
        run(repository().authorize(ACCESS.exam_id, USER))


def test_read_transport_error_is_sanitized(postgrest):
    postgrest.read_error = httpx.ConnectError("fake private transport details")
    with pytest.raises(DatabaseUnavailable) as error:
        run(repository().authorize(ACCESS.exam_id, USER))
    assert str(error.value) == "Database service unavailable"
    assert error.value.__cause__ is None


@pytest.mark.parametrize("status", [200, 201])
def test_attach_reauthorizes_and_inserts_only_server_owned_metadata(postgrest, status):
    postgrest.write_response = httpx.Response(status, json=[{"id": 99} | inserted_payload()])
    result = attach()
    assert [request.method for request in postgrest.requests] == ["GET", "GET", "GET", "POST"]
    write = postgrest.requests[-1]
    assert write.headers["prefer"] == "return=representation"
    assert write.headers["apikey"] == ENV.SUPABASE_SECRET_KEY
    assert "authorization" not in write.headers
    assert json.loads(write.content) == inserted_payload()
    assert result == {
        "id": "99",
        "exam_id": "44",
        "r2_object_key": OBJECT_KEY,
        "file_name": FILENAME,
        "content_type": "application/pdf",
        "size_bytes": SIZE,
    }
    assert "uploaded_by" not in result


@pytest.mark.parametrize(
    "table, rows, status",
    [
        ("users", [{"id": USER.id, "is_active": False}], 401),
        ("exams", [], 404),
        ("enrollments", [], 403),
    ],
)
def test_revoked_access_after_upload_prevents_insert(postgrest, table, rows, status):
    repo = repository()
    access = run(repo.authorize(ACCESS.exam_id, USER))
    postgrest.rows[table] = rows
    with pytest.raises(HTTPException) as error:
        attach(repo, access)
    assert error.value.status_code == status
    assert all(request.method == "GET" for request in postgrest.requests)


def test_exam_moving_courses_during_upload_prevents_insert(postgrest):
    repo = repository()
    access = run(repo.authorize(ACCESS.exam_id, USER))
    postgrest.rows["exams"][0]["course_id"] = 8
    postgrest.rows["enrollments"][0]["course_id"] = 8
    with pytest.raises(HTTPException) as error:
        attach(repo, access)
    assert error.value.status_code == 403
    assert error.value.detail == "Exam course changed during upload"
    assert all(request.method == "GET" for request in postgrest.requests)


@pytest.mark.parametrize("status", [400, 401, 403, 404, 409, 413, 422, 429])
def test_explicit_insert_rejection_is_confirmed_failure(postgrest, status):
    postgrest.write_response = httpx.Response(status, json={"message": "fake private details"})
    with pytest.raises(DatabaseUnavailable) as error:
        attach()
    # The route can delete the new object for a confirmed rejected INSERT.
    assert not isinstance(error.value, AttachmentWriteUncertain)
    assert str(error.value) == "Attachment was not saved"
    assert len([r for r in postgrest.requests if r.method == "POST"]) == 1


@pytest.mark.parametrize("status", [500, 502, 503, 504, 408, 202, 204, 302, 307])
def test_unconfirmed_insert_http_status_preserves_object(postgrest, status):
    postgrest.write_response = httpx.Response(
        status, json={"message": "fake private response details"}
    )
    with pytest.raises(AttachmentWriteUncertain) as error:
        attach()
    # A timeout/gateway error, redirect or unexpected success cannot establish
    # whether PostgREST committed; the route must retain the uploaded object.
    assert str(error.value) == "Upload outcome could not be confirmed"
    assert error.value.__cause__ is None
    assert len([r for r in postgrest.requests if r.method == "POST"]) == 1


@pytest.mark.parametrize("error_class", [httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError])
def test_ambiguous_insert_transport_failure_preserves_object_contract(postgrest, error_class):
    postgrest.write_error = error_class("fake private transport details")
    with pytest.raises(AttachmentWriteUncertain) as error:
        attach()
    # Route maps this to 409 and must retain an object a committed row could reference.
    assert str(error.value) == "Upload outcome could not be confirmed"
    assert error.value.__cause__ is None
    assert len([r for r in postgrest.requests if r.method == "POST"]) == 1


@pytest.mark.parametrize(
    "rows",
    [
        [],
        {},
        [{"id": 99} | inserted_payload(), {"id": 100} | inserted_payload()],
        [None],
        [{"id": True} | inserted_payload()],
        [{"id": 0} | inserted_payload()],
        [{"id": 9223372036854775808} | inserted_payload()],
        [{"id": 99} | inserted_payload() | {"exam_id": 45}],
        [{"id": 99} | inserted_payload() | {"uploaded_by": "another-user"}],
        [{"id": 99} | inserted_payload() | {"r2_object_key": "unexpected-object"}],
        [{"id": 99} | inserted_payload() | {"size_bytes": SIZE + 1}],
    ],
)
def test_success_status_with_unconfirmed_insert_body_preserves_object(postgrest, rows):
    postgrest.write_response = httpx.Response(201, json=rows)
    with pytest.raises(AttachmentWriteUncertain, match="^Upload outcome could not be confirmed$"):
        attach()
    assert len([r for r in postgrest.requests if r.method == "POST"]) == 1


def test_success_status_with_invalid_json_preserves_object(postgrest):
    postgrest.write_response = httpx.Response(201, content=b"fake private invalid JSON")
    with pytest.raises(AttachmentWriteUncertain, match="^Upload outcome could not be confirmed$"):
        attach()
