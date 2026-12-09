import json
import logging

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


@pytest.mark.parametrize("status", [500, 401])
def test_grade_http_error_is_not_retried(status, sleeps):
    client, calls = arc(lambda request: httpx.Response(status, json={"error": "synthetic"}))
    assert service.grade(client, ARC, KEY, "7", REQUEST) == {"job_id": "7", "error": f"arc_http_{status}"}
    assert len(calls) == 1 and sleeps == []


def test_grade_waits_and_retries_once_after_429(sleeps):
    replies = iter([httpx.Response(429, json={"error": "busy"}), httpx.Response(200, json=REPLY)])
    client, calls = arc(lambda request: next(replies))
    assert service.grade(client, ARC, KEY, "7", REQUEST) == {"job_id": "7", "response": REPLY}
    assert len(calls) == 2 and sleeps == [60]


def test_grade_fails_after_a_second_429(sleeps):
    client, calls = arc(lambda request: httpx.Response(429, json={"error": "busy"}))
    assert service.grade(client, ARC, KEY, "7", REQUEST) == {"job_id": "7", "error": "arc_http_429"}
    assert len(calls) == 2 and sleeps == [60]


@pytest.mark.parametrize("response", [
    httpx.Response(200, text="<html>VPN required</html>"),
    httpx.Response(200, json=[1]),
])
def test_grade_bad_json(response):
    client, _ = arc(lambda request: response)
    assert service.grade(client, ARC, KEY, "7", REQUEST)["error"] == "arc_bad_json"


# --- Task 2: poll loop and result posting ---


SECRET = "worker-secret-synthetic"
API = "https://api.example"


@pytest.fixture
def sleeps(monkeypatch):
    seen = []
    monkeypatch.setattr(service.time, "sleep", seen.append)
    return seen


def world(next_response, arc_respond=lambda request: httpx.Response(200, json=REPLY), results=(200,), kind="grading"):
    """API and ARC behind one transport. results: status codes for successive /result posts."""
    calls = {"next": [], "result": [], "arc": []}
    statuses = iter(results)

    def handler(request):
        if request.url.host == "arc.example":
            calls["arc"].append(request)
            return arc_respond(request)
        if request.url.path == f"/internal/{kind}/next":
            calls["next"].append(request)
            return next_response
        assert request.url.path == f"/internal/{kind}/result"
        calls["result"].append(request)
        return httpx.Response(next(statuses), json={})

    return httpx.Client(transport=httpx.MockTransport(handler)), calls


def job(request=REQUEST, job_id="7"):
    return httpx.Response(200, json={"job_id": job_id, "request": request})


def run(client):
    return service.poll_once(client, API, SECRET, ARC, KEY)


def posted(calls):
    return [json.loads(request.content) for request in calls["result"]]


def test_no_job(sleeps):
    client, calls = world(httpx.Response(204))
    assert run(client) is False
    assert calls["arc"] == [] and calls["result"] == []


def test_bad_secret_is_logged_and_skips_arc(sleeps, caplog):
    client, calls = world(httpx.Response(401, json={"detail": "Invalid worker token"}))
    assert run(client) is False
    assert calls["arc"] == [] and calls["result"] == []
    assert "401" in caplog.text


@pytest.mark.parametrize("reply", [
    httpx.Response(200, json={}),
    httpx.Response(200, text="not json"),
    job(job_id="x1"),
    job(job_id=7),
])
def test_unusable_next_skips_arc_and_result(sleeps, reply):
    client, calls = world(reply)
    assert run(client) is False
    assert calls["arc"] == [] and calls["result"] == []


def test_next_unreachable(sleeps):
    def handler(request):
        raise httpx.ConnectError("synthetic", request=request)

    assert run(httpx.Client(transport=httpx.MockTransport(handler))) is False


def test_happy_path_posts_arc_reply(sleeps):
    client, calls = world(job())
    assert run(client) is True
    assert posted(calls) == [{"job_id": "7", "response": REPLY}]
    for request in calls["next"] + calls["result"]:
        assert request.headers["authorization"] == f"Bearer {SECRET}"
    assert calls["arc"][0].headers["authorization"] == f"Bearer {KEY}"


def test_arc_timeout_is_reported(sleeps):
    client, calls = world(job(), arc_respond=raises(httpx.ReadTimeout))
    assert run(client) is False  # stored, but main must still back off
    assert posted(calls) == [{"job_id": "7", "error": "arc_timeout"}]
    assert len(calls["arc"]) == 1


def test_bad_job_is_reported_without_arc(sleeps):
    client, calls = world(job(request={**REQUEST, "model": "other"}))
    assert run(client) is False
    assert posted(calls) == [{"job_id": "7", "error": "bad_job"}]
    assert calls["arc"] == []


def test_result_retries_server_errors(sleeps):
    client, calls = world(job(), results=(503, 503, 200))
    assert run(client) is True
    assert len(calls["result"]) == 3 and sleeps == [5, 10]
    assert len(calls["arc"]) == 1


