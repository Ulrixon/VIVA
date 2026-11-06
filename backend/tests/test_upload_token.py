import base64
import json

import pytest

from storage.upload_token import ExpiredUploadToken, InvalidUploadToken, read_upload_token, sign_upload_token

SECRET = "synthetic-secret-0123456789abcdefghij"
CLAIMS = {"sub": "11111111-1111-4111-8111-111111111111", "exam": 42, "kind": "video",
          "type": "video/webm", "size": 1000, "key": "uploads/42/u/abc.webm", "exp": 2000}


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def test_round_trip():
    assert read_upload_token(sign_upload_token(CLAIMS, SECRET), SECRET, now=1999) == CLAIMS


def test_expired_at_exp():
    with pytest.raises(ExpiredUploadToken):
        read_upload_token(sign_upload_token(CLAIMS, SECRET), SECRET, now=2000)


def test_wrong_secret():
    with pytest.raises(InvalidUploadToken):
        read_upload_token(sign_upload_token(CLAIMS, SECRET), "other-secret-0123456789abcdefghij", now=0)


def test_changed_claims_fail_signature():
    _, signature = sign_upload_token(CLAIMS, SECRET).split(".")
    forged = b64(json.dumps(CLAIMS | {"sub": "someone-else"}).encode())
    with pytest.raises(InvalidUploadToken):
        read_upload_token(f"{forged}.{signature}", SECRET, now=0)


@pytest.mark.parametrize("token", ["", "abc", "a.b.c", "!!.??", "e30.", f"{b64(b'not json')}.x"])
def test_malformed(token):
    with pytest.raises(InvalidUploadToken):
        read_upload_token(token, SECRET, now=0)


def test_signed_non_object_or_bad_exp_is_invalid():
    for claims in ([1, 2], {"exp": "2000"}, {"exp": True}):
        payload = b64(json.dumps(claims).encode())
        import hashlib
        import hmac

        signature = b64(hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).digest())
        with pytest.raises(InvalidUploadToken):
            read_upload_token(f"{payload}.{signature}", SECRET, now=0)


@pytest.mark.parametrize("secret", ["", "replace-me", "x" * 31])
def test_missing_or_short_secret_refused(secret):
    # A guessable secret would let anyone forge an uploadId.
    with pytest.raises(ValueError):
        sign_upload_token(CLAIMS, secret)
    with pytest.raises(ValueError):
        read_upload_token(sign_upload_token(CLAIMS, SECRET), secret, now=0)
