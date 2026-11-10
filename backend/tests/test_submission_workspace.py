"""Grader-only rubric/context reads; transcripts use the existing /Transcript API."""

import copy
import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.submissions as submissions_module
import repositories.submission_workspace as workspace_module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
RECORD = {
    "submission_id": "21", "exam_id": "501", "student": {
        "student_id": "22222222-2222-4222-8222-222222222222", "email": "synthetic.student@example.test", "full_name": "Synthetic Student",
    }, "status": "ready_for_grading", "error_message": None, "uploaded_at": "2026-11-09T12:00:00Z", "duration_ms": 24000,
    "has_report": False, "is_active": True, "storage": {"video_key": "PRIVATE-storage-object", "report_key": None},
}
EXAM = {"id": 501, "course_id": 9, "title": "Synthetic oral exam"}
RUBRIC = [{"id": 31, "position": 1, "name": "Explanation", "description": "Explain the reasoning.", "max_points": 5,
    "rubric_levels": [{"id": 41, "label": "Complete", "points": 5, "description": "Clear reasoning"},
                      {"id": 42, "label": "Partial", "points": 2.5, "description": None}]}]


@pytest.fixture
def client():
    # A TA can have global account role student. The reviewed SQL helper,
    # rather than the account label, checks their current course assignment.
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "student")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_database(monkeypatch, **changes):
    data = copy.deepcopy({"record": RECORD, "exam": [EXAM], "staff": True, "rubric": RUBRIC})
    data.update(changes)
    calls = []
    original = httpx.AsyncClient

    def respond(request):
        calls.append(request)
        path = request.url.path
        if path.endswith("/rpc/viva_submission_read"):
            if "read_error" in data:
                return httpx.Response(data["read_error"], json={"code": f"PT{data['read_error']}", "message": "PRIVATE-error"})
            return httpx.Response(200, json=data["record"])
        if path.endswith("/rpc/viva_submission_staff_access"):
            return httpx.Response(200, json=data["staff"])
        if "request_error" in data:
            return httpx.Response(data["request_error"], json={"message": "PRIVATE-error", "details": "PRIVATE-details"})
        if path.endswith("/exams"):
            return httpx.Response(200, json=data["exam"])
        if path.endswith("/rubric_criteria"):
            return httpx.Response(200, json=data["rubric"])
        # Transcript data and speaker changes must go through their own APIs.
        raise AssertionError(f"Unexpected synthetic database route: {path}")

    factory = lambda **kw: original(transport=httpx.MockTransport(respond), **kw)
    monkeypatch.setattr(submissions_module, "AsyncClient", factory)
    monkeypatch.setattr(workspace_module, "AsyncClient", factory)
    request = SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    app.dependency_overrides[submissions_module.submissions_repository] = lambda: submissions_module.SubmissionsRepository(request)
    app.dependency_overrides[workspace_module.submission_workspace_repository] = lambda: workspace_module.SubmissionWorkspaceRepository(request)
    return data, calls


def test_grader_workspace_reads_only_actual_rubric_and_context_without_storage_credentials(client, monkeypatch):
    _, calls = install_database(monkeypatch)
    response = client.get("/SubmissionWorkspace?submission_id=21&actor_id=untrusted")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert set(body) == {"submission_id", "exam_id", "exam_title", "status", "error_message", "rubric"}
    assert (body["submission_id"], body["exam_id"], body["exam_title"]) == ("21", "501", "Synthetic oral exam")
    assert body["rubric"]["total_points"] == "5.00"
    assert body["rubric"]["criteria"][0] == {
        "criterion_id": "31", "position": 1, "name": "Explanation", "description": "Explain the reasoning.", "max_points": "5.00",
        "levels": [{"level_id": "41", "label": "Complete", "points": "5.00", "description": "Clear reasoning"},
                   {"level_id": "42", "label": "Partial", "points": "2.50", "description": None}],
    }
    assert "PRIVATE" not in response.text and "sb_secret" not in response.text and "sample_answer" not in response.text
    assert calls[0].url.path.endswith("/rpc/viva_submission_read")
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_submission_id": "21"}
    assert calls[2].url.path.endswith("/rpc/viva_submission_staff_access")
    assert json.loads(calls[2].content) == {"p_actor_id": USER, "p_exam_id": "501", "p_course_id": "9"}
    assert all(request.headers["apikey"] == "sb_secret_synthetic" and "authorization" not in request.headers for request in calls)
    assert [request.url.path.removeprefix("/rest/v1/") for request in calls] == [
        "rpc/viva_submission_read", "exams", "rpc/viva_submission_staff_access", "rubric_criteria",
    ]


