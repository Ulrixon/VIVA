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
        return httpx.Response(204)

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
    (409, {"code": "PT409", "message": "secret db detail"}, "transcript_exists"),
    (500, {"code": "XX000", "message": "secret db detail"}, "unavailable"),
    (502, "not json", "unavailable"),
])
def test_errors_are_coded_without_db_text(monkeypatch, status, body, code):
    content = body.encode() if isinstance(body, str) else json.dumps(body).encode()
    install(monkeypatch, lambda request: httpx.Response(status, content=content))
    with pytest.raises(module.TranscriptSaveFailed) as error:
        save()
    assert error.value.code == code and "secret" not in str(error.value)


@pytest.mark.parametrize("response", [httpx.Response(204), httpx.Response(200, json=None)])
def test_success_with_or_without_body(monkeypatch, response):
    install(monkeypatch, lambda request: response)
    assert save() is None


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
