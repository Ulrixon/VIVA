"""Task 13.2 slice B: preliminary grading routes with the database mocked (schema section 29 is tested
in database/tests/grading_jobs.integration.test.mjs). All data is synthetic."""

import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.grading_jobs as module
from app import app
from core.auth import CurrentUser, current_user
from llm.grading import MODEL, PROMPT_VERSION

USER = "11111111-1111-4111-8111-111111111111"
SECRET = "s3cret-grading-synthetic"
AUTH = {"Authorization": f"Bearer {SECRET}"}
ENV = SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic", GRADING_WORKER_SECRET=SECRET)
JOB = {"job_id": "12", "submission_id": "21", "state": "queued", "reason": None,
       "requested_at": "2026-11-21T15:00:00Z", "finished_at": None}
PAYLOAD = {
    "job_id": "12", "submission_id": "21", "state": "running", "attempt": 1,
    "questions": [{"number": 1, "prompt": "What is a stack?", "sample_answer": "Last in, first out."}],
    "criteria": [
        {"criterion_id": "101", "name": "Accuracy", "description": "Explains LIFO.", "max_points": "4", "levels": []},
        {"criterion_id": "102", "name": "Clarity", "description": None, "max_points": "3",
         "levels": [{"label": "Clear", "points": "3", "description": None}, {"label": "Unclear", "points": "1", "description": None}]},
    ],
    "segments": [
        {"segment_id": "901", "speaker": "examiner", "text": "What is a stack?"},
        {"segment_id": "902", "speaker": "student", "text": "Last in, first out."},
    ],
}


def arc_reply(items):
    return {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({"criteria": items})}}]}


GOOD = arc_reply([
    {"criterion_id": "101", "score": 4, "segment_ids": ["902"], "rationale": "Correct."},
    {"criterion_id": "102", "score": 3, "segment_ids": ["901"], "rationale": "Quotes the examiner."},
])


class Database:
    """Answers each RPC from `replies`: (status, body), or a list of them used in turn. Records what was sent."""

    def __init__(self, **replies):
        self.replies, self.calls = replies, []

    def __call__(self, request):
        name = str(request.url).rsplit("/", 1)[1]
        self.calls.append((name, json.loads(request.content)))
        reply = self.replies.get(name, (500, {"code": "XX000"}))
        status, body = reply.pop(0) if isinstance(reply, list) else reply
        # PostgREST answers a jsonb NULL with the JSON text null.
        return httpx.Response(status, content=json.dumps(body).encode(), headers={"Content-Type": "application/json"})

    def sent(self, name):
        return [args for called, args in self.calls if called == name]


@pytest.fixture
def database(monkeypatch):
    db = Database()
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(db), **kw))
    return db


@pytest.fixture
def client():
    async def with_env(scope, receive, send):
        await app({**scope, "env": ENV}, receive, send)

    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "student")
    with TestClient(with_env) as result:
        yield result
    app.dependency_overrides.clear()


# A grader's routes.

def test_start_returns_the_job(client, database):
    database.replies["viva_grading_start"] = (200, {"job": JOB, "started": True})
    response = client.post("/StartPreliminaryGrading", json={"submission_id": "21"})
    assert response.status_code == 200 and response.json() == {"job": JOB, "started": True}
    assert response.headers["cache-control"] == "no-store"
    assert database.sent("viva_grading_start") == [{"p_actor_id": USER, "p_submission_id": "21"}]


def test_status_returns_the_job_or_null(client, database):
    database.replies["viva_grading_status"] = (200, {"job": {**JOB, "state": "failed", "reason": "arc_timeout",
                                                             "finished_at": "2026-11-21T15:03:00Z"}})
    response = client.get("/PreliminaryGrading", params={"submission_id": "21"})
    assert response.status_code == 200 and response.json()["job"]["reason"] == "arc_timeout"
    assert response.headers["cache-control"] == "no-store"
    database.replies["viva_grading_status"] = (200, {"job": None})
    assert client.get("/PreliminaryGrading", params={"submission_id": "21"}).json() == {"job": None}


@pytest.mark.parametrize("body", [{}, {"submission_id": "0"}, {"submission_id": 21}, {"submission_id": "21", "actor_id": USER},
                                  {"submission_id": "9223372036854775808"}])
def test_bad_start_bodies_never_reach_the_database(client, database, body):
    assert client.post("/StartPreliminaryGrading", json=body).status_code == 422
    assert database.calls == []


