"""Student content/readback without exposing instructor answers or storage credentials."""

import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.student_exams as exams_module
import repositories.uploads as uploads_module
from app import app
from core.auth import CurrentUser, current_user

STUDENT = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
FACTS = {"exam_found": True, "course_student": True, "rostered": True, "published": True,
         "closed": False, "has_submission": True, "allow_multiple_attempts": False}
EXAM = {"id": 41, "course_id": 12, "title": "Synthetic saved exam", "instructions": "Explain your reasoning.",
        "due_at": "2026-12-01T20:00:00Z", "is_published": True, "allow_multiple_attempts": False}
QUESTIONS = [{"id": 901, "exam_id": 41, "question_number": 1, "prompt": "Explain stacks."},
             {"id": 902, "exam_id": 41, "question_number": 2, "prompt": "Give an example."}]
SAVED = {"id": 21, "student_id": STUDENT, "exam_id": 41, "status": "transcribing",
         "uploaded_at": "2026-11-11T10:00:00Z", "report_r2_key": "private/report.pdf"}


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, "student")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install(monkeypatch, *, facts=None, exam=None, questions=None, saved=None, count=None, change=None, failure=None):
    calls = []
    eligibility_reads = 0
    selected_questions = QUESTIONS if questions is None else questions

    def handler(request):
        nonlocal eligibility_reads
        calls.append(request)
        assert request.headers["apikey"] == "sb_secret_synthetic"
        if request.url.path.endswith("/viva_upload_eligibility"):
            eligibility_reads += 1
            assert json.loads(request.content) == {"p_actor_id": STUDENT, "p_exam_id": 41}
            return httpx.Response(200, json=change if change is not None and eligibility_reads == 2 else FACTS if facts is None else facts)
        if failure:
            raise httpx.ConnectError("PRIVATE unavailable", request=request)
        assert request.headers["prefer"] == "count=exact"
        if request.url.path.endswith("/exams"):
            assert request.url.params["id"] == "eq.41"
            return httpx.Response(200, json=[EXAM if exam is None else exam])
        if request.url.path.endswith("/questions"):
            assert request.url.params["exam_id"] == "eq.41"
            assert request.url.params["select"] == "id,exam_id,question_number,prompt"
            total = len(selected_questions) if count is None else count
            interval = f"0-{len(selected_questions) - 1}" if selected_questions else "*"
            return httpx.Response(200, json=selected_questions, headers={"Content-Range": f"{interval}/{total}"})
        if request.url.path.endswith("/submissions"):
            assert request.url.params["student_id"] == f"eq.{STUDENT}"
            assert request.url.params["exam_id"] == "eq.41"
            assert request.url.params["is_active"] == "eq.true"
            return httpx.Response(200, json=[SAVED] if saved is None else saved)
        pytest.fail("Unexpected data access")

    original = httpx.AsyncClient
    for module in (exams_module, uploads_module):
        monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    env = SimpleNamespace(SUPABASE_URL="https://db.example", SUPABASE_SECRET_KEY="sb_secret_synthetic")
    request = SimpleNamespace(scope={"env": env})
    app.dependency_overrides[exams_module.student_exams_repository] = lambda: exams_module.StudentExamsRepository(request)
    app.dependency_overrides[uploads_module.uploads_repository] = lambda: uploads_module.UploadsRepository(request)
    return calls


def test_safe_saved_content_and_real_submission_readback(client, monkeypatch):
    calls = install(monkeypatch, exam=EXAM | {"rubric": "PRIVATE", "sample_answers": "PRIVATE"},
                    questions=[QUESTIONS[1] | {"sample_answer": "PRIVATE"}, QUESTIONS[0]])
    response = client.get(f"/StudentExamSubmission?exam_id=41&student_id={OTHER}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body == {"student_id": STUDENT, "exam_id": "41", "course_id": "12", "title": EXAM["title"],
                    "due_at": "2026-12-01T20:00:00Z", "instructions": EXAM["instructions"],
                    "allow_multiple_attempts": False, "can_submit": False,
                    "questions": [{"question_id": "901", "prompt": "Explain stacks."}, {"question_id": "902", "prompt": "Give an example."}],
                    "submission": {"submission_id": "21", "status": "transcribing", "submitted_at": SAVED["uploaded_at"], "has_report": True}}
    assert "PRIVATE" not in response.text and "private/" not in response.text and "sb_secret" not in response.text
    assert len(calls) == 5


