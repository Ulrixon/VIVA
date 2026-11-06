from datetime import datetime, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest

from storage.view_links import ViewLinkSigner, presign_get, view_link_signer

NOW = datetime(2026, 11, 4, 15, 0, 0, 123456, tzinfo=timezone.utc)
SETTINGS = {
    "R2_S3_ENDPOINT": "https://account.r2.cloudflarestorage.com",
    "R2_ACCESS_KEY_ID": "key-id",
    "R2_SECRET_ACCESS_KEY": "secret",
    "SUBMISSION_VIDEO_BUCKET": "viva-dev-recordings",
    "SUBMISSION_REPORT_BUCKET": "viva-dev-reports",
}


def test_signature_matches_aws_published_presigned_example():
    # "Example: Presigned URL" from the AWS Signature Version 4 docs for S3.
    url = presign_get(
        "examplebucket.s3.amazonaws.com", "/test.txt", "AKIAIOSFODNN7EXAMPLE",
        "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1", datetime(2013, 5, 24, tzinfo=timezone.utc), 86400,
    )
    assert url == (
        "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256"
        "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request"
        "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host"
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
    )


def signer(**overrides):
    values = SETTINGS | overrides
    return ViewLinkSigner(*values.values(), clock=lambda: NOW)


def test_signs_each_kind_in_its_own_bucket_for_15_minutes():
    video = signer().sign("video", "courses/1/exams/2/submissions/x.webm")
    report = signer().sign("report", "reports/x y+α.pdf")
    assert video.url.startswith("https://account.r2.cloudflarestorage.com/viva-dev-recordings/courses/1/exams/2/submissions/x.webm?")
    # Keys are percent-encoded per segment, with "/" kept.
    assert report.url.startswith("https://account.r2.cloudflarestorage.com/viva-dev-reports/reports/x%20y%2B%CE%B1.pdf?")
    query = parse_qs(urlsplit(video.url).query)
    assert query["X-Amz-Expires"] == ["900"]
    assert query["X-Amz-Date"] == ["20261104T150000Z"]
    assert query["X-Amz-Credential"] == ["key-id/20261104/auto/s3/aws4_request"]
    assert video.expires_at == datetime(2026, 11, 4, 15, 15, 0, tzinfo=timezone.utc)
    assert "secret" not in video.url


@pytest.mark.parametrize("overrides", [
    {"R2_S3_ENDPOINT": "http://account.r2.cloudflarestorage.com"},
    {"R2_S3_ENDPOINT": "https://account.r2.cloudflarestorage.com/bucket"},
    {"R2_S3_ENDPOINT": ""},
    {"R2_SECRET_ACCESS_KEY": ""},
    {"SUBMISSION_REPORT_BUCKET": ""},
])
def test_rejects_unsafe_or_incomplete_settings(overrides):
    with pytest.raises(ValueError):
        signer(**overrides)


@pytest.mark.parametrize("seconds", [59, 3601])
def test_link_lifetime_is_bounded(seconds):
    with pytest.raises(ValueError):
        ViewLinkSigner(*SETTINGS.values(), seconds=seconds)


@pytest.mark.parametrize("key", ["", "/absolute.webm"])
def test_rejects_bad_object_keys(key):
    with pytest.raises(ValueError):
        signer().sign("video", key)


def request_with(env):
    return SimpleNamespace(scope={"env": SimpleNamespace(**env)})


def test_dependency_builds_the_signer_from_settings():
    built = view_link_signer(request_with(SETTINGS | {"VIEW_LINK_SECONDS": "300"}))
    assert built.seconds == 300
    assert built.buckets == {"video": "viva-dev-recordings", "report": "viva-dev-reports"}


@pytest.mark.parametrize("env", [
    {},
    {k: v for k, v in SETTINGS.items() if k != "R2_ACCESS_KEY_ID"},
    SETTINGS | {"VIEW_LINK_SECONDS": "not-a-number"},
    SETTINGS | {"R2_S3_ENDPOINT": "http://insecure.example"},
])
def test_dependency_reports_not_configured_as_none(env):
    assert view_link_signer(request_with(env)) is None
