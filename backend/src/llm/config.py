"""ARC LLM API settings (Sprint 1 task 5.3).

Values come from the Worker `env` (Wrangler vars, secrets, or `.dev.vars`
locally) or, for scripts and tests, from the process environment. There is
no fallback key: a missing `ARC_API_KEY` is an error before any request.
"""

import os
from dataclasses import dataclass, field

DEFAULT_BASE_URL = "https://llm-api.arc.vt.edu/api/v1"
DEFAULT_MODEL = "gpt-oss-120b"
DEFAULT_EMBEDDING_MODEL = "Qwen3-Embedding-4B"
DEFAULT_TIMEOUT_SECONDS = 120.0


class ArcConfigError(Exception):
    """ARC settings are invalid. Messages name variables, never values."""


class ArcNotConfigured(ArcConfigError):
    """ARC_API_KEY is not set."""


@dataclass(frozen=True)
class ArcSettings:
    api_key: str = field(repr=False)
    base_url: str = DEFAULT_BASE_URL
    model: str = DEFAULT_MODEL
    embedding_model: str = DEFAULT_EMBEDDING_MODEL
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS

    @classmethod
    def from_env(cls, env=None) -> "ArcSettings":
        """Read settings from a Worker `env` binding, or `os.environ` if None."""

        def read(name):
            value = getattr(env, name, None) if env is not None else os.environ.get(name)
            value = str(value).strip() if value is not None else ""
            return value or None

        api_key = read("ARC_API_KEY")
        if api_key is None:
            raise ArcNotConfigured("ARC_API_KEY is not set")

        base_url = (read("ARC_API_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
        if not base_url.startswith("https://"):
            raise ArcConfigError("ARC_API_BASE_URL must use https")

        timeout_text = read("ARC_TIMEOUT_SECONDS")
        try:
            timeout = float(timeout_text) if timeout_text else DEFAULT_TIMEOUT_SECONDS
        except ValueError:
            raise ArcConfigError("ARC_TIMEOUT_SECONDS must be a number of seconds") from None
        if timeout <= 0:
            raise ArcConfigError("ARC_TIMEOUT_SECONDS must be greater than 0")

        return cls(
            api_key=api_key,
            base_url=base_url,
            model=read("ARC_MODEL") or DEFAULT_MODEL,
            embedding_model=read("ARC_EMBEDDING_MODEL") or DEFAULT_EMBEDDING_MODEL,
            timeout_seconds=timeout,
        )
