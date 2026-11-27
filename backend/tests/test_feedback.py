"""Task 16.1: GET /Feedback. Synthetic identities only; the database and R2 are mocked."""

import json
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.feedback as module
from app import app
from core.auth import CurrentUser, current_user
from storage.view_links import ViewLinkSigner, view_link_signer

USER = "11111111-1111-4111-8111-111111111111"
NOW = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
KEY = "courses/1/exams/501/submissions/21/video.webm"
PENDING = {"student_id": USER, "exam_id": "501", "submission_id": "21", "approved": False}
CRITERIA = [
    {"criterion_id": "11", "name": "Reasoning", "score": "3.5", "max_points": "4", "comment": "Explain the mechanism.", "evidence_start_ms": 5000},
    {"criterion_id": "12", "name": "Delivery", "score": "6", "max_points": "6", "comment": None, "evidence_start_ms": None},
]
APPROVED = {**PENDING, "approved": True, "final_comment": None, "criteria": CRITERIA, "storage": {"video_key": KEY}}


def signer():
    return ViewLinkSigner("https://account.r2.cloudflarestorage.com", "key-id", "secret",
                          "viva-dev-recordings", "viva-dev-reports", clock=lambda: NOW)


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "student")
    app.dependency_overrides[view_link_signer] = signer
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_database(monkeypatch, status, body):
    calls = []
    original = httpx.AsyncClient

    def handler(request):
        calls.append(request)
        return httpx.Response(status, json=body)

    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    app.dependency_overrides[module.feedback_repository] = lambda: module.FeedbackRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def test_pending_reply_has_no_grades(client, monkeypatch):
    calls = install_database(monkeypatch, 200, PENDING)
    response = client.get("/Feedback?submission_id=21")
    assert response.status_code == 200
    assert response.json() == PENDING
    assert response.headers["cache-control"] == "no-store"
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_student_feedback"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_submission_id": "21"}


@pytest.mark.parametrize("key,mime", [(KEY, "video/webm"), (KEY.replace(".webm", ".mp4"), "video/mp4")])
def test_approved_reply_is_signed(client, monkeypatch, key, mime):
    install_database(monkeypatch, 200, {**APPROVED, "storage": {"video_key": key}})
    response = client.get("/Feedback?submission_id=21")
    assert response.status_code == 200
    body = response.json()
    video = body.pop("video")
    assert body == {k: v for k, v in APPROVED.items() if k != "storage"}
    assert video["url"].startswith(f"https://account.r2.cloudflarestorage.com/viva-dev-recordings/{key}?")
    assert video["expires_at"] == "2026-12-01T12:15:00Z"
    assert video["mime_type"] == mime
    assert key not in response.text.replace(video["url"], "")
    assert response.headers["cache-control"] == "no-store"


def test_approved_without_signer_is_503(client, monkeypatch):
    install_database(monkeypatch, 200, APPROVED)
    app.dependency_overrides[view_link_signer] = lambda: None
    response = client.get("/Feedback?submission_id=21")
    assert response.status_code == 503
    assert response.json() == {"detail": "Feedback video links are not available", "code": "view_links_unavailable"}


def test_pending_without_signer_still_answers(client, monkeypatch):
    install_database(monkeypatch, 200, PENDING)
    app.dependency_overrides[view_link_signer] = lambda: None
    assert client.get("/Feedback?submission_id=21").json() == PENDING


@pytest.mark.parametrize("status,body,expected,code", [
    (403, {"code": "PT403", "message": "Feedback access is not permitted"}, 403, None),
    (404, {"code": "PT404", "message": "Submission not found"}, 404, "submission_not_found"),
    (401, {"code": "PT401", "message": "Account is inactive or missing"}, 401, None),
    (409, {"code": "PT409", "message": "Approved grades are incomplete"}, 409, "grades_incomplete"),
    (409, {"code": "PT409", "message": "Something else"}, 503, None),
    (500, {"code": "XX000", "message": "boom"}, 503, None),
])
def test_errors_pass_through(client, monkeypatch, status, body, expected, code):
    install_database(monkeypatch, status, body)
    response = client.get("/Feedback?submission_id=21")
    assert response.status_code == expected
    assert response.json().get("code") == code
    if expected == 401:
        assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("reply", [
    {**PENDING, "submission_id": "22"},
    {**PENDING, "criteria": CRITERIA},
    {k: v for k, v in APPROVED.items() if k != "storage"},
    {**APPROVED, "criteria": [{**CRITERIA[0], "score": "-1"}]},
    {**APPROVED, "storage": {"video_key": "/absolute"}},
])
def test_malformed_reply_is_503(client, monkeypatch, reply):
    install_database(monkeypatch, 200, reply)
    assert client.get("/Feedback?submission_id=21").status_code == 503


@pytest.mark.parametrize("value", ["0", "abc", "9223372036854775808"])
def test_invalid_id_is_422(client, monkeypatch, value):
    calls = install_database(monkeypatch, 200, PENDING)
    assert client.get(f"/Feedback?submission_id={value}").status_code == 422
    assert calls == []
