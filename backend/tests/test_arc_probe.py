import asyncio
import importlib.util
import json
from pathlib import Path

import httpx

from llm.arc_client import ArcClient
from llm.config import ArcSettings

PROBE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "arc_probe.py"
spec = importlib.util.spec_from_file_location("arc_probe", PROBE_PATH)
arc_probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(arc_probe)

FAKE_KEY = "test-key-not-real-0123456789"


def chat_body(content):
    return {"model": "m1", "choices": [{"message": {"content": content}, "finish_reason": "stop"}], "usage": {"total_tokens": 9}}


def fake_arc(request):
    body = json.loads(request.content)
    if request.url.path.endswith("/embeddings"):
        return httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.0] * 4}]})
    response_format = body.get("response_format", {}).get("type")
    if response_format == "json_schema":
        return httpx.Response(400, json={"error": {"code": "unsupported_parameter", "message": "nope"}})
    if response_format == "json_object":
        return httpx.Response(200, json=chat_body('{"ok": true}'))
    return httpx.Response(200, json=chat_body("OK"))


def run_probe():
    async def go():
        settings = ArcSettings(api_key=FAKE_KEY, base_url="https://arc.example.test/api/v1")
        async with ArcClient(settings, transport=httpx.MockTransport(fake_arc), max_retries=0) as client:
            return await arc_probe.run_checks(client, ["m1"], "emb")

    return asyncio.run(go())


def test_run_checks_records_each_outcome_without_stopping():
    rows = {(row.model, row.check): row for row in run_probe()}

    assert rows[("m1", "chat")].outcome == "ok"
    assert rows[("m1", "json_object")].outcome == "ok"
    schema = rows[("m1", "json_schema")]
    assert schema.outcome == "failed"
    assert schema.detail == "ArcRequestError HTTP 400 code=unsupported_parameter"
    assert rows[("emb", "embedding")].outcome == "ok"
    assert rows[("emb", "embedding")].detail == "dimensions=4"


def test_report_never_contains_the_key():
    assert FAKE_KEY not in arc_probe.format_report(run_probe())


def test_without_live_flag_sends_nothing_and_needs_no_key(monkeypatch, capsys):
    monkeypatch.delenv("ARC_API_KEY", raising=False)

    def fail_if_built(*args, **kwargs):
        raise AssertionError("dry run must not create a client")

    monkeypatch.setattr(arc_probe, "ArcClient", fail_if_built)

    assert arc_probe.main([]) == 0
    assert "--live" in capsys.readouterr().out


def test_live_without_key_exits_with_config_error(monkeypatch, capsys):
    monkeypatch.delenv("ARC_API_KEY", raising=False)

    assert arc_probe.main(["--live"]) == 2
    assert "ARC_API_KEY is not set" in capsys.readouterr().err
