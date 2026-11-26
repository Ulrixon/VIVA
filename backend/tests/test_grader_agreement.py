import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.grader_agreement as module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
TA = "00000000-0000-4000-8000-000000000003"
SECOND = "00000000-0000-4000-8000-000000000009"
EXAM = "9007199254740993"
CRITERIA = [{"id": "7", "name": "Content", "max_points": "10"}, {"id": "8", "name": "Delivery", "max_points": "5"}]
GRADERS = [{"id": TA, "full_name": "Tara Synthetic", "email": "tara@vt.edu"},
           {"id": SECOND, "full_name": None, "email": "sam@vt.edu"}]


def pair(submission, criterion, a, b):
    return {"submission_id": submission, "criterion_id": criterion, "grader_a": TA, "grader_b": SECOND,
            "points_a": a, "points_b": b}


PAIRS = [pair("21", "7", "8", "6"), pair("21", "8", "4.5", "4.5"), pair("22", "7", "10", "10")]
REPLY = {"exam_id": EXAM, "criteria": CRITERIA, "graders": GRADERS, "pairs": PAIRS}


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "instructor")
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
    app.dependency_overrides[module.grader_agreement_repository] = lambda: module.GraderAgreementRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def test_statistics_per_grader_pair(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, REPLY))
    response = client.get(f"/GraderAgreement?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["exam_id"] == EXAM and body["weighting"] == "quadratic"
    assert body["criteria"] == CRITERIA and body["graders"] == GRADERS
    [result] = body["pairs"]
    assert result["graders"] == [TA, SECOND]
    assert result["overall"]["items"] == 3
    assert result["overall"]["submissions"] == 2
    assert result["overall"]["exact_agreement"] == "0.6667"
    assert result["overall"]["mean_total_gap"] == "2"
    # Content: observed 0.04, expected (0.04 + 0.16 + 0 + 0.04) / 2 = 0.12.
    assert result["criteria"][0] == {"criterion_id": "7", "items": 2, "submissions": 2, "mean_gap": "1",
                                     "max_gap": "2", "exact_agreement": "0.5", "weighted_kappa": "0.6667"}
    assert result["criteria"][1]["weighted_kappa"] is None
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_grader_agreement"
    assert calls[0].headers["apikey"] == "sb_secret_synthetic"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": EXAM}


def test_an_exam_graded_once_has_no_pairs(client, monkeypatch):
    install_database(monkeypatch, replying(200, REPLY | {"graders": [], "pairs": []}))
    response = client.get(f"/GraderAgreement?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.json()["pairs"] == []


@pytest.mark.parametrize("query", ["", "exam_id=0", "exam_id=abc", "exam_id=9223372036854775808"])
def test_bad_requests_never_reach_the_database(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, REPLY))
    assert client.get(f"/GraderAgreement?{query}").status_code == 422
    assert calls == []


@pytest.mark.parametrize("db_status,body,status,expected", [
    (404, {"code": "PT404", "message": "Exam not found"}, 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "Grader agreement is not permitted"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or unavailable"}),
    (422, {"code": "PT422", "message": "x"}, 422, {"detail": "A positive exam ID is required"}),
    (409, {"code": "PT409", "message": "x"}, 503, {"detail": "Grader agreement service unavailable"}),
    (400, {"code": "22P02", "message": "secret detail sb_secret_synthetic"}, 503, {"detail": "Grader agreement service unavailable"}),
])
def test_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    response = client.get(f"/GraderAgreement?exam_id={EXAM}")
    assert response.status_code == status
    assert response.json() == expected
    assert (response.headers.get("www-authenticate") == "Bearer") == (status == 401)


@pytest.mark.parametrize("reply", [
    REPLY | {"exam_id": "42"},
    REPLY | {"extra": 1},
    REPLY | {"pairs": [pair("21", "7", "8.50", "6")]},
    REPLY | {"pairs": [pair("21", "7", "-1", "6")]},
    REPLY | {"pairs": [pair("21", "99", "1", "1")]},
    REPLY | {"pairs": [pair("21", "7", "11", "6")]},
    REPLY | {"pairs": [pair("21", "7", "1", "1") | {"grader_a": SECOND, "grader_b": TA}]},
    REPLY | {"graders": GRADERS[:1]},
    REPLY | {"criteria": [CRITERIA[0] | {"max_points": "0"}]},
    [REPLY],
])
def test_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    response = client.get(f"/GraderAgreement?exam_id={EXAM}")
    assert response.status_code == 503
    assert "tara" not in response.text.lower()


def test_unreachable_database_is_503(client, monkeypatch):
    def fail(request):
        raise httpx.ConnectError("down")
    install_database(monkeypatch, fail)
    assert client.get(f"/GraderAgreement?exam_id={EXAM}").status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 30. SERVER-ONLY GRADER AGREEMENT"):schema.index("-- 31. SERVER-ONLY DOUBLE GRADING READ")]
    for code in ("PT403", "PT404", "PT422"):
        assert set(re.findall(rf"ERRCODE = '{code}', MESSAGE = '([^']*)'", section)) == {module.CODES[code][2]}
