"""Tasks 20.2 and 20.4: GET /DoubleGrading, blind until both graders finish, and who may read it."""

import copy
import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.double_grading as module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
SECOND = "00000000-0000-4000-8000-000000000009"
SUBMISSION = "21"
CRITERIA = [{"id": "7", "name": "Content", "max_points": "10"}, {"id": "8", "name": "Delivery", "max_points": "5"}]


def score(criterion, points, comment=None):
    return {"criterion_id": criterion, "points": points, "decision": "overridden", "comment": comment,
            "ai_suggestion_id": None, "updated_at": "2026-11-21T15:04:05Z"}


def grader(grader_id, role, *, caller=False, finished=True, hidden=False, scores=None, intervals=None):
    return {"grader_id": grader_id, "full_name": None, "email": "synthetic@vt.edu", "role": role, "is_caller": caller,
            "finished": finished, "hidden": hidden,
            "scores": None if hidden else (scores if scores is not None else [score("7", "8"), score("8", "4")]),
            "intervals": None if hidden else (intervals or [])}


def reply(*graders, complete=False, double_graded=True):
    return {"submission_id": SUBMISSION, "exam_id": "9", "double_graded": double_graded, "complete": complete,
            "criteria": CRITERIA, "graders": list(graders)}


# The caller is the main grader; the second grader has not finished, so their scores are hidden.
BLIND = reply(grader(USER, "main", caller=True), grader(SECOND, "second", finished=False, hidden=True))
REVEALED = reply(
    grader(USER, "main", caller=True, intervals=[{"start_ms": 1000, "end_ms": 2500, "criterion_id": "7", "note": "Evidence"}]),
    grader(SECOND, "second", scores=[score("7", "6", "Second grader comment"), score("8", "5")]),
    complete=True,
)


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "ta")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_database(monkeypatch, handler):
    calls = []
    original = httpx.AsyncClient

    def record(request):
        calls.append(request)
        return handler(request)

    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(record), **kw))
    app.dependency_overrides[module.double_grading_repository] = lambda: module.DoubleGradingRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def test_blind_reply_is_passed_on(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, BLIND))
    response = client.get(f"/DoubleGrading?submission_id={SUBMISSION}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == BLIND
    other = response.json()["graders"][1]
    assert other["hidden"] is True and other["scores"] is None and other["intervals"] is None
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_double_grading_read"
    assert calls[0].headers["apikey"] == "sb_secret_synthetic"
    # The caller comes only from the token.
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_submission_id": SUBMISSION}


def test_complete_reply_shows_both_graders(client, monkeypatch):
    install_database(monkeypatch, replying(200, REVEALED))
    body = client.get(f"/DoubleGrading?submission_id={SUBMISSION}").json()
    assert body["complete"] is True
    assert [g["scores"][0]["points"] for g in body["graders"]] == ["8", "6"]
    assert body["graders"][0]["intervals"][0]["note"] == "Evidence"


def test_instructor_who_is_not_a_grader_sees_both_before_complete(client, monkeypatch):
    unfinished = reply(grader(SECOND, "main"), grader("00000000-0000-4000-8000-000000000004", "second", finished=False,
                                                       scores=[score("7", "3")]))
    install_database(monkeypatch, replying(200, unfinished))
    assert client.get(f"/DoubleGrading?submission_id={SUBMISSION}").status_code == 200


def leaked():
    # The other grader's scores are shown although the second grader has not finished.
    body = copy.deepcopy(BLIND)
    body["graders"][1].update(hidden=False, scores=[score("7", "6")], intervals=[])
    return body


def mutated(change):
    body = copy.deepcopy(REVEALED)
    change(body)
    return body


@pytest.mark.parametrize("body", [
    leaked(),
    # Hidden but still carrying scores.
    mutated(lambda b: (b.update(complete=False), b["graders"][1].update(hidden=True, finished=False))),
    # Complete although a grader has not finished.
    mutated(lambda b: b["graders"][1].update(finished=False, scores=[score("7", "6")])),
    # Complete without a second grader.
    mutated(lambda b: b.update(double_graded=False)),
    # The caller's own scores hidden.
    mutated(lambda b: (b.update(complete=False), b["graders"][0].update(hidden=True, scores=None, intervals=None))),
    # Someone else marked as the caller.
    mutated(lambda b: b["graders"][1].update(is_caller=True)),
    # Two main graders.
    mutated(lambda b: b["graders"][1].update(role="main")),
    # The same grader twice.
    mutated(lambda b: b["graders"].append(copy.deepcopy(b["graders"][0]))),
    # A score above the criterion's maximum, or for another exam's criterion, or twice for one criterion.
    mutated(lambda b: b["graders"][1]["scores"][1].update(points="5.5")),
    mutated(lambda b: b["graders"][1]["scores"][1].update(criterion_id="99")),
    mutated(lambda b: b["graders"][1]["scores"].append(score("8", "1"))),
    # finished does not match the scores.
    mutated(lambda b: b["graders"][1]["scores"].pop()),
    # An interval ending before it starts.
    mutated(lambda b: b["graders"][0]["intervals"][0].update(end_ms=500)),
    # Another submission, or an extra field.
    mutated(lambda b: b.update(submission_id="22")),
    mutated(lambda b: b.update(note="extra")),
    mutated(lambda b: b["graders"][0].update(password="never")),
    None,
    [],
])
def test_unexpected_replies_are_refused(client, monkeypatch, body):
    install_database(monkeypatch, replying(200, body))
    response = client.get(f"/DoubleGrading?submission_id={SUBMISSION}")
    assert response.status_code == 503
    assert response.json() == {"detail": "Unexpected double grading response"}


@pytest.mark.parametrize(("code", "status", "body"), [
    ("PT401", 401, {"detail": "Account is inactive or unavailable"}),
    ("PT403", 403, {"detail": "Double grading is not permitted"}),
    ("PT404", 404, {"detail": "Submission not found", "code": "submission_not_found"}),
    ("PT422", 422, {"detail": "A positive submission ID is required"}),
])
def test_database_codes_are_mapped_without_echoing_messages(client, monkeypatch, code, status, body):
    install_database(monkeypatch, replying(status, {"code": code, "message": "secret database text"}))
    response = client.get(f"/DoubleGrading?submission_id={SUBMISSION}")
    assert response.status_code == status
    assert response.json() == body
    assert "secret" not in response.text


@pytest.mark.parametrize(("status", "body"), [
    (403, {"code": "PT404", "message": "x"}),  # code and status disagree
    (500, {"code": "XX000", "message": "boom"}),
    (400, "not json object"),
])
def test_other_database_errors_are_unavailable(client, monkeypatch, status, body):
    install_database(monkeypatch, replying(status, body))
    response = client.get(f"/DoubleGrading?submission_id={SUBMISSION}")
    assert response.status_code == 503
    assert response.json() == {"detail": "Double grading service unavailable"}


def test_database_down_is_unavailable(client, monkeypatch):
    def down(request):
        raise httpx.ConnectError("down")

    install_database(monkeypatch, down)
    assert client.get(f"/DoubleGrading?submission_id={SUBMISSION}").status_code == 503


@pytest.mark.parametrize("query", ["", "?submission_id=0", "?submission_id=abc", "?submission_id=-1",
                                   "?submission_id=9223372036854775808"])
def test_bad_ids_are_refused_before_the_database(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, BLIND))
    assert client.get(f"/DoubleGrading{query}").status_code == 422
    assert calls == []


