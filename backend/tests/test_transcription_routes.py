"""Internal routes for the CS Launch transcription worker (spec 2026-11-05)."""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import controllers.transcription as module
from app import app
from repositories.transcripts import TranscriptSaveFailed

SECRET = "s3cret-synthetic"
AUTH = {"Authorization": f"Bearer {SECRET}"}
ENV = SimpleNamespace(TRANSCRIPTION_WORKER_SECRET=SECRET)
NEXT, RESULT, FAILURE = "/internal/transcription/next", "/internal/transcription/result", "/internal/transcription/failure"
UTTERANCES = [
    {"id": 1, "speaker": "SPEAKER_00", "start": 0.0, "end": 0.9, "text": "Explain a stack."},
    {"id": 2, "speaker": "SPEAKER_01", "start": 1.0, "end": 2.5, "text": "Last in, first out."},
]
BODY = {"submission_id": "42", "model": "large-v3", "utterances": UTTERANCES}


class FakeRepository:
    def __init__(self, job=None, claim_error=None, save_error=None, fail_error=None):
        self.job, self.claim_error, self.save_error, self.fail_error = job, claim_error, save_error, fail_error
        self.claims, self.saves, self.failures = 0, [], []

    async def claim_next(self):
        self.claims += 1
        if self.claim_error:
            raise TranscriptSaveFailed(self.claim_error)
        return self.job

    async def save(self, submission_id, speech_model, segments):
        if self.save_error:
            raise TranscriptSaveFailed(self.save_error)
        self.saves.append((submission_id, speech_model, segments))

    async def fail(self, submission_id, reason):
        self.failures.append((submission_id, reason))
        if self.fail_error:
            raise TranscriptSaveFailed(self.fail_error)
        return {"status": "uploaded", "attempts": 1}


@pytest.fixture
def repo():
    fake = FakeRepository()
    app.dependency_overrides[module.transcripts_repository] = lambda: fake
    yield fake
    app.dependency_overrides.clear()


@pytest.fixture
def signer(monkeypatch):
    calls = []
    monkeypatch.setattr(module, "recordings_configured", lambda env: True)

    def sign(env, key, expires_in):
        calls.append((key, expires_in))
        return f"https://r2.example/{key}?X-Amz-Signature=synthetic"

    monkeypatch.setattr(module, "signed_get_url", sign)
    return calls


def client():
    async def with_env(scope, receive, send):
        await app({**scope, "env": ENV}, receive, send)

    return TestClient(with_env)


def post(path, headers=AUTH, **kwargs):
    return client().post(path, headers=headers, **kwargs)


def test_next_signing_unavailable_503_without_claim(repo, monkeypatch):
    monkeypatch.setattr(module, "recordings_configured", lambda env: False)
    response = post(NEXT)
    assert response.status_code == 503 and response.json()["code"] == "storage_unavailable"
    assert repo.claims == 0


def test_next_no_job_204(repo, signer):
    response = post(NEXT)
    assert response.status_code == 204 and response.content == b""
    assert signer == []


def test_question_job_signs_each_clip_in_order_and_only_the_combined_destination(repo, signer, monkeypatch):
    owner = "00000000-0000-4000-8000-000000000003"
    attempt = "00000000-0000-4000-8000-000000000004"
    key = f"submissions/7/{owner}/{attempt}/answers.mp4"
    repo.job = {"submission_id": "42", "video_r2_key": key}
    clips = [{"question_id": n, "key": f"question-videos/7/{owner}/{n}/{attempt}.mp4"} for n in ["72", "71"]]
    async def saved(submission_id):
        assert submission_id == "42"
        return clips
    repo.clips = saved
    puts = []
    def put(env, target, lifetime):
        puts.append((target, lifetime))
        return "signed-write"
    monkeypatch.setattr(module, "signed_assembly_put", put)
    response = post(NEXT)
    assert response.status_code == 200, response.text
    assert [k for k, _ in signer] == [c["key"] for c in clips] + [key]
    assert puts == [(key, 7200)] and response.json()["assembly_put_url"] == "signed-write"
    assert len(response.json()["question_urls"]) == 2 and response.headers["cache-control"] == "no-store"
    signer.clear()
    clips[0]["key"] = clips[1]["key"]
    assert post(NEXT).status_code == 503 and signer == []


def test_next_returns_job(repo, signer):
    repo.job = {"submission_id": "42", "video_r2_key": "recordings/42.webm"}
    response = post(NEXT)
    assert response.status_code == 200
    assert response.json() == {"submission_id": "42",
                               "audio_url": "https://r2.example/recordings/42.webm?X-Amz-Signature=synthetic"}
    assert response.headers["cache-control"] == "no-store"
    assert signer == [("recordings/42.webm", 900)]