def test_first_attempt_enabled_and_no_saved_submission(client, monkeypatch):
    install(monkeypatch, facts=FACTS | {"has_submission": False}, saved=[])
    body = client.get("/StudentExamSubmission?exam_id=41").json()
    assert body["can_submit"] is True and body["submission"] is None


def test_saved_exam_title_uses_the_existing_255_character_contract(client, monkeypatch):
    install(monkeypatch, exam=EXAM | {"title": "x" * 255})
    response = client.get("/StudentExamSubmission?exam_id=41")
    assert response.status_code == 200 and len(response.json()["title"]) == 255


def test_closed_exam_can_be_reviewed_but_not_submitted(client, monkeypatch):
    install(monkeypatch, facts=FACTS | {"closed": True})
    body = client.get("/StudentExamSubmission?exam_id=41").json()
    assert body["can_submit"] is False and body["submission"]["submission_id"] == "21"


def test_saved_work_can_be_reviewed_after_questions_are_removed(client, monkeypatch):
    install(monkeypatch, questions=[])
    response = client.get("/StudentExamSubmission?exam_id=41")
    assert response.status_code == 200
    assert response.json()["questions"] == []
    assert response.json()["can_submit"] is False
    assert response.json()["submission"]["submission_id"] == "21"


def test_new_response_requires_saved_questions(client, monkeypatch):
    install(monkeypatch, facts=FACTS | {"has_submission": False}, questions=[], saved=[])
    assert client.get("/StudentExamSubmission?exam_id=41").status_code == 503


@pytest.mark.parametrize("fact,status", [("exam_found", 404), ("course_student", 403), ("rostered", 403), ("published", 403)])
def test_denied_before_any_content_read(client, monkeypatch, fact, status):
    calls = install(monkeypatch, facts=FACTS | {fact: False})
    response = client.get("/StudentExamSubmission?exam_id=41")
    assert response.status_code == status and len(calls) == 1


def test_missing_exam_uses_sparse_real_sql_response(client, monkeypatch):
    calls = install(monkeypatch, facts={"exam_found": False})
    response = client.get("/StudentExamSubmission?exam_id=41")
    assert response.status_code == 404 and len(calls) == 1


def test_roster_revoked_during_read_clears_content(client, monkeypatch):
    calls = install(monkeypatch, change=FACTS | {"rostered": False})
    response = client.get("/StudentExamSubmission?exam_id=41")
    assert response.status_code == 403 and len(calls) == 5
    assert "Explain stacks" not in response.text


@pytest.mark.parametrize("role", ["instructor", "admin", "ta"])
def test_nonstudents_denied_before_data(client, monkeypatch, role):
    calls = install(monkeypatch)
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, role)
    assert client.get("/StudentExamSubmission?exam_id=41").status_code == 403 and not calls


def test_requires_real_authentication():
    with TestClient(app) as client:
        assert client.get("/StudentExamSubmission?exam_id=41").status_code == 401


@pytest.mark.parametrize("overrides", [
    {"exam": EXAM | {"id": 42}}, {"exam": EXAM | {"is_published": False}},
    {"exam": EXAM | {"due_at": "not-a-date"}},
    {"exam": EXAM | {"instructions": 0}},
    {"questions": [QUESTIONS[0] | {"exam_id": 42}]}, {"questions": [QUESTIONS[0], QUESTIONS[0]]},
    {"questions": [QUESTIONS[0] | {"question_number": 0}]}, {"questions": [QUESTIONS[0] | {"prompt": None}]},
    {"saved": [SAVED | {"student_id": OTHER}]}, {"saved": [SAVED | {"exam_id": 42}]},
    {"saved": [SAVED | {"status": "invented"}]}, {"saved": [SAVED, SAVED]},
    {"facts": FACTS | {"closed": "false"}}, {"count": 1001}, {"count": 3}, {"failure": True},
])
def test_bad_or_incomplete_upstream_data_fails_closed(client, monkeypatch, overrides):
    install(monkeypatch, **overrides)
    response = client.get("/StudentExamSubmission?exam_id=41")
    assert response.status_code == 503
    assert "Explain stacks" not in response.text and "PRIVATE" not in response.text


@pytest.mark.parametrize("value", ["0", "-1", "bad", "9223372036854775808"])
def test_invalid_id_has_no_data_reads(client, monkeypatch, value):
    calls = install(monkeypatch)
    assert client.get(f"/StudentExamSubmission?exam_id={value}").status_code in (400, 422)
    assert not calls