@pytest.mark.parametrize("role", ["student", "admin", "instructor"])
def test_current_course_permission_decides_instead_of_global_account_role(client, monkeypatch, role):
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, role)
    _, calls = install_database(monkeypatch, staff=False)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 403 and len(calls) == 3
    assert not any(request.url.path.endswith("rubric_criteria") for request in calls)


@pytest.mark.parametrize("status", [401, 403, 404])
def test_existing_sql_account_roster_submission_rejections_stop_before_workspace_reads(client, monkeypatch, status):
    _, calls = install_database(monkeypatch, read_error=status)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == status and len(calls) == 1
    assert "PRIVATE" not in response.text


@pytest.mark.parametrize("query", ["", "submission_id=0", "submission_id=abc", "submission_id=01", "submission_id=9223372036854775808"])
def test_invalid_id_never_reaches_database(client, monkeypatch, query):
    _, calls = install_database(monkeypatch)
    assert client.get(f"/SubmissionWorkspace?{query}").status_code == 422
    assert calls == []


def test_missing_bearer_is_401_without_a_database_call(client, monkeypatch):
    _, calls = install_database(monkeypatch)
    app.dependency_overrides.pop(current_user)
    assert client.get("/SubmissionWorkspace?submission_id=21").status_code == 401
    assert calls == []


@pytest.mark.parametrize("status", ["uploaded", "transcribing", "error", "ready_for_grading", "graded", "approved"])
def test_rubric_is_readable_independently_of_transcription_state(client, monkeypatch, status):
    install_database(monkeypatch, record=RECORD | {"status": status})
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200
    assert response.json()["status"] == status and response.json()["rubric"]["criteria"]
    assert "transcript" not in response.json()


def test_empty_rubric_is_valid_without_fabricated_criteria(client, monkeypatch):
    install_database(monkeypatch, rubric=[])
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200
    assert response.json()["rubric"] == {"total_points": "0.00", "criteria": []}


def test_bigint_identifiers_remain_exact_decimal_strings(client, monkeypatch):
    large = "9007199254740993"
    _, calls = install_database(monkeypatch, record=RECORD | {"exam_id": large}, exam=[EXAM | {"id": int(large)}],
        rubric=[RUBRIC[0] | {"id": int(large)}])
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200
    assert response.json()["exam_id"] == large and response.json()["rubric"]["criteria"][0]["criterion_id"] == large
    assert json.loads(calls[2].content)["p_exam_id"] == large


@pytest.mark.parametrize("changes", [
    {"staff": None}, {"staff": 1}, {"exam": []}, {"exam": [EXAM | {"id": 502}]},
    {"exam": [EXAM | {"course_id": 0}]}, {"exam": [EXAM | {"title": ""}]},
    {"record": RECORD | {"submission_id": "22"}},
    {"rubric": RUBRIC * 21}, {"rubric": [RUBRIC[0] | {"position": 2}]},
    {"rubric": [RUBRIC[0] | {"max_points": 1.001}]}, {"rubric": [RUBRIC[0] | {"max_points": 0}]},
    {"rubric": [RUBRIC[0] | {"max_points": "NaN"}]},
    {"rubric": [RUBRIC[0] | {"rubric_levels": []}]},
    {"rubric": [RUBRIC[0] | {"rubric_levels": [{"id": 41, "label": "Too high", "points": 6, "description": None}]}]},
    {"rubric": [RUBRIC[0] | {"rubric_levels": [RUBRIC[0]["rubric_levels"][0]] * 2}]},
])
def test_malformed_or_cross_context_database_responses_return_503(client, monkeypatch, changes):
    install_database(monkeypatch, **changes)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 503
    assert "PRIVATE" not in response.text and "rubric" not in response.json()


def test_database_error_text_is_never_echoed(client, monkeypatch):
    install_database(monkeypatch, request_error=500)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 503 and "PRIVATE" not in response.text


def test_workspace_repository_requires_server_configuration():
    with pytest.raises(Exception) as failure:
        workspace_module.SubmissionWorkspaceRepository(SimpleNamespace(scope={}))
    assert failure.value.status_code == 503