@pytest.mark.parametrize("code", ["unavailable", "not_configured"])
def test_next_claim_failure_503(repo, signer, code):
    repo.claim_error = code
    response = post(NEXT)
    assert response.status_code == 503 and response.json()["code"] == "transcript_save_unavailable"


def test_result_saves_and_counts(repo):
    response = post(RESULT, json=BODY)
    assert response.status_code == 200 and response.json() == {"segments": 2}
    submission_id, model, segments = repo.saves[0]
    assert (submission_id, model, len(segments)) == ("42", "large-v3", 2)


@pytest.mark.parametrize("utterances", [
    [{"speaker": "A", "start": 2, "end": 1, "text": "x"}],
    [{"speaker": "A", "start": 0, "end": 1, "text": "  "}],
    [],
])
def test_result_bad_or_empty_utterances_422(repo, utterances):
    response = post(RESULT, json={**BODY, "utterances": utterances})
    assert response.status_code == 422 and response.json()["code"] == "bad_transcript"
    assert repo.saves == []
    assert repo.failures == [("42", "no_speech" if all(not u["text"].strip() for u in utterances) else "bad_transcript")]


def test_result_still_422_when_recording_the_failure_fails(repo):
    repo.fail_error = "unavailable"
    response = post(RESULT, json={**BODY, "utterances": []})
    assert response.status_code == 422 and response.json()["code"] == "bad_transcript"


@pytest.mark.parametrize("reason", ["download_failed", "transcriber_failed"])
def test_failure_is_recorded(repo, reason):
    response = post(FAILURE, json={"submission_id": "42", "reason": reason})
    assert response.status_code == 200 and response.json() == {"status": "uploaded", "attempts": 1}
    assert repo.failures == [("42", reason)]


@pytest.mark.parametrize("body", [
    {"submission_id": "42", "reason": "no_speech"},
    {"submission_id": "42", "reason": "Traceback (most recent call last)"},
    {"submission_id": "0", "reason": "download_failed"},
    {"reason": "download_failed"},
])
def test_failure_malformed_body_422(repo, body):
    assert post(FAILURE, json=body).status_code == 422
    assert repo.failures == []


@pytest.mark.parametrize("code,status", [("submission_not_found", 404), ("submission_inactive", 409), ("unavailable", 503)])
def test_failure_database_errors(repo, code, status):
    repo.fail_error = code
    assert post(FAILURE, json={"submission_id": "42", "reason": "download_failed"}).status_code == status


def test_failure_needs_the_worker_secret(repo):
    assert post(FAILURE, headers={"Authorization": "Bearer wrong"}, json={"submission_id": "42", "reason": "download_failed"}).status_code == 401
    assert repo.failures == []


@pytest.mark.parametrize("body", [
    {"submission_id": "42", "utterances": UTTERANCES},
    {**BODY, "submission_id": "0"},
    {**BODY, "submission_id": "abc"},
    {**BODY, "model": ""},
    {**BODY, "model": "m" * 61},
    {**BODY, "utterances": "not a list"},
])
def test_result_malformed_body_422(repo, body):
    response = post(RESULT, json=body)
    assert response.status_code == 422
    assert repo.saves == []


def test_result_oversized_413(repo):
    huge = [{"speaker": "A", "start": 0, "end": 1, "text": "x" * 1000}] * 300
    response = post(RESULT, json={**BODY, "utterances": huge})
    assert response.status_code == 413
    assert repo.saves == []


@pytest.mark.parametrize("error, status, code", [
    ("submission_not_found", 404, "submission_not_found"),
    ("submission_inactive", 409, "submission_inactive"),
    ("unavailable", 503, "transcript_save_unavailable"),
    ("not_configured", 503, "transcript_save_unavailable"),
])
def test_result_save_errors(repo, error, status, code):
    repo.save_error = error
    response = post(RESULT, json=BODY)
    assert response.status_code == status and response.json()["code"] == code


@pytest.mark.parametrize("path, kwargs", [(NEXT, {}), (RESULT, {"json": BODY})])
@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"},
                                     {"Authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.synthetic.jwt"}])
def test_both_routes_reject_bad_tokens_without_rpc(repo, signer, path, kwargs, headers):
    response = post(path, headers=headers, **kwargs)
    assert response.status_code == 401
    assert repo.claims == 0 and repo.saves == [] and signer == []
