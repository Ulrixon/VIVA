"""Real route/service/repository chain with synthetic, intercepted PostgREST."""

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
TRANSCRIPT = {"submission_id": 21, "attempts": 1, "speakers_swapped": False, "completed_at": "2026-11-09T12:05:00Z"}
SEGMENTS = [
    {"id": 101, "submission_id": 21, "segment_no": 1, "start_ms": 0, "end_ms": 4000, "raw_speaker": "SPEAKER_00", "speaker": "examiner", "speaker_confidence": None, "text": "Explain your answer."},
    {"id": 102, "submission_id": 21, "segment_no": 2, "start_ms": 4000, "end_ms": 12000, "raw_speaker": "SPEAKER_01", "speaker": "student", "speaker_confidence": 0.8, "text": "Here is my reasoning."},
]


@pytest.fixture
def client():
    # A TA has global account role student; the existing SQL helper decides
    # their current course/assignment permission, not this account role.
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "student")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_database(monkeypatch, **changes):
    data = copy.deepcopy({"record": RECORD, "exam": [EXAM], "staff": True, "rubric": RUBRIC, "transcripts": [TRANSCRIPT], "segments": SEGMENTS})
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
        if path.endswith("/transcripts"):
            return httpx.Response(200, json=data["transcripts"])
        if path.endswith("/transcript_segments"):
            offset = int(request.url.params["offset"])
            size = data.get("server_page_cap", 1000)
            if "metadata_change_during_segments" in data:
                data["transcripts"][0].update(data["metadata_change_during_segments"])
            return httpx.Response(200, json=data["segments"][offset:offset + size])
        raise AssertionError(f"Unexpected synthetic database route: {path}")

    factory = lambda **kw: original(transport=httpx.MockTransport(respond), **kw)
    monkeypatch.setattr(submissions_module, "AsyncClient", factory)
    monkeypatch.setattr(workspace_module, "AsyncClient", factory)
    request = SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    app.dependency_overrides[submissions_module.submissions_repository] = lambda: submissions_module.SubmissionsRepository(request)
    app.dependency_overrides[workspace_module.submission_workspace_repository] = lambda: workspace_module.SubmissionWorkspaceRepository(request)
    return data, calls


def test_grader_workspace_reads_actual_rubric_and_mapped_transcript_without_storage_credentials(client, monkeypatch):
    _, calls = install_database(monkeypatch)
    response = client.get("/SubmissionWorkspace?submission_id=21&actor_id=untrusted")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert set(body) == {"submission_id", "exam_id", "exam_title", "status", "error_message", "rubric", "transcript"}
    assert (body["submission_id"], body["exam_id"], body["exam_title"]) == ("21", "501", "Synthetic oral exam")
    assert body["rubric"]["total_points"] == "5.00"
    criterion = body["rubric"]["criteria"][0]
    assert criterion == {"criterion_id": "31", "position": 1, "name": "Explanation", "description": "Explain the reasoning.", "max_points": "5.00",
        "levels": [{"level_id": "41", "label": "Complete", "points": "5.00", "description": "Clear reasoning"},
                   {"level_id": "42", "label": "Partial", "points": "2.50", "description": None}]}
    transcript = body["transcript"]
    assert transcript["status"] == "ready" and transcript["attempts"] == 1 and transcript["speakers_swapped"] is False
    assert transcript["segments"][0] == {key: value for key, value in SEGMENTS[0].items() if key not in ("id", "submission_id")} | {"segment_id": "101"}
    assert transcript["segments"][1]["speaker"] == "student"
    assert "PRIVATE" not in response.text and "sb_secret" not in response.text and "sample_answer" not in response.text
    assert calls[0].url.path.endswith("/rpc/viva_submission_read")
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_submission_id": "21"}
    assert calls[2].url.path.endswith("/rpc/viva_submission_staff_access")
    assert json.loads(calls[2].content) == {"p_actor_id": USER, "p_exam_id": "501", "p_course_id": "9"}
    assert all(request.headers["apikey"] == "sb_secret_synthetic" and "authorization" not in request.headers for request in calls)
    assert all(request.method == "GET" or request.url.path.endswith(("viva_submission_read", "viva_submission_staff_access")) for request in calls)


@pytest.mark.parametrize("role", ["student", "admin", "instructor"])
def test_current_course_permission_decides_instead_of_global_account_role(client, monkeypatch, role):
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, role)
    _, calls = install_database(monkeypatch, staff=False)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 403
    assert len(calls) == 3
    assert not any(request.url.path.endswith(("rubric_criteria", "transcripts", "transcript_segments")) for request in calls)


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


@pytest.mark.parametrize("status,expected", [("uploaded", "pending"), ("transcribing", "processing"), ("error", "failed"), ("ready_for_grading", "unavailable"), ("graded", "unavailable"), ("approved", "unavailable")])
def test_no_transcript_has_explicit_state_instead_of_fabricated_segments(client, monkeypatch, status, expected):
    _, calls = install_database(monkeypatch, record=RECORD | {"status": status}, transcripts=[])
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200
    assert response.json()["transcript"] == {"status": expected, "speakers_swapped": False, "attempts": 0, "completed_at": None, "segments": []}
    assert not any(request.url.path.endswith("/transcript_segments") for request in calls)


