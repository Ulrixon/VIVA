"""Async client for the VT ARC LLM API (OpenAI-compatible), Sprint 1 task 5.3.

Uses httpx's async client, which Cloudflare Python Workers support; sync HTTP
clients do not work there. Create one client per request or task with
`async with ArcClient(settings) as client:`.

Error messages and logs carry only the HTTP status and short error
identifiers from ARC (`error.code`, `error.reason`). They never include the
API key, request bodies (which may contain student transcripts), or ARC's
free-text error messages.
"""

import asyncio
import json
import logging
import random
import re
from dataclasses import dataclass
from typing import Any

import httpx

from llm.config import ArcSettings

logger = logging.getLogger("viva.arc")

RETRYABLE_STATUS = {429, 500, 502, 503, 504}
_SAFE_IDENTIFIER = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")


class ArcError(Exception):
    """Base class for ARC API failures."""

    def __init__(self, message, *, status_code=None, code=None, reason=None):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.reason = reason


class ArcAuthError(ArcError):
    """401 or 403: the key is missing, invalid, or not allowed.

    In testing, requests from outside the VT network also returned 403
    (docs/integrations/arc-llm.md).
    """


class ArcRateLimited(ArcError):
    """429 that did not clear within the retry budget."""

    def __init__(self, message, *, retry_after_s=None, **kwargs):
        super().__init__(message, **kwargs)
        self.retry_after_s = retry_after_s


class ArcRequestError(ArcError):
    """A non-retryable 4xx, such as 400, 404, 413, or 422."""


class ArcUnavailable(ArcError):
    """5xx or connection failure that persisted through retries."""


class ArcTimeout(ArcError):
    """The request timed out after it was sent; it is not retried."""


class ArcBadResponse(ArcError):
    """A success response that could not be parsed as expected."""


@dataclass(frozen=True)
class ChatResult:
    text: str
    model: str | None
    finish_reason: str | None
    usage: dict | None
    data: Any = None  # Parsed JSON when json_mode=True.


