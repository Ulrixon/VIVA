import importlib.util
import json
from pathlib import Path

import httpx

PROBE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "assemblyai_probe.py"
spec = importlib.util.spec_from_file_location("assemblyai_probe", PROBE_PATH)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)

FAKE_KEY = "test-key-not-real-0123456789"
NO_SLEEP = {"sleep": lambda s: None}

COMPLETED = {
    "id": "t1",
    "status": "completed",
    "speech_model_used": "universal-3-5-pro",
    "audio_duration": 10,
    "text": "SECRETWORD hello",
    "words": [
        {"text": "SECRETWORD", "start": 500, "end": 1200, "speaker": "A"},
        {"text": "hello", "start": 8000, "end": 9500, "speaker": "B"},
    ],
    "utterances": [
        {"speaker": "A", "start": 500, "end": 1200, "text": "SECRETWORD"},
        {"speaker": "B", "start": 8000, "end": 9500, "text": "hello"},
    ],
}


class FakeAssemblyAI:
    """Records requests; GET returns each item of `polls` in turn (last one repeats)."""

    def __init__(self, polls=(None, COMPLETED), submit_status=200):
        self.requests = []
        self.polls = [p or {"id": "t1", "status": "processing"} for p in polls]
        self.submit_status = submit_status
        self.gets = 0

    def __call__(self, request):
        self.requests.append(request)
        if request.method == "POST":
            if self.submit_status != 200:
                return httpx.Response(self.submit_status, json={"error": "bad model"})
            return httpx.Response(200, json={"id": "t1", "status": "queued"})
        if request.method == "GET":
            item = self.polls[min(self.gets, len(self.polls) - 1)]
            self.gets += 1
            if isinstance(item, Exception):
                raise item
            return httpx.Response(200, json=item)
        return httpx.Response(200, json={"id": "t1", "status": "completed"})

    def methods(self):
        return [r.method for r in self.requests]


def client_for(fake):
    return httpx.Client(base_url=probe.BASE_URL, headers={"authorization": FAKE_KEY}, transport=httpx.MockTransport(fake))


def test_submit_body_and_auth_header():
    fake = FakeAssemblyAI()
    probe.probe_model(client_for(fake), "universal-3-5-pro", **NO_SLEEP)
    submit = fake.requests[0]
    assert submit.method == "POST" and submit.url.path == "/v2/transcript"
    assert json.loads(submit.content) == {
        "audio_url": probe.SAMPLE_AUDIO_URL,
        "speech_models": ["universal-3-5-pro"],
        "speaker_labels": True,
    }
    assert submit.headers["authorization"] == FAKE_KEY


def test_completed_row():
    fake = FakeAssemblyAI()
    row = probe.probe_model(client_for(fake), "universal-3-5-pro", **NO_SLEEP)
    assert row.status == "completed"
    assert row.used == "universal-3-5-pro"
    assert row.duration_s == 10
    assert row.words == 2
    assert row.ms_timestamps is True
    assert row.speakers == 2
    assert row.delete_status == 200
    assert fake.requests[-1].method == "DELETE" and fake.requests[-1].url.path == "/v2/transcript/t1"


def test_error_status_row_still_deletes():
    fake = FakeAssemblyAI(polls=[{"id": "t1", "status": "error", "error": "audio unreachable"}])
    row = probe.probe_model(client_for(fake), "universal-3-5-pro", **NO_SLEEP)
    assert row.status == "error: audio unreachable"
    assert "DELETE" in fake.methods()


def test_submit_400_is_rejected_row():
    fake = FakeAssemblyAI(submit_status=400)
    row = probe.probe_model(client_for(fake), "universal-3-pro", **NO_SLEEP)
    assert row.status == "rejected HTTP 400: bad model"
    assert fake.methods() == ["POST"]


def test_rejected_non_json_body_and_long_reason():
    transport = httpx.MockTransport(lambda request: httpx.Response(502, text="<html>gateway</html>"))
    client = httpx.Client(base_url=probe.BASE_URL, transport=transport)
    assert probe.probe_model(client, "universal-3-pro", **NO_SLEEP).status == "rejected HTTP 502"
    transport = httpx.MockTransport(lambda request: httpx.Response(400, json={"error": "x" * 500}))
    client = httpx.Client(base_url=probe.BASE_URL, transport=transport)
    assert probe.probe_model(client, "universal-3-pro", **NO_SLEEP).status == "rejected HTTP 400: " + "x" * 80


def test_poll_http_error_is_failed_row(monkeypatch, capsys):
    monkeypatch.setenv("ASSEMBLYAI_API_KEY", FAKE_KEY)
    monkeypatch.setattr(probe.time, "sleep", lambda s: None)
    fake = FakeAssemblyAI(polls=[httpx.ConnectError("boom")])
    assert probe.main(["--live"], transport=httpx.MockTransport(fake)) == 0
    out = capsys.readouterr().out
    assert out.count("failed ConnectError") == 2
    assert fake.methods().count("POST") == 2


def test_stuck_transcript_times_out():
    fake = FakeAssemblyAI(polls=[None])
    row = probe.probe_model(client_for(fake), "universal-3-5-pro", max_polls=3, **NO_SLEEP)
    assert row.status == "timeout"
    assert fake.methods().count("GET") == 3
    assert fake.methods()[-1] == "DELETE"


def test_timestamps_in_ms_detects_seconds():
    assert probe.timestamps_in_ms([{"start": 0.5, "end": 9.5}], 10) is False
    assert probe.timestamps_in_ms([{"start": 500, "end": 9500}], 10) is True


def test_timestamps_in_ms_empty_words():
    assert probe.timestamps_in_ms([], 10) is False


def test_dry_run_sends_nothing(capsys):
    fake = FakeAssemblyAI()
    assert probe.main([], transport=httpx.MockTransport(fake)) == 0
    assert fake.requests == []
    out = capsys.readouterr().out
    assert all(model in out for model in probe.MODELS)


def test_live_without_key_exits_2(monkeypatch, capsys):
    for value in (None, "  "):
        if value is None:
            monkeypatch.delenv("ASSEMBLYAI_API_KEY", raising=False)
        else:
            monkeypatch.setenv("ASSEMBLYAI_API_KEY", value)
        fake = FakeAssemblyAI()
        assert probe.main(["--live"], transport=httpx.MockTransport(fake)) == 2
        assert fake.requests == []
        assert "ASSEMBLYAI_API_KEY" in capsys.readouterr().err


def test_report_never_contains_key_or_text(monkeypatch, capsys):
    monkeypatch.setenv("ASSEMBLYAI_API_KEY", FAKE_KEY)
    monkeypatch.setattr(probe.time, "sleep", lambda s: None)
    assert probe.main(["--live"], transport=httpx.MockTransport(FakeAssemblyAI())) == 0
    captured = capsys.readouterr()
    for secret in (FAKE_KEY, "SECRETWORD"):
        assert secret not in captured.out and secret not in captured.err
    assert "completed" in captured.out
