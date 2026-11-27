import json
import re
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.ta_drift as module
from app import app
from core.auth import CurrentUser, current_user
from services.ta_drift import compare

USER = "11111111-1111-4111-8111-111111111111"
TA = "00000000-0000-4000-8000-000000000003"
QUIET = "00000000-0000-4000-8000-000000000004"
EXAM = "9007199254740993"
CRITERIA = [{"id": "7", "name": "Content", "max_points": "10"}, {"id": "8", "name": "Delivery", "max_points": "5"}]


def totals(criterion, scores, total):
    return {"criterion_id": criterion, "scores": scores, "total": total}


# Instructors: content 6, 6, 7 (mean 6.3333); delivery 4, 4, 4 (mean 4).
INSTRUCTORS = [totals("7", 3, "19"), totals("8", 3, "12")]
# Tara: content 8, 8, 9 (mean 8.3333, gap 2 > 1: alert); delivery 4.5 x3 (gap 0.5 = threshold: ok).
TARA = {"id": TA, "full_name": "Tara Synthetic", "email": "tara@vt.edu",
        "criteria": [totals("7", 3, "25"), totals("8", 3, "13.5")]}
QUIET_TA = {"id": QUIET, "full_name": None, "email": "quinn@vt.edu", "criteria": [totals("7", 2, "20")]}
REPLY = {"exam_id": EXAM, "viewer_role": "instructor", "criteria": CRITERIA, "instructors": INSTRUCTORS,
         "tas": [TARA, QUIET_TA]}


def as_user(user_id, role="instructor"):
    app.dependency_overrides[current_user] = lambda: CurrentUser(user_id, None, role)


@pytest.fixture
def client():
    as_user(USER)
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
    app.dependency_overrides[module.ta_drift_repository] = lambda: module.TaDriftRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def test_instructor_sees_every_ta_with_alerts(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, REPLY))
    response = client.get(f"/TaDrift?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert (body["exam_id"], body["viewer_role"], body["threshold_ratio"], body["min_scores"]) == (EXAM, "instructor", "0.1", 3)
    assert body["criteria"] == [
        CRITERIA[0] | {"threshold": "1", "instructors": {"scores": 3, "mean": "6.3333"}},
        CRITERIA[1] | {"threshold": "0.5", "instructors": {"scores": 3, "mean": "4"}},
    ]
    tara, quiet = body["tas"]
    assert tara == {"id": TA, "full_name": "Tara Synthetic", "email": "tara@vt.edu", "alerts": 1, "criteria": [
        {"criterion_id": "7", "scores": 3, "mean": "8.3333", "gap": "2", "status": "alert"},
        {"criterion_id": "8", "scores": 3, "mean": "4.5", "gap": "0.5", "status": "ok"},
    ]}
    # Two scores are not enough; a criterion with no scores has no mean or gap.
    assert quiet["alerts"] == 0
    assert quiet["criteria"] == [
        {"criterion_id": "7", "scores": 2, "mean": "10", "gap": "3.6667", "status": "not_enough_scores"},
        {"criterion_id": "8", "scores": 0, "mean": None, "gap": None, "status": "not_enough_scores"},
    ]
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_ta_drift_read"
    assert calls[0].headers["apikey"] == "sb_secret_synthetic"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": EXAM}


def test_ta_sees_only_themselves(client, monkeypatch):
    as_user(TA, "student")  # a TA's account role may be student
    install_database(monkeypatch, replying(200, REPLY | {"viewer_role": "ta", "tas": [TARA]}))
    response = client.get(f"/TaDrift?exam_id={EXAM}")
    assert response.status_code == 200
    body = response.json()
    assert body["viewer_role"] == "ta"
    assert [ta["id"] for ta in body["tas"]] == [TA]
    assert body["tas"][0]["alerts"] == 1


@pytest.mark.parametrize("ta,instructors,gap,status", [
    ((3, "22"), (3, "19"), "1", "ok"),                    # exactly the threshold (10% of 10) is not an alert
    ((3, "22.03"), (3, "19"), "1.01", "alert"),
    ((3, "16"), (3, "19"), "-1", "ok"),                   # below the instructors works the same way
    ((3, "15.97"), (3, "19"), "-1.01", "alert"),
    ((3, "30"), (2, "12"), "4", "not_enough_scores"),     # fewer than 3 instructor scores
    ((2, "20"), (3, "12"), "6", "not_enough_scores"),     # fewer than 3 TA scores
])
def test_alert_only_when_the_gap_is_more_than_ten_percent(ta, instructors, gap, status):
    result = compare((ta[0], Decimal(ta[1])), (instructors[0], Decimal(instructors[1])), Decimal("10"))
    assert (result["gap"], result["status"]) == (gap, status)


def test_a_corrected_score_clears_the_alert(client, monkeypatch):
    """Nothing is stored: the alert follows the scores on every read."""
    install_database(monkeypatch, replying(200, REPLY))
    assert client.get(f"/TaDrift?exam_id={EXAM}").json()["tas"][0]["alerts"] == 1
    # The TA lowers one content score from 9 to 6: mean 7.3333, gap 1, no longer more than 1.
    corrected = TARA | {"criteria": [totals("7", 3, "22"), TARA["criteria"][1]]}
    install_database(monkeypatch, replying(200, REPLY | {"tas": [corrected]}))
    assert client.get(f"/TaDrift?exam_id={EXAM}").json()["tas"][0]["alerts"] == 0


def test_no_tas_and_no_instructor_scores(client, monkeypatch):
    install_database(monkeypatch, replying(200, REPLY | {"instructors": [], "tas": []}))
    body = client.get(f"/TaDrift?exam_id={EXAM}").json()
    assert body["tas"] == []
    assert body["criteria"][0]["instructors"] == {"scores": 0, "mean": None}


@pytest.mark.parametrize("query", ["", "exam_id=0", "exam_id=abc", "exam_id=9223372036854775808"])
def test_bad_requests_never_reach_the_database(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, REPLY))
    assert client.get(f"/TaDrift?{query}").status_code == 422
    assert calls == []


