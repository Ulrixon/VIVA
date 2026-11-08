import asyncio
import json
from types import SimpleNamespace

import httpx
import pytest

import repositories.transcripts as module

ENV = SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")
SEGMENTS = [
    {"segment_no": 1, "start_ms": 0, "end_ms": 900, "raw_speaker": "SPEAKER_00", "text": "Explain a stack."},
    {"segment_no": 2, "start_ms": 1000, "end_ms": 2500, "raw_speaker": "SPEAKER_01", "text": "Last in, first out."},
]


def install(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))


def save(env=ENV):
    return asyncio.run(module.TranscriptsRepository(env).save("42", "large-v3", SEGMENTS))


def test_posts_rpc_payload(monkeypatch):
    seen = {}

    def handler(request):
        seen.update(url=str(request.url), apikey=request.headers["apikey"], body=json.loads(request.content))
        return httpx.Response(200, json=True)

    install(monkeypatch, handler)
    assert save() is None
    assert seen == {
        "url": "https://db.example/rest/v1/rpc/viva_transcript_save",
        "apikey": "sb_secret_synthetic",
        "body": {"p_submission_id": "42", "p_speech_model": "large-v3",
                 "p_full_text": "Explain a stack. Last in, first out.", "p_segments": SEGMENTS},
    }


@pytest.mark.parametrize("status, body, code", [
    (404, {"code": "PT404", "message": "secret db detail"}, "submission_not_found"),
    (409, {"code": "PT409", "message": "secret db detail"}, "submission_inactive"),
    (500, {"code": "XX000", "message": "secret db detail"}, "unavailable"),
    (502, "not json", "unavailable"),
])
def test_errors_are_coded_without_db_text(monkeypatch, status, body, code):
    content = body.encode() if isinstance(body, str) else json.dumps(body).encode()
    install(monkeypatch, lambda request: httpx.Response(status, content=content))
    with pytest.raises(module.TranscriptSaveFailed) as error:
        save()
    assert error.value.code == code and "secret" not in str(error.value)


@pytest.mark.parametrize("saved", [True, False])  # false = replay of a saved transcript
def test_success(monkeypatch, saved):
    install(monkeypatch, lambda request: httpx.Response(200, json=saved))
    assert save() is None


def test_bodyless_204_is_not_success(monkeypatch):
    # The old void function; httpx on Workers cannot read a bodyless reply, so it must not be relied on.
    install(monkeypatch, lambda request: httpx.Response(204))
    with pytest.raises(module.TranscriptSaveFailed) as error:
        save()
    assert error.value.code == "unavailable"


def test_network_error_unavailable(monkeypatch):
    def handler(request):
        raise httpx.ConnectError("down")

    install(monkeypatch, handler)
    with pytest.raises(module.TranscriptSaveFailed) as error:
        save()
    assert error.value.code == "unavailable"


def test_unconfigured(monkeypatch):
    install(monkeypatch, lambda request: pytest.fail("reached the database"))
    with pytest.raises(module.TranscriptSaveFailed) as error:
        save(SimpleNamespace())
    assert error.value.code == "not_configured"


def claim(env=ENV):
    return asyncio.run(module.TranscriptsRepository(env).claim_next())


def test_claim_returns_job(monkeypatch):
    seen = {}

    def handler(request):
        seen.update(url=str(request.url), apikey=request.headers["apikey"], body=json.loads(request.content))
        return httpx.Response(200, json=[{"submission_id": 42, "video_r2_key": "recordings/42.webm"}])

    install(monkeypatch, handler)
    assert claim() == {"submission_id": "42", "video_r2_key": "recordings/42.webm"}
    assert seen == {"url": "https://db.example/rest/v1/rpc/viva_transcription_claim",
                    "apikey": "sb_secret_synthetic", "body": {}}


def test_claim_none(monkeypatch):
    install(monkeypatch, lambda request: httpx.Response(200, json=[]))
    assert claim() is None


def test_claim_not_configured(monkeypatch):
    install(monkeypatch, lambda request: pytest.fail("reached the database"))
    with pytest.raises(module.TranscriptSaveFailed) as error:
        claim(SimpleNamespace())
    assert error.value.code == "not_configured"


@pytest.mark.parametrize("response", [
    httpx.Response(200, json={"x": 1}),
    httpx.Response(200, json=[{"submission_id": 42}]),
    httpx.Response(200, text="not json"),
    httpx.Response(500, json={"code": "XX000", "message": "secret db detail"}),
])
def test_claim_malformed_or_error_is_unavailable(monkeypatch, response):
    install(monkeypatch, lambda request: response)
    with pytest.raises(module.TranscriptSaveFailed) as error:
        claim()
    assert error.value.code == "unavailable" and "secret" not in str(error.value)


def test_claim_network_error(monkeypatch):
    def handler(request):
        raise httpx.ConnectError("down")

    install(monkeypatch, handler)
    with pytest.raises(module.TranscriptSaveFailed) as error:
        claim()
    assert error.value.code == "unavailable"


def fail_call(monkeypatch, status, body):
    seen = {}

    def handler(request):
        seen.update(url=str(request.url), body=json.loads(request.content))
        return httpx.Response(status, json=body)

    install(monkeypatch, handler)
    return seen, lambda: asyncio.run(module.TranscriptsRepository(ENV).fail("42", "download_failed"))


def test_fail_posts_reason_and_returns_state(monkeypatch):
    seen, call = fail_call(monkeypatch, 200, {"status": "error", "attempts": 3})
    assert call() == {"status": "error", "attempts": 3}
    assert seen == {"url": "https://db.example/rest/v1/rpc/viva_transcription_fail",
                    "body": {"p_submission_id": "42", "p_reason": "download_failed"}}


@pytest.mark.parametrize("status,body,code", [
    (404, {"code": "PT404", "message": "Submission not found"}, "submission_not_found"),
    (409, {"code": "PT409", "message": "Submission is not active"}, "submission_inactive"),
    (422, {"code": "PT422", "message": "Unknown failure reason"}, "unavailable"),
    (200, {"status": "error"}, "unavailable"),
    (200, {"status": "deleted", "attempts": 1}, "unavailable"),
    (200, {"status": "error", "attempts": True}, "unavailable"),
])
def test_fail_errors(monkeypatch, status, body, code):
    _, call = fail_call(monkeypatch, status, body)
    with pytest.raises(module.TranscriptSaveFailed) as error:
        call()
    assert error.value.code == code
