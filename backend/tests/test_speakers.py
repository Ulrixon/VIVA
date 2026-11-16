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
    section = schema[schema.index("-- 23. SERVER-ONLY SPEAKER SWAP"):schema.index("-- 24. SERVER-ONLY TRANSCRIPT READ")]
    assert set(re.findall(r"ERRCODE = 'PT409', MESSAGE = '([^']*)'", section)) == set(module.PT409_MESSAGES)
    read = schema[schema.index("-- 24. SERVER-ONLY TRANSCRIPT READ"):schema.index("-- 25. SERVER-ONLY REPORT ATTACHMENT")]
    assert set(re.findall(r"ERRCODE = 'PT409', MESSAGE = '([^']*)'", read)) <= set(module.PT409_MESSAGES)
    for code in ("PT403", "PT422"):
        assert re.findall(rf"ERRCODE = '{code}', MESSAGE = '([^']*)'", read) == [module.READ_CODES[code][2]]


# --- GET /Transcript ---------------------------------------------------------

SEGMENT = {"segment_id": "901", "segment_no": 1, "start_ms": 0, "end_ms": 4000,
           "speaker": "examiner", "raw_speaker": "SPEAKER_00", "text": "Tell me about stacks."}
TRANSCRIPT = MAPPING | {"speech_model": "whisperx-large-v3", "completed_at": "2026-11-08T10:00:00+00:00", "segments": [
    SEGMENT, SEGMENT | {"segment_id": "902", "segment_no": 2, "start_ms": 4000, "end_ms": 9000,
                        "speaker": "student", "raw_speaker": "SPEAKER_01", "text": "Last in, first out."},
]}


def test_read_returns_the_transcript(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, TRANSCRIPT))
    response = client.get("/Transcript?submission_id=21")
    assert response.status_code == 200 and response.json() == TRANSCRIPT | {"completed_at": "2026-11-08T10:00:00Z"}
    assert response.headers["cache-control"] == "no-store"
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_transcript_read"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_submission_id": "21"}


@pytest.mark.parametrize("query", ["", "?submission_id=0", "?submission_id=x", "?submission_id=9223372036854775808"])
def test_read_bad_queries_never_reach_the_database(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, TRANSCRIPT))
    assert client.get(f"/Transcript{query}").status_code == 422
    assert calls == []


@pytest.mark.parametrize("db_status,body,status,expected", [
    (409, {"code": "PT409", "message": "Transcript is not ready"}, 409, {"detail": "Transcript is not ready", "code": "transcript_not_ready"}),
    (404, {"code": "PT404", "message": "x"}, 404, {"detail": "Submission not found", "code": "submission_not_found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "Transcript access is not permitted"}),
    (422, {"code": "PT422", "message": "x"}, 422, {"detail": "A positive submission ID is required"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or unavailable"}),
    (400, {"code": "22P02", "message": "sb_secret_synthetic"}, 503, {"detail": "Transcript service unavailable"}),
])
def test_read_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    response = client.get("/Transcript?submission_id=21")
    assert response.status_code == status and response.json() == expected


@pytest.mark.parametrize("reply", [
    TRANSCRIPT | {"submission_id": "22"},
    TRANSCRIPT | {"segments": []},
    TRANSCRIPT | {"segments": [TRANSCRIPT["segments"][1]]},
    TRANSCRIPT | {"segments": [SEGMENT | {"speaker": "student"}, TRANSCRIPT["segments"][1]]},
    TRANSCRIPT | {"segments": [SEGMENT | {"raw_speaker": "SPEAKER_09"}, TRANSCRIPT["segments"][1]]},
    TRANSCRIPT | {"segments": [SEGMENT | {"end_ms": 0}, TRANSCRIPT["segments"][1]]},
    TRANSCRIPT | {"completed_at": "2026-11-08T10:00:00"},
    TRANSCRIPT | {"video_key": "synthetic/videos/21.webm"},
])
def test_read_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    assert client.get("/Transcript?submission_id=21").status_code == 503
