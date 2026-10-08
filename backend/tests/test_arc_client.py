import asyncio
import json
import logging

import httpx
import pytest

from llm.arc_client import (
    ArcAuthError,
    ArcBadResponse,
    ArcClient,
    ArcRateLimited,
    ArcRequestError,
    ArcTimeout,
    ArcUnavailable,
)
from llm.config import ArcSettings

FAKE_KEY = "test-key-not-real-0123456789"
SETTINGS = ArcSettings(api_key=FAKE_KEY, base_url="https://arc.example.test/api/v1")


def chat_body(content, model="gpt-oss-120b"):
    return {
        "model": model,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": 5, "completion_tokens": 1, "total_tokens": 6},
    }


class FakeArc:
    """Serves queued responses through httpx.MockTransport and records requests and sleeps."""

    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests = []
        self.sleeps = []

    def handler(self, request):
        self.requests.append(request)
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response

    async def sleep(self, seconds):
        self.sleeps.append(seconds)

    def client(self, **kwargs):
        return ArcClient(SETTINGS, transport=httpx.MockTransport(self.handler), sleep=self.sleep, **kwargs)


def run(coro_fn):
    async def wrapper():
        return await coro_fn()

    return asyncio.run(wrapper())


def chat(fake, messages=None, **kwargs):
    async def go():
        async with fake.client() as client:
            return await client.chat(messages or [{"role": "user", "content": "hi"}], **kwargs)

    return run(go)


# --- successful requests -------------------------------------------------


def test_chat_posts_openai_format_with_bearer_auth():
    fake = FakeArc(httpx.Response(200, json=chat_body("Hello")))

    result = chat(fake, [{"role": "user", "content": "hi"}])

    request = fake.requests[0]
    assert request.method == "POST"
    assert str(request.url) == "https://arc.example.test/api/v1/chat/completions"
    assert request.headers["Authorization"] == f"Bearer {FAKE_KEY}"
    assert json.loads(request.content) == {
        "model": "gpt-oss-120b",
        "messages": [{"role": "user", "content": "hi"}],
    }
    assert result.text == "Hello"
    assert result.model == "gpt-oss-120b"
    assert result.finish_reason == "stop"
    assert result.usage == {"prompt_tokens": 5, "completion_tokens": 1, "total_tokens": 6}
    assert result.data is None


def test_chat_model_override_and_options_are_sent():
    fake = FakeArc(httpx.Response(200, json=chat_body("ok", model="GLM-5.3")))

    chat(fake, model="GLM-5.3", reasoning_effort="low", max_tokens=16)

    body = json.loads(fake.requests[0].content)
    assert body["model"] == "GLM-5.3"
    assert body["reasoning_effort"] == "low"
    assert body["max_tokens"] == 16


def test_json_mode_requests_json_object_and_parses_content():
    fake = FakeArc(httpx.Response(200, json=chat_body('{"score": 3, "ids": [1, 2]}')))

    result = chat(fake, json_mode=True)

    assert json.loads(fake.requests[0].content)["response_format"] == {"type": "json_object"}
    assert result.data == {"score": 3, "ids": [1, 2]}


def test_json_mode_keeps_an_explicit_response_format():
    schema_format = {"type": "json_schema", "json_schema": {"name": "x", "schema": {"type": "object"}}}
    fake = FakeArc(httpx.Response(200, json=chat_body("{}")))

    result = chat(fake, json_mode=True, response_format=schema_format)

    assert json.loads(fake.requests[0].content)["response_format"] == schema_format
    assert result.data == {}


def test_json_mode_with_non_json_content_raises_bad_response_without_content():
    fake = FakeArc(httpx.Response(200, json=chat_body("Sure! Here is the score: three")))

    with pytest.raises(ArcBadResponse) as excinfo:
        chat(fake, json_mode=True)

    assert "three" not in str(excinfo.value)


def test_success_body_without_choices_raises_bad_response():
    fake = FakeArc(httpx.Response(200, json={"unexpected": True}))

    with pytest.raises(ArcBadResponse):
        chat(fake)


def test_embed_posts_inputs_and_returns_vectors_in_index_order():
    body = {
        "model": "Qwen3-Embedding-4B",
        "data": [
            {"index": 1, "embedding": [0.3, 0.4]},
            {"index": 0, "embedding": [0.1, 0.2]},
        ],
    }
    fake = FakeArc(httpx.Response(200, json=body))

    async def go():
        async with fake.client() as client:
            return await client.embed(["first", "second"])

    vectors = run(go)

    request = fake.requests[0]
    assert str(request.url) == "https://arc.example.test/api/v1/embeddings"
    assert json.loads(request.content) == {"model": "Qwen3-Embedding-4B", "input": ["first", "second"]}
    assert vectors == [[0.1, 0.2], [0.3, 0.4]]


# --- retries ---------------------------------------------------------------


def test_429_waits_for_body_retry_after_s_then_succeeds():
    limited = httpx.Response(429, json={"error": {"reason": "user_concurrent", "retry_after_s": 7}})
    fake = FakeArc(limited, httpx.Response(200, json=chat_body("ok")))

    result = chat(fake)

    assert result.text == "ok"
    assert fake.sleeps == [7.0]
    assert len(fake.requests) == 2


