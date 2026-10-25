from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import pytest

from storage.presign import presign_url, r2_object_url

AWS_KEY = "AKIAIOSFODNN7EXAMPLE"
AWS_SECRET = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
NOW = datetime(2013, 5, 24, tzinfo=timezone.utc)


def query(url):
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


def test_matches_aws_documented_example():
    # AWS S3 "Authenticating Requests: Using Query Parameters" example.
    url = presign_url(
        "GET",
        "https://examplebucket.s3.amazonaws.com/test.txt",
        access_key_id=AWS_KEY,
        secret_access_key=AWS_SECRET,
        expires_in=86400,
        now=NOW,
        region="us-east-1",
    )
    q = query(url)
    assert q["X-Amz-Signature"] == (
        "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
    )
    assert q["X-Amz-Credential"] == "AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request"
    assert q["X-Amz-SignedHeaders"] == "host"


def test_signed_headers_sorted_and_lowercased():
    url = presign_url(
        "PUT",
        r2_object_url("a" * 32, "viva-dev-recordings", "spike/x.webm"),
        access_key_id=AWS_KEY,
        secret_access_key=AWS_SECRET,
        expires_in=60,
        now=NOW,
        signed_headers={"Content-Type": "video/webm", "Content-Length": "10"},
    )
    assert query(url)["X-Amz-SignedHeaders"] == "content-length;content-type;host"
    assert "/auto/s3/aws4_request" in query(url)["X-Amz-Credential"]


def test_key_encoded_once():
    url = r2_object_url("a" * 32, "b", "spike/a b+ü.webm")
    assert url == f"https://{'a' * 32}.r2.cloudflarestorage.com/b/spike/a%20b%2B%C3%BC.webm"
    signed = presign_url(
        "PUT", url, access_key_id=AWS_KEY, secret_access_key=AWS_SECRET, expires_in=60, now=NOW
    )
    assert urlsplit(signed).path == "/b/spike/a%20b%2B%C3%BC.webm"


@pytest.mark.parametrize("seconds", [0, 604801])
def test_rejects_out_of_range_expiry(seconds):
    with pytest.raises(ValueError):
        presign_url(
            "PUT",
            "https://h/b/k",
            access_key_id=AWS_KEY,
            secret_access_key=AWS_SECRET,
            expires_in=seconds,
            now=NOW,
        )


def test_non_utc_now_is_signed_as_utc():
    local = datetime(2013, 5, 23, 20, tzinfo=timezone(timedelta(hours=-4)))
    as_local = presign_url("GET", "https://examplebucket.s3.amazonaws.com/test.txt",
                           access_key_id=AWS_KEY, secret_access_key=AWS_SECRET,
                           expires_in=86400, now=local, region="us-east-1")
    assert query(as_local)["X-Amz-Date"] == "20130524T000000Z"
    assert query(as_local)["X-Amz-Signature"] == (
        "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
    )


def test_rejects_naive_now():
    with pytest.raises(ValueError):
        presign_url("PUT", "https://h/b/k", access_key_id=AWS_KEY, secret_access_key=AWS_SECRET,
                    expires_in=60, now=datetime(2013, 5, 24))
