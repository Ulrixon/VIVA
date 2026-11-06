"""Shared-secret guard for the transcription worker's internal routes."""

from types import SimpleNamespace

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app import coded_error
from core.errors import CodedHTTPException
from core.worker_auth import require_worker

SECRET = "s3cret-synthetic"

probe = FastAPI()
probe.add_exception_handler(CodedHTTPException, coded_error)


@probe.post("/probe", dependencies=[Depends(require_worker)])
def guarded():
    return {"ok": True}


def client(env):
    async def with_env(scope, receive, send):
        await probe({**scope, "env": env}, receive, send)

    return TestClient(with_env)


def call(env=SimpleNamespace(TRANSCRIPTION_WORKER_SECRET=SECRET), header=f"Bearer {SECRET}"):
    headers = {"Authorization": header} if header is not None else {}
    return client(env).post("/probe", headers=headers)


def test_accepts_matching_secret():
    assert call().status_code == 200


@pytest.mark.parametrize("header", [None, "Bearer wrong", "Bearer eyJhbGciOiJIUzI1NiJ9.synthetic.jwt", SECRET])
def test_rejects_missing_wrong_or_user_token(header):
    response = call(header=header)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("env", [SimpleNamespace(), SimpleNamespace(TRANSCRIPTION_WORKER_SECRET=""), None])
def test_unset_or_empty_secret_is_503(env):
    response = call(env=env, header="Bearer ")
    assert response.status_code == 503
    assert response.json()["code"] == "worker_auth_unavailable"