def test_429_falls_back_to_retry_after_header():
    limited = httpx.Response(429, headers={"Retry-After": "3"}, json={"error": {"code": "queue_full"}})
    fake = FakeArc(limited, httpx.Response(200, json=chat_body("ok")))

    chat(fake)

    assert fake.sleeps == [3.0]


def test_429_wait_longer_than_cap_raises_without_sleeping():
    limited = httpx.Response(429, json={"error": {"reason": "tokens_per_minute", "retry_after_s": 90}})
    fake = FakeArc(limited)

    with pytest.raises(ArcRateLimited) as excinfo:
        chat(fake)

    assert fake.sleeps == []
    assert excinfo.value.retry_after_s == 90.0
    assert excinfo.value.reason == "tokens_per_minute"
    assert excinfo.value.status_code == 429


def test_persistent_429_raises_rate_limited_after_retries():
    limited = {"error": {"reason": "user_concurrent", "retry_after_s": 1}}
    fake = FakeArc(*[httpx.Response(429, json=limited) for _ in range(3)])

    with pytest.raises(ArcRateLimited):
        chat(fake)

    assert len(fake.requests) == 3
    assert fake.sleeps == [1.0, 1.0]


def test_5xx_uses_exponential_backoff_then_raises_unavailable():
    fake = FakeArc(*[httpx.Response(503, text="upstream down") for _ in range(3)])

    with pytest.raises(ArcUnavailable) as excinfo:
        chat(fake)

    assert len(fake.requests) == 3
    assert len(fake.sleeps) == 2
    assert 1.0 <= fake.sleeps[0] <= 1.25
    assert 2.0 <= fake.sleeps[1] <= 2.5
    assert excinfo.value.status_code == 503


def test_connect_error_is_retried_then_succeeds():
    fake = FakeArc(httpx.ConnectError("connection refused"), httpx.Response(200, json=chat_body("ok")))

    assert chat(fake).text == "ok"
    assert len(fake.requests) == 2


def test_connect_error_every_attempt_raises_unavailable():
    fake = FakeArc(*[httpx.ConnectError("connection refused") for _ in range(3)])

    with pytest.raises(ArcUnavailable):
        chat(fake)

    assert len(fake.requests) == 3


def test_read_timeout_is_not_retried():
    fake = FakeArc(httpx.ReadTimeout("timed out"))

    with pytest.raises(ArcTimeout):
        chat(fake)

    assert len(fake.requests) == 1
    assert fake.sleeps == []


def test_max_retries_zero_makes_a_single_attempt():
    fake = FakeArc(httpx.Response(503))

    async def go():
        async with fake.client(max_retries=0) as client:
            await client.chat([{"role": "user", "content": "hi"}])

    with pytest.raises(ArcUnavailable):
        run(go)

    assert len(fake.requests) == 1


# --- non-retryable errors and safe reporting --------------------------------


@pytest.mark.parametrize("status", [401, 403])
def test_auth_failures_are_not_retried(status):
    fake = FakeArc(httpx.Response(status, json={"detail": "Invalid API key"}))

    with pytest.raises(ArcAuthError) as excinfo:
        chat(fake)

    assert len(fake.requests) == 1
    assert excinfo.value.status_code == status


def test_413_is_not_retried_and_reports_the_error_code():
    fake = FakeArc(httpx.Response(413, json={"error": {"code": "buffered_max_tokens_exceeded"}}))

    with pytest.raises(ArcRequestError) as excinfo:
        chat(fake)

    assert len(fake.requests) == 1
    assert excinfo.value.status_code == 413
    assert excinfo.value.code == "buffered_max_tokens_exceeded"
    assert "buffered_max_tokens_exceeded" in str(excinfo.value)


def test_error_reporting_excludes_key_prompt_and_server_free_text(caplog):
    prompt = "Student said the mitochondria is the powerhouse"
    echo = {"error": {"code": "bad request: " + prompt, "message": f"bad key {FAKE_KEY} for {prompt}"}}
    fake = FakeArc(httpx.Response(429, json={"error": {"retry_after_s": 1}}), httpx.Response(400, json=echo))

    caplog.set_level(logging.DEBUG)
    with pytest.raises(ArcRequestError) as excinfo:
        chat(fake, [{"role": "user", "content": prompt}])

    reported = " ".join([str(excinfo.value), repr(excinfo.value), caplog.text])
    assert FAKE_KEY not in reported
    assert "mitochondria" not in reported
    assert excinfo.value.code is None
    assert "429" in caplog.text


def test_transport_error_is_not_chained_to_the_request():
    fake = FakeArc(httpx.ReadTimeout("timed out"))

    with pytest.raises(ArcTimeout) as excinfo:
        chat(fake)

    assert excinfo.value.__cause__ is None
    assert excinfo.value.__suppress_context__ is True


def test_client_repr_does_not_contain_the_key():
    async def go():
        async with FakeArc().client() as client:
            return repr(client)

    assert FAKE_KEY not in run(go)