def test_result_stops_on_client_error(sleeps):
    client, calls = world(job(), results=(409,))
    assert run(client) is False
    assert len(calls["result"]) == 1 and sleeps == []


def test_result_gives_up_after_three_tries(sleeps):
    client, calls = world(job(), results=(503, 503, 503))
    assert run(client) is False
    assert len(calls["result"]) == 3


def test_result_unreachable_is_retried(sleeps):
    tries = iter([httpx.ConnectError, None])

    def handler(request):
        if request.url.host == "arc.example":
            return httpx.Response(200, json=REPLY)
        if request.url.path.endswith("/next"):
            return job()
        error = next(tries)
        if error:
            raise error("synthetic", request=request)
        return httpx.Response(200, json={})

    assert run(httpx.Client(transport=httpx.MockTransport(handler))) is True


def test_logs_hold_no_secrets_or_transcript(sleeps, caplog):
    caplog.set_level(logging.DEBUG)
    for client, _ in (
        world(job()),
        world(job(), arc_respond=raises(httpx.ReadTimeout)),
        world(job(), arc_respond=lambda request: httpx.Response(200, text="synthetic <html>")),
        world(job(), arc_respond=lambda request: httpx.Response(500, text="synthetic ARC error")),
        world(job(), results=(409,)),
        world(job(), results=(503, 503, 503)),
        world(httpx.Response(401, text="synthetic")),
    ):
        run(client)
    assert caplog.text
    for secret in (KEY, SECRET, "synthetic"):
        assert secret not in caplog.text


def test_job_outcome_is_logged(sleeps, caplog):
    caplog.set_level(logging.INFO)
    run(world(job(), arc_respond=raises(httpx.ReadTimeout))[0])
    assert "job 7: arc_timeout" in caplog.text


ENV = {"VIVA_API_URL": API, "GRADING_WORKER_SECRET": SECRET, "ARC_API_KEY": KEY}


@pytest.mark.parametrize("missing", sorted(ENV))
def test_main_requires_env(monkeypatch, missing):
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv(missing)
    with pytest.raises(SystemExit, match=missing):
        service.main([])


def test_main_requires_https_arc(monkeypatch):
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("ARC_API_BASE_URL", "http://arc.example/api/v1")
    with pytest.raises(SystemExit, match="https"):
        service.main([])


def test_main_polls_with_fixed_arc_url(monkeypatch, sleeps):
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("ARC_API_BASE_URL", "https://arc.example/api/v1/")
    seen = []

    def poll_once(client, api_url, secret, arc_url, arc_key, kind):
        seen.append((api_url, secret, arc_url, arc_key, kind))
        if len(seen) == 3:
            raise KeyboardInterrupt
        return False

    monkeypatch.setattr(service, "poll_once", poll_once)
    with pytest.raises(KeyboardInterrupt):
        service.main([])
    # Grading, then draft summaries (task 19.2); one sleep only when neither had work.
    assert [s[4] for s in seen] == ["grading", "summary", "grading"]
    assert seen[0][:4] == (API, SECRET, ARC, KEY) and sleeps == [30.0]


def test_main_keeps_going_while_either_queue_has_work(monkeypatch, sleeps):
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    results = iter([False, True, KeyboardInterrupt])

    def poll_once(*args):
        result = next(results)
        if result is KeyboardInterrupt:
            raise KeyboardInterrupt
        return result

    monkeypatch.setattr(service, "poll_once", poll_once)
    with pytest.raises(KeyboardInterrupt):
        service.main([])
    assert sleeps == []


def test_summary_jobs_use_the_summary_routes(sleeps):
    client, calls = world(job(), kind="summary")
    assert service.poll_once(client, API, SECRET, ARC, KEY, "summary") is True
    assert posted(calls) == [{"job_id": "7", "response": REPLY}]


def test_arc_outage_backs_off_instead_of_draining_queue(sleeps):
    """Off the VPN ARC answers 403 at once: each failure is reported, but poll_once returns False
    so main sleeps instead of claiming and failing every queued job in seconds."""
    client, calls = world(job(), arc_respond=lambda request: httpx.Response(403, text="forbidden"))
    assert run(client) is False
    assert posted(calls) == [{"job_id": "7", "error": "arc_http_403"}]


def test_nan_request_is_bad_job_not_a_crash():
    client, calls = arc(lambda request: httpx.Response(200, json=REPLY))
    body = service.grade(client, ARC, KEY, "7", {**REQUEST, "temperature": float("nan")})
    assert body == {"job_id": "7", "error": "bad_job"} and calls == []


def test_size_guard_counts_characters_as_sent():
    """httpx sends UTF-8 (ensure_ascii=False); "é" must count once, not as a 6-char escape."""
    text = "é" * 60_000
    assert service.valid_request({**REQUEST, "messages": [{"role": "user", "content": text}]})


def test_deeply_nested_next_reply_is_skipped(sleeps):
    nested = b"[" * 100_000 + b"]" * 100_000
    client, calls = world(httpx.Response(200, content=nested, headers={"content-type": "application/json"}))
    assert run(client) is False
    assert calls["arc"] == [] and calls["result"] == []
