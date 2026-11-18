import json

import httpx
import pytest

import worker as service

KEY = "arc-key-synthetic"
ARC = "https://arc.example/api/v1/chat/completions"
REQUEST = {"model": "gpt-oss-120b", "messages": [{"role": "user", "content": "synthetic"}]}
REPLY = {"model": "gpt-oss-120b", "choices": [{"finish_reason": "stop", "message": {"content": "{}"}}]}


def arc(respond):
    """A client whose transport answers every request with respond(request); returns (client, calls)."""
    calls = []

    def handler(request):
        calls.append(request)
        return respond(request)

    return httpx.Client(transport=httpx.MockTransport(handler)), calls


def raises(error):
    def respond(request):
        raise error("synthetic", request=request)

    return respond


def test_valid_job_id():
    assert service.valid_job_id("12")
    for bad in ("12a", "", " 12", "١٢", 12, None):
        assert not service.valid_job_id(bad), bad


def test_valid_request_accepts_grading_body():
    assert service.valid_request(REQUEST)


@pytest.mark.parametrize("request_body", [
    ["not", "a", "dict"],
    {"messages": []},
    {**REQUEST, "model": "gpt-4o"},
    {**REQUEST, "messages": [{"role": "user", "content": "x" * service.MAX_BODY_CHARS}]},
])
def test_valid_request_rejects(request_body):
    assert not service.valid_request(request_body)


def test_grade_bad_request_skips_arc():
    client, calls = arc(lambda request: httpx.Response(200, json=REPLY))
    assert service.grade(client, ARC, KEY, "7", {"model": "x"}) == {"job_id": "7", "error": "bad_job"}
    assert calls == []


def test_grade_posts_body_to_arc_with_key():
    client, calls = arc(lambda request: httpx.Response(200, json=REPLY))
    assert service.grade(client, ARC, KEY, "7", REQUEST) == {"job_id": "7", "response": REPLY}
    [call] = calls
    assert call.method == "POST" and str(call.url) == ARC
    assert call.headers["authorization"] == f"Bearer {KEY}"
    assert json.loads(call.content) == REQUEST


def test_grade_uses_180s_timeout():
    client, calls = arc(lambda request: httpx.Response(200, json=REPLY))
    service.grade(client, ARC, KEY, "7", REQUEST)
    timeout = calls[0].extensions["timeout"]
    assert timeout["read"] == 180 and timeout["connect"] == 10


def test_grade_timeout_is_reported_once():
    client, calls = arc(raises(httpx.ReadTimeout))
    assert service.grade(client, ARC, KEY, "7", REQUEST) == {"job_id": "7", "error": "arc_timeout"}
    assert len(calls) == 1


def test_grade_unreachable():
    client, _ = arc(raises(httpx.ConnectError))
    assert service.grade(client, ARC, KEY, "7", REQUEST)["error"] == "arc_unreachable"


@pytest.mark.parametrize("status", [429, 500, 401])
def test_grade_http_error_is_not_retried(status):
    client, calls = arc(lambda request: httpx.Response(status, json={"error": "synthetic"}))
    assert service.grade(client, ARC, KEY, "7", REQUEST) == {"job_id": "7", "error": f"arc_http_{status}"}
    assert len(calls) == 1


@pytest.mark.parametrize("response", [
    httpx.Response(200, text="<html>VPN required</html>"),
    httpx.Response(200, json=[1]),
])
def test_grade_bad_json(response):
    client, _ = arc(lambda request: response)
    assert service.grade(client, ARC, KEY, "7", REQUEST)["error"] == "arc_bad_json"