class ArcClient:
    def __init__(
        self,
        settings: ArcSettings,
        *,
        max_retries: int = 2,
        backoff_base_seconds: float = 1.0,
        max_retry_delay_seconds: float = 30.0,
        transport: httpx.AsyncBaseTransport | None = None,
        sleep=asyncio.sleep,
    ):
        self.settings = settings
        self.max_retries = max_retries
        self.backoff_base_seconds = backoff_base_seconds
        self.max_retry_delay_seconds = max_retry_delay_seconds
        self._sleep = sleep
        self._http = httpx.AsyncClient(
            base_url=settings.base_url + "/",
            headers={"Authorization": f"Bearer {settings.api_key}"},
            timeout=settings.timeout_seconds,
            transport=transport,
        )

    def __repr__(self):
        return f"ArcClient(base_url={self.settings.base_url!r}, model={self.settings.model!r})"

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc_info):
        await self.aclose()

    async def aclose(self):
        await self._http.aclose()

    async def chat(self, messages, *, model=None, json_mode=False, **options) -> ChatResult:
        """POST /chat/completions. Extra options (reasoning_effort, max_tokens, ...) are sent as-is."""
        payload = {"model": model or self.settings.model, "messages": messages, **options}
        if json_mode:
            payload.setdefault("response_format", {"type": "json_object"})

        body = await self._post("chat/completions", payload)
        try:
            choice = body["choices"][0]
            text = choice["message"]["content"]
            if not isinstance(text, str):
                raise TypeError
        except (KeyError, IndexError, TypeError):
            raise ArcBadResponse("ARC chat response had no message content") from None

        data = None
        if json_mode:
            try:
                data = json.loads(text)
            except ValueError:
                raise ArcBadResponse("ARC chat response was not valid JSON") from None

        return ChatResult(
            text=text,
            model=body.get("model"),
            finish_reason=choice.get("finish_reason"),
            usage=body.get("usage"),
            data=data,
        )

    async def embed(self, texts, *, model=None) -> list[list[float]]:
        """POST /embeddings. Returns one vector per input, in input order."""
        body = await self._post("embeddings", {"model": model or self.settings.embedding_model, "input": texts})
        try:
            items = sorted(body["data"], key=lambda item: item["index"])
            vectors = [item["embedding"] for item in items]
        except (KeyError, TypeError):
            raise ArcBadResponse("ARC embedding response was malformed") from None
        if len(vectors) != len(texts):
            raise ArcBadResponse("ARC embedding response had the wrong number of vectors")
        return vectors

    async def _post(self, path, payload) -> dict:
        attempt = 0
        while True:
            try:
                response = await self._http.post(path, json=payload)
            except httpx.ConnectError:
                error = ArcUnavailable("Could not connect to ARC")
                delay = self._backoff(attempt)
            except httpx.ConnectTimeout:
                error = ArcUnavailable("Timed out connecting to ARC")
                delay = self._backoff(attempt)
            except httpx.TimeoutException:
                # The request may already be running or queued at ARC; retrying
                # would add load and can multiply a long wait. Let the caller decide.
                raise ArcTimeout(f"ARC request timed out after {self.settings.timeout_seconds:g}s") from None
            except httpx.TransportError as exc:
                raise ArcUnavailable(f"ARC request failed ({type(exc).__name__})") from None
            else:
                if response.is_success:
                    try:
                        body = response.json()
                    except ValueError:
                        raise ArcBadResponse("ARC response was not JSON") from None
                    if not isinstance(body, dict):
                        raise ArcBadResponse("ARC response was not a JSON object")
                    return body
                error, delay = self._classify(response, attempt)

            if delay is None or attempt >= self.max_retries:
                raise error
            if delay > self.max_retry_delay_seconds:
                raise error

            attempt += 1
            logger.warning(
                "ARC %s failed (%s); retry %d of %d in %.1fs",
                path,
                error.status_code or type(error).__name__,
                attempt,
                self.max_retries,
                delay,
            )
            await self._sleep(delay)

    def _classify(self, response, attempt):
        """Return (error, retry delay or None) for an unsuccessful response."""
        status = response.status_code
        code, reason, retry_after_s = _error_details(response)
        detail = ", ".join(f"{name}={value}" for name, value in (("code", code), ("reason", reason)) if value)
        message = f"ARC request failed: HTTP {status}" + (f" ({detail})" if detail else "")
        kwargs = {"status_code": status, "code": code, "reason": reason}

        if status in (401, 403):
            return ArcAuthError(message, **kwargs), None
        if status == 429:
            # ARC documents `error.retry_after_s` in the body; falls back to the Retry-After header.
            delay = retry_after_s if retry_after_s is not None else self._backoff(attempt)
            return ArcRateLimited(message, retry_after_s=retry_after_s, **kwargs), delay
        if status in RETRYABLE_STATUS:
            return ArcUnavailable(message, **kwargs), self._backoff(attempt)
        # Other 4xx, including ARC's 413 capacity codes ("Retrying won't help").
        return ArcRequestError(message, **kwargs), None

    def _backoff(self, attempt):
        delay = self.backoff_base_seconds * (2**attempt)
        return delay + random.uniform(0, delay / 4)


def _error_details(response):
    """Extract (code, reason, retry_after_s) without trusting free text."""
    try:
        body = response.json()
    except ValueError:
        body = None
    error = body.get("error") if isinstance(body, dict) else None
    error = error if isinstance(error, dict) else {}

    code = _safe_identifier(error.get("code") or error.get("type"))
    reason = _safe_identifier(error.get("reason"))

    retry_after_s = _seconds(error.get("retry_after_s"))
    if retry_after_s is None:
        retry_after_s = _seconds(response.headers.get("Retry-After"))
    return code, reason, retry_after_s


def _safe_identifier(value):
    return value if isinstance(value, str) and _SAFE_IDENTIFIER.match(value) else None


def _seconds(value):
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        return None
    return seconds if seconds >= 0 else None