@pytest.mark.parametrize("db_status,body,status,code", [
    (409, {"code": "PT409", "message": "Transcript is not ready"}, 409, "transcript_not_ready"),
    (409, {"code": "PT409", "message": "Grades for this exam are approved"}, 409, "grades_locked"),
    (409, {"code": "PT409", "message": "Exam has no rubric"}, 409, "rubric_missing"),
    (404, {"code": "PT404", "message": "Submission not found"}, 404, "submission_not_found"),
    (403, {"code": "PT403", "message": "Preliminary grading is not permitted"}, 403, None),
    (401, {"code": "PT401", "message": "Account is inactive or missing"}, 401, None),
    (409, {"code": "PT409", "message": "something else"}, 503, None),
    (400, {"code": "22P02", "message": "invalid input syntax"}, 503, None),
])
def test_database_errors_are_mapped_without_echoing(client, database, db_status, body, status, code):
    database.replies["viva_grading_start"] = (db_status, body)
    response = client.post("/StartPreliminaryGrading", json={"submission_id": "21"})
    assert response.status_code == status
    assert response.json().get("code") == code
    assert "invalid input syntax" not in response.text


@pytest.mark.parametrize("reply", [
    {"job": {**JOB, "submission_id": "22"}, "started": True}, {"job": JOB}, {"job": {**JOB, "state": "paused"}, "started": True},
    {"job": {**JOB, "reason": "ARC took too long"}, "started": True},
])
def test_unexpected_replies_are_503(client, database, reply):
    database.replies["viva_grading_start"] = (200, reply)
    assert client.post("/StartPreliminaryGrading", json={"submission_id": "21"}).status_code == 503


# The grading worker's routes.

@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"}, {"Authorization": "Bearer eyJ.synthetic.jwt"}])
def test_worker_routes_need_the_grading_secret(client, database, headers):
    assert client.post("/internal/grading/next", headers=headers).status_code == 401
    assert client.post("/internal/grading/result", headers=headers, json={"job_id": "12", "error": "arc_timeout"}).status_code == 401
    assert database.calls == []


def test_transcription_secret_does_not_open_grading(database):
    env = SimpleNamespace(TRANSCRIPTION_WORKER_SECRET=SECRET)

    async def with_env(scope, receive, send):
        await app({**scope, "env": env}, receive, send)

    response = TestClient(with_env).post("/internal/grading/next", headers=AUTH)
    assert response.status_code == 503 and response.json()["code"] == "worker_auth_unavailable"


def test_next_builds_the_arc_request(client, database):
    database.replies["viva_grading_claim"] = (200, PAYLOAD)
    response = client.post("/internal/grading/next", headers=AUTH)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["job_id"] == "12" and body["request"]["model"] == MODEL
    assert "[902] student: Last in, first out." in body["request"]["messages"][1]["content"]
    assert database.sent("viva_grading_claim") == [{"p_lease_seconds": 600}]


def test_next_without_a_job_is_204(client, database):
    database.replies["viva_grading_claim"] = (200, None)
    assert client.post("/internal/grading/next", headers=AUTH).status_code == 204


def test_next_fails_a_job_whose_prompt_is_too_large_and_moves_on(client, database):
    big = {**PAYLOAD, "segments": [{"segment_id": "902", "speaker": "student", "text": "x" * 210_000}]}
    database.replies |= {"viva_grading_claim": [(200, big), (200, None)],
                         "viva_grading_fail": (200, {"saved": True, "job": {"state": "failed"}})}
    assert client.post("/internal/grading/next", headers=AUTH).status_code == 204
    assert database.sent("viva_grading_fail") == [{"p_job_id": "12", "p_reason": "prompt_too_large"}]
    assert len(database.sent("viva_grading_claim")) == 2


def test_result_checks_citations_and_saves(client, database, caplog):
    database.replies |= {"viva_grading_payload": (200, PAYLOAD),
                         "viva_grading_complete": (200, {"saved": True, "job": {**JOB, "state": "done"}})}
    response = client.post("/internal/grading/result", headers=AUTH, json={"job_id": "12", "response": GOOD})
    assert response.status_code == 200 and response.json() == {"saved": True, "state": "done"}
    [sent] = database.sent("viva_grading_complete")
    assert (sent["p_job_id"], sent["p_model_name"], sent["p_prompt_version"]) == ("12", MODEL, PROMPT_VERSION)
    assert sent["p_suggestions"] == [
        {"criterion_id": "101", "status": "supported", "points": "4.00", "rationale": "Correct.", "segment_ids": ["902"]},
        {"criterion_id": "102", "status": "unsupported", "points": None, "rationale": "Quotes the examiner.", "segment_ids": []},
    ]
    # Reason codes only, so an unsupported suggestion explains itself without logging student text.
    assert "grading job 12 unsupported: 102=not_student_segment" in caplog.text and "Quotes the examiner" not in caplog.text


