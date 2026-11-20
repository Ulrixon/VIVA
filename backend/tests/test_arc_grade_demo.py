import importlib.util
import json
from decimal import Decimal
from pathlib import Path

import httpx

BACKEND = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("arc_grade_demo", BACKEND / "scripts" / "arc_grade_demo.py")
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)

URL = "https://llm-api.arc.vt.edu/api/v1/chat/completions"


def valid_reply(request):
    criteria = json.loads(request.content)["response_format"]["json_schema"]["schema"]["properties"]["criteria"]
    ids = criteria["items"]["properties"]["criterion_id"]["enum"]
    content = {"criteria": [{"criterion_id": i, "score": 0, "segment_ids": ["102"], "rationale": "Synthetic."} for i in ids]}
    return httpx.Response(
        200,
        json={"model": "gpt-oss-120b", "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(content)}}]},
    )


def test_load_fixture():
    questions, criteria, segments = demo.load_fixture(demo.RUBRIC_PATH, demo.FIXTURE_PATH)
    assert len(questions) == 3
    assert [c.id for c in criteria] == ["1", "2", "3", "4"]
    edge = next(c for c in criteria if c.name == "Edge Cases")
    assert tuple(lv.points for lv in edge.levels) == (Decimal("3"), Decimal("1.5"), Decimal("0"))
    assert all(s.id.isdigit() for s in segments)
    assert {"student", "examiner", "unknown"} <= {s.speaker for s in segments}


def test_run_with_mock_transport():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        return valid_reply(request)

    client = httpx.Client(
        base_url="https://llm-api.arc.vt.edu/api/v1",
        headers={"Authorization": "Bearer test-key"},
        transport=httpx.MockTransport(handler),
    )
    result = demo.run(client)
    assert seen == {"url": URL, "auth": "Bearer test-key"}
    assert result["prompt_version"] == "13.1-v1"
    assert result["model"] == "gpt-oss-120b"
    assert [s["status"] for s in result["suggestions"]] == ["ok"] * 4


def test_main_refuses_http_base_url(monkeypatch, capsys):
    monkeypatch.setenv("ARC_API_KEY", "test-key")
    monkeypatch.setenv("ARC_API_BASE_URL", "http://x")
    monkeypatch.setattr(demo.httpx, "Client", lambda *a, **k: (_ for _ in ()).throw(AssertionError("no request")))
    assert demo.main() != 0
    assert "https" in capsys.readouterr().err


def test_main_requires_key(monkeypatch, capsys):
    monkeypatch.delenv("ARC_API_KEY", raising=False)
    assert demo.main() != 0
    assert "ARC_API_KEY" in capsys.readouterr().err


def test_http_error_prints_status_only(monkeypatch, capsys):
    monkeypatch.setenv("ARC_API_KEY", "sk-test-secret")
    monkeypatch.delenv("ARC_API_BASE_URL", raising=False)
    real_client = httpx.Client
    monkeypatch.setattr(
        demo.httpx,
        "Client",
        lambda **kw: real_client(**kw, transport=httpx.MockTransport(lambda r: httpx.Response(500, text="SECRET"))),
    )
    assert demo.main() != 0
    out = capsys.readouterr()
    assert "500" in out.err
    assert "SECRET" not in out.err + out.out
    assert "sk-test-secret" not in out.err + out.out
