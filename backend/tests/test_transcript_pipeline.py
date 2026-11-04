import asyncio
import json

import httpx
import pytest

import transcripts.pipeline as module
from transcripts.pipeline import TranscriptionFailed, process_submission, transcribe

URL = "https://r2.example/recordings/42.webm?sig=x"
RESULT = {"model": "large-v3", "utterances": [
    {"id": 1, "speaker": "SPEAKER_00", "start": 0.0, "end": 0.9, "text": "Explain a stack."},
    {"id": 2, "speaker": "SPEAKER_01", "start": 1.0, "end": 2.5, "text": "Last in, first out."},
]}


def install(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))


def call_transcribe():
    return asyncio.run(transcribe(URL, base_url="https://tx.example/", token="t0ken"))


def run(result=RESULT, saved=None):
    async def fake_transcribe(url):
        assert url == URL
        return result

    async def fake_save(submission_id, speech_model, segments):
        saved.append((submission_id, speech_model, segments))

    return asyncio.run(process_submission("42", URL, transcribe=fake_transcribe, save=fake_save))


def test_transcribe_sends_bearer_and_url(monkeypatch):
    seen = {}

    def handler(request):
        seen.update(url=str(request.url), auth=request.headers["authorization"], body=json.loads(request.content))
        return httpx.Response(200, json=RESULT)

    install(monkeypatch, handler)
    assert call_transcribe() == RESULT
    assert seen == {"url": "https://tx.example/transcribe", "auth": "Bearer t0ken", "body": {"audio_url": URL}}


@pytest.mark.parametrize("response", [
    httpx.Response(502, text="secret upstream detail"),
    httpx.Response(200, text="secret not json"),
    httpx.Response(200, json={"model": "large-v3"}),
    httpx.Response(200, json={"model": 3, "utterances": []}),
])
def test_transcribe_bad_reply_fails_without_body(monkeypatch, response):
    install(monkeypatch, lambda request: response)
    with pytest.raises(TranscriptionFailed) as error:
        call_transcribe()
    assert "secret" not in str(error.value)


def test_transcribe_network_error(monkeypatch):
    def handler(request):
        raise httpx.ReadTimeout("slow")

    install(monkeypatch, handler)
    with pytest.raises(TranscriptionFailed):
        call_transcribe()


def test_process_saves_segments():
    saved = []
    assert run(saved=saved) == 2
    submission_id, model, segments = saved[0]
    assert (submission_id, model) == ("42", "large-v3")
    assert [s["segment_no"] for s in segments] == [1, 2] and segments[1]["start_ms"] == 1000


def test_no_speech_fails_and_saves_nothing():
    saved = []
    with pytest.raises(TranscriptionFailed, match="no speech"):
        run({"model": "large-v3", "utterances": [{"speaker": "A", "start": 0, "end": 1, "text": " "}]}, saved)
    assert saved == []


def test_malformed_utterance_fails_and_saves_nothing():
    saved = []
    with pytest.raises(TranscriptionFailed):
        run({"model": "large-v3", "utterances": [{"speaker": "A", "start": 2, "end": 1, "text": "x"}]}, saved)
    assert saved == []