def test_result_uses_the_speakers_at_result_time(client, database):
    swapped = {**PAYLOAD, "segments": [{**s, "speaker": "student" if s["speaker"] == "examiner" else "examiner"} for s in PAYLOAD["segments"]]}
    database.replies |= {"viva_grading_payload": (200, swapped), "viva_grading_complete": (200, {"saved": True, "job": {"state": "done"}})}
    client.post("/internal/grading/result", headers=AUTH, json={"job_id": "12", "response": GOOD})
    [sent] = database.sent("viva_grading_complete")
    assert [s["status"] for s in sent["p_suggestions"]] == ["unsupported", "supported"]


def test_result_with_a_rejected_reply_fails_the_job(client, database):
    database.replies |= {"viva_grading_payload": (200, PAYLOAD), "viva_grading_fail": (200, {"saved": True, "job": {"state": "failed"}})}
    truncated = {"choices": [{"finish_reason": "length", "message": {"content": "{"}}]}
    response = client.post("/internal/grading/result", headers=AUTH, json={"job_id": "12", "response": truncated})
    assert response.json() == {"saved": True, "state": "failed"}
    assert database.sent("viva_grading_fail") == [{"p_job_id": "12", "p_reason": "truncated"}]
    assert database.sent("viva_grading_complete") == []


def test_result_with_a_worker_error_fails_the_job(client, database):
    database.replies["viva_grading_fail"] = (200, {"saved": True, "job": {"state": "failed"}})
    response = client.post("/internal/grading/result", headers=AUTH, json={"job_id": "12", "error": "arc_http_503"})
    assert response.json() == {"saved": True, "state": "failed"}
    assert database.sent("viva_grading_fail") == [{"p_job_id": "12", "p_reason": "arc_http_503"}]
    assert database.sent("viva_grading_payload") == []


def test_replayed_result_of_a_done_job_is_200(client, database):
    database.replies["viva_grading_payload"] = (200, {**PAYLOAD, "state": "done"})
    response = client.post("/internal/grading/result", headers=AUTH, json={"job_id": "12", "response": GOOD})
    assert response.status_code == 200 and response.json() == {"saved": False, "state": "done"}
    assert database.sent("viva_grading_complete") == []


@pytest.mark.parametrize("payload,status,code", [
    (None, 404, "job_not_found"), ({**PAYLOAD, "state": "queued"}, 409, "job_not_running"),
    ({**PAYLOAD, "state": "failed"}, 409, "job_not_running"), ({**PAYLOAD, "criteria": "x"}, 503, "grading_unavailable"),
])
def test_result_for_a_job_that_cannot_take_it_is_refused(client, database, payload, status, code):
    database.replies["viva_grading_payload"] = (200, payload)
    response = client.post("/internal/grading/result", headers=AUTH, json={"job_id": "12", "response": GOOD})
    assert response.status_code == status and response.json()["code"] == code


def test_database_citation_refusal_closes_the_job_and_is_422(client, database):
    database.replies |= {
        "viva_grading_payload": (200, PAYLOAD),
        "viva_grading_complete": (422, {"code": "PT422", "message": "Suggestions are invalid for this submission"}),
        "viva_grading_fail": (200, {"saved": True, "job": {"state": "failed"}}),
    }
    response = client.post("/internal/grading/result", headers=AUTH, json={"job_id": "12", "response": GOOD})
    assert response.status_code == 422 and response.json()["code"] == "invalid_suggestions"
    assert database.sent("viva_grading_fail") == [{"p_job_id": "12", "p_reason": "invalid_suggestions"}]


@pytest.mark.parametrize("body", [
    {"job_id": "12"}, {"job_id": "12", "response": GOOD, "error": "arc_timeout"}, {"job_id": "x", "error": "arc_timeout"},
    {"job_id": "12", "error": "ARC timed out"}, {"job_id": "12", "response": "text"}, {"job_id": "12", "error": "x" * 41},
])
def test_bad_result_bodies_never_reach_the_database(client, database, body):
    assert client.post("/internal/grading/result", headers=AUTH, json=body).status_code == 422
    assert database.calls == []


def test_unreachable_database_is_503(client, monkeypatch):
    def down(request):
        raise httpx.ConnectError("down")

    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(down), **kw))
    assert client.post("/internal/grading/next", headers=AUTH).status_code == 503
    assert client.post("/StartPreliminaryGrading", json={"submission_id": "21"}).status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 29. SERVER-ONLY PRELIMINARY GRADING JOBS"):]
    start = section[section.index("FUNCTION public.viva_grading_start"):section.index("FUNCTION public.viva_grading_status")]
    assert set(re.findall(r"ERRCODE = 'PT409', MESSAGE = '([^']*)'", start)) == set(module.PT409_MESSAGES)
    assert "MESSAGE = 'Preliminary grading is not permitted'" in section
