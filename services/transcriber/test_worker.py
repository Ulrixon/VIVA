import json
import logging

import httpx
import pytest

import worker as service
from utterances import utterances_from

SECRET = "s3cret-synthetic"
API = "https://api.example"
SIGNED = "https://r2.example/recordings/42.webm?X-Amz-Signature=sig-synthetic"
SEGMENTS = [{"words": [{"word": "Hello", "start": 0.0, "end": 0.5, "speaker": "SPEAKER_00"}]}]


def word(text, start, end, speaker):
    return {"word": text, "start": start, "end": end, "speaker": speaker}


@pytest.fixture
def job(monkeypatch):
    seen = {"download": [], "whisperx": 0}

    def download(url, dest):
        seen["download"].append(url)

    def run_whisperx(path):
        seen["whisperx"] += 1
        return SEGMENTS

    monkeypatch.setattr(service, "download", download)
    monkeypatch.setattr(service, "run_whisperx", run_whisperx)
    return seen


def api(next_response, result_status=200):
    calls = []

    def handler(request):
        calls.append(request)
        if request.url.path == "/internal/transcription/next":
            if isinstance(next_response, Exception):
                raise next_response
            return next_response
        if request.url.path == "/internal/transcription/failure":
            return httpx.Response(200, json={"status": "uploaded", "attempts": 1})
        return httpx.Response(result_status, json={"segments": 1})

    return httpx.Client(transport=httpx.MockTransport(handler)), calls


def next_job():
    return httpx.Response(200, json={"submission_id": "42", "audio_url": SIGNED})


def test_no_job_returns_false_without_download(job):
    client, calls = api(httpx.Response(204))
    assert service.poll_once(client, API, SECRET) is False
    assert job["download"] == [] and len(calls) == 1


def test_job_downloads_transcribes_and_posts(job):
    client, calls = api(next_job())
    assert service.poll_once(client, API, SECRET) is True
    assert job["download"] == [SIGNED] and job["whisperx"] == 1
    assert [c.url.path for c in calls] == ["/internal/transcription/next", "/internal/transcription/result"]
    assert all(c.headers["authorization"] == f"Bearer {SECRET}" for c in calls)
    assert json.loads(calls[1].content) == {"submission_id": "42", "model": service.MODEL, "utterances": [
        {"id": 1, "speaker": "SPEAKER_00", "start": 0.0, "end": 0.5, "text": "Hello"}]}


def test_download_failure_is_reported_not_posted(job, monkeypatch):
    def fail(url, dest):
        raise service.DownloadFailed("Recording download failed")

    monkeypatch.setattr(service, "download", fail)
    client, calls = api(next_job())
    assert service.poll_once(client, API, SECRET) is False  # not stored: main sleeps, so attempts are not burned
    assert [c.url.path for c in calls] == ["/internal/transcription/next", "/internal/transcription/failure"]
    assert json.loads(calls[1].content) == {"submission_id": "42", "reason": "download_failed"}
    assert calls[1].headers["authorization"] == f"Bearer {SECRET}"


def test_whisperx_failure_is_reported_without_its_message(job, monkeypatch):
    def fail(path):
        raise RuntimeError("out of memory at /models/secret-path")

    monkeypatch.setattr(service, "run_whisperx", fail)
    client, calls = api(next_job())
    assert service.poll_once(client, API, SECRET) is False
    assert json.loads(calls[1].content) == {"submission_id": "42", "reason": "transcriber_failed"}


def test_failure_report_errors_do_not_raise(job, monkeypatch):
    def fail(path):
        raise RuntimeError("boom")

    monkeypatch.setattr(service, "run_whisperx", fail)
    for outcome in (httpx.ConnectError("down"), httpx.Response(503)):
        def handler(request, outcome=outcome):
            if request.url.path.endswith("/next"):
                return next_job()
            if isinstance(outcome, Exception):
                raise outcome
            return outcome
        client = httpx.Client(transport=httpx.MockTransport(handler))
        assert service.poll_once(client, API, SECRET) is False


@pytest.fixture
def no_sleep(monkeypatch):
    waits = []
    monkeypatch.setattr(service.time, "sleep", waits.append)
    return waits


def test_result_rejected_is_not_retried(job, no_sleep):
    client, calls = api(next_job(), result_status=422)
    assert service.poll_once(client, API, SECRET) is False
    assert len(calls) == 2


def test_result_5xx_is_retried_then_gives_up(job, no_sleep):
    client, calls = api(next_job(), result_status=503)
    assert service.poll_once(client, API, SECRET) is False
    assert len(calls) == 1 + service.RESULT_TRIES and len(no_sleep) == service.RESULT_TRIES - 1


def test_result_retry_succeeds_after_network_error(job, no_sleep):
    posts = []

    def handler(request):
        if request.url.path.endswith("/next"):
            return next_job()
        posts.append(request)
        if len(posts) == 1:
            raise httpx.ConnectError("blip")
        return httpx.Response(200, json={"segments": 1})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    assert service.poll_once(client, API, SECRET) is True
    assert len(posts) == 2


def test_real_download_does_not_log_signed_url(monkeypatch, tmp_path, caplog):
    client = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200, content=b"media")))
    monkeypatch.setattr(service.httpx, "stream", lambda method, url, **kw: client.stream(method, url))
    caplog.set_level(logging.DEBUG)
    with open(tmp_path / "m", "wb") as dest:
        service.download(SIGNED, dest)
    assert "sig-synthetic" not in caplog.text


