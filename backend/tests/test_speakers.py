import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.speakers as module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
MAPPING = {"submission_id": "21", "speakers_swapped": True, "speakers": [
    {"raw_speaker": "SPEAKER_00", "speaker": "examiner", "speech_ms": 43000},
    {"raw_speaker": "SPEAKER_01", "speaker": "student", "speech_ms": 7000},
]}
BODY = {"submission_id": "21", "speakers_swapped": True}


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "student")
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
    app.dependency_overrides[module.speakers_repository] = lambda: module.SpeakersRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def test_swap_returns_the_mapping(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, MAPPING))
    response = client.post("/SwapSpeakers", json=BODY)
    assert response.status_code == 200 and response.json() == MAPPING
    assert response.headers["cache-control"] == "no-store"
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_speakers_swap"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_submission_id": "21", "p_speakers_swapped": True}


@pytest.mark.parametrize("body", [
    {"submission_id": "21"}, {"submission_id": "0", "speakers_swapped": True}, {"submission_id": "21", "speakers_swapped": "yes"},
    {**BODY, "grader_id": USER}, {"submission_id": "9223372036854775808", "speakers_swapped": True},
])
def test_bad_bodies_never_reach_the_database(client, monkeypatch, body):
    calls = install_database(monkeypatch, replying(200, MAPPING))
    assert client.post("/SwapSpeakers", json=body).status_code == 422
    assert calls == []


def test_non_json_body_is_415(client, monkeypatch):
    install_database(monkeypatch, replying(200, MAPPING))
    assert client.post("/SwapSpeakers", content=b"x", headers={"Content-Type": "text/plain"}).status_code == 415


@pytest.mark.parametrize("db_status,body,status,expected", [
    (409, {"code": "PT409", "message": "Transcript is not ready"}, 409, {"detail": "Transcript is not ready", "code": "transcript_not_ready"}),
    (409, {"code": "PT409", "message": "Grades for this exam are approved"}, 409, {"detail": "Grades for this exam are approved", "code": "grades_locked"}),
    (409, {"code": "PT409", "message": "other"}, 503, {"detail": "Transcript service unavailable"}),
    (404, {"code": "PT404", "message": "x"}, 404, {"detail": "Submission not found", "code": "submission_not_found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "Speaker swap is not permitted"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or unavailable"}),
    (400, {"code": "22P02", "message": "sb_secret_synthetic"}, 503, {"detail": "Transcript service unavailable"}),
])
def test_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    response = client.post("/SwapSpeakers", json=BODY)
    assert response.status_code == status and response.json() == expected


@pytest.mark.parametrize("reply", [
    MAPPING | {"submission_id": "22"},
    MAPPING | {"speakers_swapped": False},
    MAPPING | {"speakers": [MAPPING["speakers"][0]] * 2},
    MAPPING | {"speakers": [{"raw_speaker": "A", "speaker": "teacher", "speech_ms": 1}]},
    MAPPING | {"segments": []},
])
def test_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    assert client.post("/SwapSpeakers", json=BODY).status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 23. SERVER-ONLY SPEAKER SWAP"):]
    assert set(re.findall(r"ERRCODE = 'PT409', MESSAGE = '([^']*)'", section)) == set(module.PT409_MESSAGES)
