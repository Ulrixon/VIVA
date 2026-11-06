from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest

from storage.recordings import recordings_configured, signed_get_url

ENV = dict(
    R2_ACCOUNT_ID="acct",
    R2_RECORDINGS_BUCKET="viva-dev-recordings",
    R2_ACCESS_KEY_ID="AKID",
    R2_SECRET_ACCESS_KEY="secret",
)


def test_configured_only_with_every_setting():
    assert recordings_configured(SimpleNamespace(**ENV))
    assert not recordings_configured(None)
    for name in ENV:
        assert not recordings_configured(SimpleNamespace(**{**ENV, name: ""}))
        assert not recordings_configured(SimpleNamespace(**{k: v for k, v in ENV.items() if k != name}))


def test_signed_get_url_targets_the_recording_for_its_lifetime():
    url = signed_get_url(SimpleNamespace(**ENV), "submissions/7/take 1.webm", 900)
    parts = urlsplit(url)
    query = parse_qs(parts.query)
    assert parts.netloc == "acct.r2.cloudflarestorage.com"
    assert parts.path == "/viva-dev-recordings/submissions/7/take%201.webm"
    assert query["X-Amz-Expires"] == ["900"]
    assert query["X-Amz-Credential"][0].startswith("AKID/")
    assert query["X-Amz-SignedHeaders"] == ["host"]
    assert len(query["X-Amz-Signature"][0]) == 64
    assert "secret" not in url


def test_signed_get_url_rejects_a_bad_lifetime():
    with pytest.raises(ValueError):
        signed_get_url(SimpleNamespace(**ENV), "k", 0)
