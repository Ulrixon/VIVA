import pytest
from fastapi.testclient import TestClient

import app as service
from utterances import utterances_from

TOKEN = "test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
URL = {"audio_url": "https://r2.example/recordings/1.webm?sig=x"}


def word(text, start, end, speaker):
    return {"word": text, "start": start, "end": end, "speaker": speaker}


@pytest.fixture
def calls(monkeypatch):
    seen = {"download": 0}

    def download(url, dest):
        seen["download"] += 1

    monkeypatch.setenv("TRANSCRIBER_TOKEN", TOKEN)
    monkeypatch.setattr(service, "download", download)
    monkeypatch.setattr(service, "run_whisperx", lambda path: [{"words": [word("Hello", 0.0, 0.5, "SPEAKER_00")]}])
    return seen


@pytest.fixture
def client(calls):
    with TestClient(service.app) as c:
        yield c


def test_refuses_to_start_without_token(monkeypatch):
    monkeypatch.delenv("TRANSCRIBER_TOKEN", raising=False)
    with pytest.raises(RuntimeError):
        with TestClient(service.app):
            pass


def test_health(client):
    assert client.get("/health").json() == {"ok": True}


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"}, {"Authorization": TOKEN}])
def test_bad_token_401_before_download(client, calls, headers):
    assert client.post("/transcribe", json=URL, headers=headers).status_code == 401
    assert calls["download"] == 0


def test_http_url_422(client, calls):
    assert client.post("/transcribe", json={"audio_url": "http://x/a.webm"}, headers=AUTH).status_code == 422
    assert calls["download"] == 0


def test_returns_utterances(client):
    body = client.post("/transcribe", json=URL, headers=AUTH).json()
    assert body == {"model": "large-v3", "utterances": [
        {"id": 1, "speaker": "SPEAKER_00", "start": 0.0, "end": 0.5, "text": "Hello"}]}


def test_download_failure_502(client, monkeypatch):
    def fail(url, dest):
        raise service.DownloadFailed("boom")

    monkeypatch.setattr(service, "download", fail)
    response = client.post("/transcribe", json=URL, headers=AUTH)
    assert response.status_code == 502 and "boom" not in response.text


def test_utterances_merge_same_speaker():
    runs = utterances_from([{"words": [word("a", 0, 0.4, "S0"), word("b", 0.5, 0.9, "S0")]}], 0)
    assert [(r["speaker"], r["text"], r["end"]) for r in runs] == [("S0", "a b", 0.9)]


def test_utterances_split_on_speaker_change():
    runs = utterances_from([{"words": [word("a", 0, 0.4, "S0"), word("b", 0.5, 0.9, "S1")]}], 0)
    assert [r["speaker"] for r in runs] == ["S0", "S1"]


def fake_stream(monkeypatch, handler):
    import httpx

    client = httpx.Client(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(service.httpx, "stream", lambda method, url, **kw: client.stream(method, url))


def test_download_rejects_oversize(monkeypatch, tmp_path):
    import httpx

    monkeypatch.setattr(service, "MAX_BYTES", 3)
    fake_stream(monkeypatch, lambda request: httpx.Response(200, content=b"12345"))
    with open(tmp_path / "m", "wb") as dest, pytest.raises(service.DownloadFailed):
        service.download("https://r2.example/a", dest)


def test_download_http_error(monkeypatch, tmp_path):
    import httpx

    fake_stream(monkeypatch, lambda request: httpx.Response(403))
    with open(tmp_path / "m", "wb") as dest, pytest.raises(service.DownloadFailed):
        service.download("https://r2.example/a", dest)


def test_busy_returns_503_before_download(client, calls):
    assert service._lock.acquire(blocking=False)
    try:
        assert client.post("/transcribe", json=URL, headers=AUTH).status_code == 503
    finally:
        service._lock.release()
    assert calls["download"] == 0


def test_failed_model_load_is_retried(monkeypatch):
    import sys
    import types

    attempts = {"diarize": 0}

    class Diarize:
        def __init__(self, **kw):
            attempts["diarize"] += 1
            if attempts["diarize"] == 1:
                raise OSError("hub down")

        def __call__(self, audio, **kw):
            return "turns"

    class Asr:
        def transcribe(self, audio, **kw):
            return {"segments": []}

    fake = types.ModuleType("whisperx")
    fake.load_model = lambda *a, **kw: Asr()
    fake.load_align_model = lambda **kw: ("align", "meta")
    fake.load_audio = lambda path: "audio"
    fake.align = lambda segments, *a, **kw: {"segments": segments}
    fake.assign_word_speakers = lambda turns, result: {"segments": [{"words": []}]}
    diarize_module = types.ModuleType("whisperx.diarize")
    diarize_module.DiarizationPipeline = Diarize
    monkeypatch.setitem(sys.modules, "whisperx", fake)
    monkeypatch.setitem(sys.modules, "whisperx.diarize", diarize_module)
    monkeypatch.setattr(service, "_models", {})
    with pytest.raises(OSError):
        service.run_whisperx("x")
    assert service.run_whisperx("x") == [{"words": []}]