@pytest.mark.parametrize("response", [
    httpx.Response(200, text="not json"),
    httpx.Response(200, json={"submission_id": "42"}),
    httpx.Response(200, json=["x"]),
    httpx.Response(200, json={"submission_id": "42", "audio_url": 7}),
    httpx.Response(401),
    httpx.Response(503, json={"code": "storage_unavailable"}),
    httpx.ConnectError("down"),
])
def test_bad_next_reply_does_not_raise(job, response):
    client, calls = api(response)
    assert service.poll_once(client, API, SECRET) is False
    assert job["download"] == []


def test_logs_never_contain_signed_url(job, monkeypatch, caplog):
    def fail(url, dest):
        raise service.DownloadFailed(f"failed {url}")

    monkeypatch.setattr(service, "download", fail)
    caplog.set_level(logging.DEBUG)
    for response, status in [(next_job(), 200), (next_job(), 500)]:
        client, _ = api(response, result_status=status)
        service.poll_once(client, API, SECRET)
    monkeypatch.setattr(service, "download", lambda url, dest: None)
    monkeypatch.setattr(service.time, "sleep", lambda seconds: None)
    client, _ = api(next_job(), result_status=500)
    service.poll_once(client, API, SECRET)
    assert caplog.records
    assert "sig-synthetic" not in caplog.text and "r2.example" not in caplog.text


@pytest.mark.parametrize("missing", ["VIVA_API_URL", "TRANSCRIPTION_WORKER_SECRET"])
def test_main_requires_env(monkeypatch, missing):
    monkeypatch.setenv("VIVA_API_URL", API)
    monkeypatch.setenv("TRANSCRIPTION_WORKER_SECRET", SECRET)
    monkeypatch.delenv(missing)
    with pytest.raises(SystemExit) as error:
        service.main([])
    assert missing in str(error.value)


def test_main_exits_when_models_fail_before_polling(monkeypatch):
    monkeypatch.setenv("VIVA_API_URL", API)
    monkeypatch.setenv("TRANSCRIPTION_WORKER_SECRET", SECRET)

    def fail():
        raise OSError("hub down")

    monkeypatch.setattr(service, "load_models", fail)
    monkeypatch.setattr(service, "poll_once", lambda *a: pytest.fail("polled before models loaded"))
    with pytest.raises(OSError):
        service.main([])


def test_file_mode_makes_no_http_calls(job, monkeypatch, capsys, tmp_path):
    monkeypatch.setattr(service.httpx, "Client", lambda *a, **kw: pytest.fail("HTTP client created"))
    audio = tmp_path / "clip.wav"
    audio.write_bytes(b"synthetic")
    assert service.main(["--file", str(audio)]) == 0
    assert json.loads(capsys.readouterr().out)["utterances"][0]["text"] == "Hello"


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


def fake_whisperx(monkeypatch, seen):
    import sys
    import types

    class Asr:
        def transcribe(self, audio, **kw):
            return {"segments": []}

    fake = types.ModuleType("whisperx")
    fake.load_model = lambda *a, **kw: seen.update(asr=kw) or Asr()
    fake.load_align_model = lambda **kw: ("align", "meta")
    fake.load_audio = lambda path: [0.0] * 16000 * 90  # 90 s at 16 kHz
    fake.align = lambda segments, *a, **kw: {"segments": segments}
    fake.assign_word_speakers = lambda turns, result: {"segments": []}
    diarize_module = types.ModuleType("whisperx.diarize")
    diarize_module.DiarizationPipeline = lambda **kw: (lambda audio, **kw: "turns")
    monkeypatch.setitem(sys.modules, "whisperx", fake)
    monkeypatch.setitem(sys.modules, "whisperx.diarize", diarize_module)
    monkeypatch.setattr(service, "_models", {})


def test_asr_threads_follow_omp_num_threads(monkeypatch):
    seen = {}
    fake_whisperx(monkeypatch, seen)
    monkeypatch.setenv("OMP_NUM_THREADS", "12")
    service.load_models()
    assert seen["asr"]["threads"] == 12


def test_asr_threads_default_to_four(monkeypatch):
    seen = {}
    fake_whisperx(monkeypatch, seen)
    monkeypatch.delenv("OMP_NUM_THREADS", raising=False)
    service.load_models()
    assert seen["asr"]["threads"] == 4


def test_run_logs_audio_length_and_step_times(monkeypatch, caplog):
    fake_whisperx(monkeypatch, {})
    with caplog.at_level(logging.INFO, logger="whisper-worker"):
        service.run_whisperx("x")
    [line] = [r.getMessage() for r in caplog.records if "audio" in r.getMessage()]
    assert line.startswith("audio 90s:") and all(f"{step} " in line for step in ("asr", "align", "diarize"))


def test_diarize_model_uses_baked_folder_when_present(tmp_path, monkeypatch):
    monkeypatch.setenv("DIARIZE_MODEL_DIR", str(tmp_path))
    assert service.diarize_model() == str(tmp_path)


def test_diarize_model_falls_back_to_hub_without_folder(tmp_path, monkeypatch):
    monkeypatch.setenv("DIARIZE_MODEL_DIR", str(tmp_path / "missing"))
    assert service.diarize_model() is None


@pytest.mark.parametrize("handler,expected", [
    (lambda request: httpx.Response(403), "HTTP 403"),
    (lambda request: (_ for _ in ()).throw(httpx.ReadTimeout("slow", request=request)), "ReadTimeout"),
], ids=["status", "timeout"])
def test_download_failure_log_names_the_cause_not_the_url(monkeypatch, caplog, handler, expected):
    fake_stream(monkeypatch, handler)
    caplog.set_level(logging.DEBUG)
    client, _ = api(next_job())
    assert service.poll_once(client, API, SECRET) is False
    [line] = [r.getMessage() for r in caplog.records if "failed:" in r.getMessage()]
    assert line == f"submission 42 failed: DownloadFailed ({expected})"
    assert "sig-synthetic" not in caplog.text and "r2.example" not in caplog.text
