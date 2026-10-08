from types import SimpleNamespace

import pytest

from llm.config import ArcConfigError, ArcNotConfigured, ArcSettings

FAKE_KEY = "test-key-not-real-0123456789"


def test_reads_key_and_defaults_from_worker_env():
    settings = ArcSettings.from_env(SimpleNamespace(ARC_API_KEY=FAKE_KEY))

    assert settings.api_key == FAKE_KEY
    assert settings.base_url == "https://llm-api.arc.vt.edu/api/v1"
    assert settings.model == "gpt-oss-120b"
    assert settings.embedding_model == "Qwen3-Embedding-4B"
    assert settings.timeout_seconds == 120.0


def test_reads_overrides_from_worker_env():
    env = SimpleNamespace(
        ARC_API_KEY=FAKE_KEY,
        ARC_API_BASE_URL="https://example.test/api/v1/",
        ARC_MODEL="GLM-5.3",
        ARC_EMBEDDING_MODEL="other-embedding",
        ARC_TIMEOUT_SECONDS="45",
    )

    settings = ArcSettings.from_env(env)

    assert settings.base_url == "https://example.test/api/v1"
    assert settings.model == "GLM-5.3"
    assert settings.embedding_model == "other-embedding"
    assert settings.timeout_seconds == 45.0


def test_falls_back_to_process_environment(monkeypatch):
    monkeypatch.setenv("ARC_API_KEY", FAKE_KEY)
    monkeypatch.setenv("ARC_MODEL", "DeepSeek-V4.1-Flash")

    settings = ArcSettings.from_env()

    assert settings.api_key == FAKE_KEY
    assert settings.model == "DeepSeek-V4.1-Flash"


@pytest.mark.parametrize("value", [None, "", "   "])
def test_missing_or_blank_key_raises_not_configured(value):
    env = SimpleNamespace() if value is None else SimpleNamespace(ARC_API_KEY=value)

    with pytest.raises(ArcNotConfigured, match="ARC_API_KEY"):
        ArcSettings.from_env(env)


def test_rejects_non_https_base_url():
    env = SimpleNamespace(ARC_API_KEY=FAKE_KEY, ARC_API_BASE_URL="http://llm-api.arc.vt.edu/api/v1")

    with pytest.raises(ArcConfigError, match="https"):
        ArcSettings.from_env(env)


@pytest.mark.parametrize("value", ["abc", "0", "-5"])
def test_rejects_invalid_timeout(value):
    env = SimpleNamespace(ARC_API_KEY=FAKE_KEY, ARC_TIMEOUT_SECONDS=value)

    with pytest.raises(ArcConfigError, match="ARC_TIMEOUT_SECONDS"):
        ArcSettings.from_env(env)


def test_repr_and_errors_never_contain_the_key():
    settings = ArcSettings.from_env(SimpleNamespace(ARC_API_KEY=FAKE_KEY))
    assert FAKE_KEY not in repr(settings)

    env = SimpleNamespace(ARC_API_KEY=FAKE_KEY, ARC_TIMEOUT_SECONDS="bad")
    with pytest.raises(ArcConfigError) as excinfo:
        ArcSettings.from_env(env)
    assert FAKE_KEY not in str(excinfo.value)