def test_incomplete_transcription_does_not_expose_partial_segments(client, monkeypatch):
    _, calls = install_database(monkeypatch, record=RECORD | {"status": "transcribing"}, transcripts=[TRANSCRIPT | {"completed_at": None}])
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200 and response.json()["transcript"]["status"] == "processing"
    assert response.json()["transcript"]["segments"] == []
    assert not any(request.url.path.endswith("/transcript_segments") for request in calls)


def test_completed_empty_transcript_is_unavailable_but_empty_rubric_is_valid(client, monkeypatch):
    install_database(monkeypatch, rubric=[], segments=[])
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200
    assert response.json()["rubric"] == {"total_points": "0.00", "criteria": []}
    assert response.json()["transcript"]["status"] == "unavailable"


def test_server_page_cap_below_1000_does_not_truncate_a_transcript(client, monkeypatch):
    _, calls = install_database(monkeypatch, server_page_cap=1)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200 and len(response.json()["transcript"]["segments"]) == 2
    assert [request.url.params["offset"] for request in calls if request.url.path.endswith("/transcript_segments")] == ["0", "1", "2"]


def test_all_pages_after_1000_segments_are_included(client, monkeypatch):
    segments = [SEGMENTS[0] | {"id": i + 1, "segment_no": i + 1, "start_ms": i * 10, "end_ms": i * 10 + 10} for i in range(1001)]
    _, calls = install_database(monkeypatch, segments=segments)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 200 and len(response.json()["transcript"]["segments"]) == 1001
    assert [request.url.params["offset"] for request in calls if request.url.path.endswith("/transcript_segments")] == ["0", "1000", "1001"]


@pytest.mark.parametrize("change", [
    {"speakers_swapped": True},
    {"attempts": 2},
    {"completed_at": "2026-11-09T12:06:00Z"},
])
def test_speaker_swap_or_metadata_change_during_pages_rejects_mixed_transcript(client, monkeypatch, change):
    _, calls = install_database(monkeypatch, server_page_cap=1, metadata_change_during_segments=change)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 503
    assert response.json() == {"detail": "The transcript changed while loading. Reload the workspace"}
    assert sum(request.url.path.endswith("/transcripts") for request in calls) == 2
    assert "segments" not in response.json()
    # The endpoint reports the inconsistent read; it does not spin in an
    # automatic retry loop while another grader is changing the mapping.
    assert sum(request.url.path.endswith("/transcript_segments") for request in calls) == 3


def test_oversized_transcript_is_rejected_not_silently_truncated(client, monkeypatch):
    monkeypatch.setattr(workspace_module, "MAX_SEGMENTS", 1)
    install_database(monkeypatch)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 503
    assert "segments" not in response.json()


@pytest.mark.parametrize("changes", [
    {"staff": None}, {"staff": 1}, {"exam": []}, {"exam": [EXAM | {"id": 502}]},
    {"record": RECORD | {"submission_id": "22"}},
    {"rubric": RUBRIC * 21}, {"rubric": [RUBRIC[0] | {"position": 2}]},
    {"rubric": [RUBRIC[0] | {"max_points": 1.001}]},
    {"rubric": [RUBRIC[0] | {"rubric_levels": [{"id": 41, "label": "Too high", "points": 6, "description": None}]}]},
    {"transcripts": [TRANSCRIPT | {"submission_id": 22}]}, {"transcripts": [TRANSCRIPT | {"attempts": -1}]},
    {"transcripts": [TRANSCRIPT | {"completed_at": "invalid"}]},
    {"segments": [SEGMENTS[0], SEGMENTS[1] | {"id": 101}]},
    {"segments": [SEGMENTS[0], SEGMENTS[1] | {"segment_no": 3}]},
    {"segments": [SEGMENTS[0] | {"submission_id": 22}]},
    {"segments": [SEGMENTS[0] | {"speaker": "instructor"}]},
    {"segments": [SEGMENTS[0] | {"end_ms": 0}]},
    {"segments": [SEGMENTS[0] | {"text": "   "}]},
    {"segments": [SEGMENTS[0] | {"speaker_confidence": 1.5}]},
])
def test_malformed_cross_context_or_partial_database_responses_return_503(client, monkeypatch, changes):
    install_database(monkeypatch, **changes)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 503
    assert "PRIVATE" not in response.text and "segments" not in response.json()


def test_database_error_text_is_never_echoed(client, monkeypatch):
    install_database(monkeypatch, request_error=500)
    response = client.get("/SubmissionWorkspace?submission_id=21")
    assert response.status_code == 503 and "PRIVATE" not in response.text


def test_workspace_repository_requires_server_configuration():
    with pytest.raises(Exception) as failure:
        workspace_module.SubmissionWorkspaceRepository(SimpleNamespace(scope={}))
    assert failure.value.status_code == 503