def test_unconfigured_service_is_unavailable(client):
    app.dependency_overrides[module.double_grading_repository] = lambda: module.DoubleGradingRepository(
        SimpleNamespace(scope={"env": SimpleNamespace()}))
    response = client.get(f"/DoubleGrading?submission_id={SUBMISSION}")
    assert response.status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 31. SERVER-ONLY DOUBLE GRADING READ"):schema.index("-- 32. SERVER-ONLY ADMINISTRATION")]
    for code in ("PT403", "PT404", "PT422"):
        assert set(re.findall(rf"ERRCODE = '{code}', MESSAGE = '([^']*)'", section)) == {module.CODES[code][2]}


def test_disagreement_endpoint_returns_only_completed_pairs_to_the_course_instructor(client, monkeypatch):
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "instructor")
    pair = {"submission_id": SUBMISSION, "student": "Demo learner", "grader_a": SECOND, "grader_b": USER, "gap": "1"}
    data = {"exam_id": "9", "pairs": [pair], "detail": REVEALED, "citations": []}
    calls = install_database(monkeypatch, lambda request: httpx.Response(200, json=data))
    response = client.get("/GradingDisagreements?exam_id=9&submission_id=21")
    assert response.status_code == 200 and response.json() == data
    assert response.headers["cache-control"] == "no-store"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": "9", "p_submission_id": "21"}
    for detail in (BLIND, {**REVEALED, "exam_id": "10"}):
        data["detail"] = detail
        denied = client.get("/GradingDisagreements?exam_id=9&submission_id=21")
        assert denied.status_code == 503 and "Second grader comment" not in denied.text