@pytest.mark.parametrize("db_status,body,status,expected", [
    (404, {"code": "PT404", "message": "Exam not found"}, 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "TA drift is not permitted"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or unavailable"}),
    (422, {"code": "PT422", "message": "x"}, 422, {"detail": "A positive exam ID is required"}),
    (409, {"code": "PT409", "message": "x"}, 503, {"detail": "TA drift service unavailable"}),
    (400, {"code": "22P02", "message": "secret detail sb_secret_synthetic"}, 503, {"detail": "TA drift service unavailable"}),
])
def test_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    response = client.get(f"/TaDrift?exam_id={EXAM}")
    assert response.status_code == status
    assert response.json() == expected
    assert (response.headers.get("www-authenticate") == "Bearer") == (status == 401)


@pytest.mark.parametrize("reply", [
    REPLY | {"exam_id": "42"},
    REPLY | {"extra": 1},
    REPLY | {"viewer_role": "student"},
    REPLY | {"viewer_role": "ta"},                                   # a TA must see only themselves
    REPLY | {"tas": [TARA, TARA]},
    REPLY | {"instructors": [totals("99", 1, "1")]},
    REPLY | {"instructors": [totals("7", 1, "11")]},                 # above the maximum
    REPLY | {"instructors": [totals("7", 1, "1"), totals("7", 1, "1")]},
    REPLY | {"instructors": [totals("7", 0, "0")]},
    REPLY | {"instructors": [totals("7", 1, "1.50")]},
    REPLY | {"tas": [TARA | {"criteria": [totals("8", 1, "6")]}]},
    REPLY | {"criteria": [CRITERIA[0] | {"max_points": "0"}]},
    REPLY | {"criteria": [CRITERIA[0], CRITERIA[0]]},
    [REPLY],
])
def test_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    response = client.get(f"/TaDrift?exam_id={EXAM}")
    assert response.status_code == 503
    assert "tara" not in response.text.lower()


def test_unreachable_database_is_503(client, monkeypatch):
    def fail(request):
        raise httpx.ConnectError("down")
    install_database(monkeypatch, fail)
    assert client.get(f"/TaDrift?exam_id={EXAM}").status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    start = schema.index("-- 35. SERVER-ONLY TA DRIFT READ")
    end = schema.find("\n-- =====", schema.index("NOTIFY pgrst", start))
    section = schema[start:end if end > 0 else None]
    raised = dict(re.findall(r"ERRCODE = '(PT\d{3})', MESSAGE = '([^']+)'", section))
    assert set(raised) == set(module.CODES)
    assert raised["PT403"] == module.CODES["PT403"][2]
