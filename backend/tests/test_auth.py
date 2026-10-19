import functools
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from core import auth
from core.auth import CurrentUser, current_user, require_account_role

ENV = SimpleNamespace(
    SUPABASE_URL="https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
)

api = FastAPI()


@api.get("/me")
async def me(user: CurrentUser = Depends(current_user)):
    return asdict(user)


@api.get("/admin-only")
async def admin_only(user: CurrentUser = Depends(require_account_role("admin"))):
    return asdict(user)


@api.get("/instructor-only")
async def instructor_only(user: CurrentUser = Depends(require_account_role("instructor"))):
    return asdict(user)


async def with_env(scope, receive, send):
    scope["env"] = ENV
    await api(scope, receive, send)


client = TestClient(with_env)
BEARER = {"Authorization": "Bearer tok"}


@pytest.fixture
def supabase(monkeypatch):
    holder = SimpleNamespace(
        response=httpx.Response(200, json=user()), error=None, requests=[]
    )

    def handler(request):
        holder.requests.append(request)
        if holder.error:
            raise holder.error
        return holder.response

    monkeypatch.setattr(
        auth,
        "AsyncClient",
        functools.partial(httpx.AsyncClient, transport=httpx.MockTransport(handler)),
    )
    return holder


def user(**app_metadata):
    return {
        "id": "u1",
        "email": "s@vt.edu",
        "app_metadata": app_metadata,
        "user_metadata": {},
    }


def iso(delta):
    return (datetime.now(timezone.utc) + delta).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def assert_401(response):
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_missing_header_401(supabase):
    assert_401(client.get("/me"))
    assert supabase.requests == []


def test_non_bearer_scheme_401(supabase):
    assert_401(client.get("/me", headers={"Authorization": "Basic abc"}))
    assert supabase.requests == []


def test_empty_bearer_token_401(supabase):
    assert_401(client.get("/me", headers={"Authorization": "Bearer "}))
    assert supabase.requests == []


def test_non_ascii_token_401(supabase):
    assert_401(client.get("/me", headers={"Authorization": "Bearer t\xe9k".encode("latin-1")}))
    assert supabase.requests == []


def test_lowercase_bearer_accepted(supabase):
    assert client.get("/me", headers={"Authorization": "bearer tok"}).status_code == 200


def test_forwards_token_and_key(supabase):
    client.get("/me", headers=BEARER)
    (request,) = supabase.requests
    assert str(request.url) == "https://example.supabase.co/auth/v1/user"
    assert request.headers["apikey"] == "sb_publishable_test"
    assert request.headers["authorization"] == "Bearer tok"


@pytest.mark.parametrize("status", [401, 403])
def test_supabase_rejects_token_401(supabase, status):
    supabase.response = httpx.Response(status, json={"msg": "bad"})
    assert_401(client.get("/me", headers=BEARER))


def test_banned_user_401(supabase):
    data = user() | {"banned_until": iso(timedelta(days=1))}
    supabase.response = httpx.Response(200, json=data)
    assert_401(client.get("/me", headers=BEARER))


def test_naive_future_ban_401(supabase):
    data = user() | {"banned_until": iso(timedelta(days=1)).rstrip("Z")}
    supabase.response = httpx.Response(200, json=data)
    assert_401(client.get("/me", headers=BEARER))


def test_past_ban_allowed(supabase):
    data = user() | {"banned_until": iso(-timedelta(days=1))}
    supabase.response = httpx.Response(200, json=data)
    assert client.get("/me", headers=BEARER).status_code == 200


@pytest.mark.parametrize(
    "response, error",
    [
        (httpx.Response(500), None),
        (httpx.Response(429), None),
        (None, httpx.ConnectError("down")),
    ],
)
def test_supabase_unavailable_503(supabase, response, error):
    supabase.response, supabase.error = response, error
    assert client.get("/me", headers=BEARER).status_code == 503


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, content=b"not json"),
        httpx.Response(200, json={"email": "x"}),
        httpx.Response(200, json=user() | {"id": None}),
        httpx.Response(200, json=user() | {"app_metadata": "x"}),
        httpx.Response(200, json=user() | {"banned_until": "garbage"}),
        httpx.Response(200, json=user() | {"banned_until": 5}),
    ],
)
def test_malformed_supabase_body_503(supabase, response):
    supabase.response = response
    assert client.get("/me", headers=BEARER).status_code == 503


def test_empty_app_metadata_is_student(supabase):
    response = client.get("/me", headers=BEARER)
    assert response.status_code == 200
    assert response.json() == {"id": "u1", "email": "s@vt.edu", "role": "student"}


def test_user_metadata_role_ignored(supabase):
    data = user() | {"user_metadata": {"role": "instructor"}}
    supabase.response = httpx.Response(200, json=data)
    assert client.get("/me", headers=BEARER).json()["role"] == "student"


def test_app_metadata_role_read(supabase):
    supabase.response = httpx.Response(200, json=user(role="admin"))
    assert client.get("/me", headers=BEARER).json()["role"] == "admin"


def test_missing_config_500(supabase):
    bare = TestClient(api, raise_server_exceptions=False)
    assert bare.get("/me", headers=BEARER).status_code == 500
    assert supabase.requests == []


def test_student_on_admin_route_403(supabase):
    assert client.get("/admin-only", headers=BEARER).status_code == 403


def test_admin_on_admin_route_200(supabase):
    supabase.response = httpx.Response(200, json=user(role="admin"))
    response = client.get("/admin-only", headers=BEARER)
    assert response.status_code == 200
    assert response.json()["role"] == "admin"


def test_self_set_role_cannot_reach_instructor_route(supabase):
    data = user() | {"user_metadata": {"role": "instructor"}}
    supabase.response = httpx.Response(200, json=data)
    assert client.get("/instructor-only", headers=BEARER).status_code == 403


def test_unknown_role_403(supabase):
    supabase.response = httpx.Response(200, json=user(role="ta"))
    assert client.get("/admin-only", headers=BEARER).status_code == 403


def test_role_route_still_401_without_token(supabase):
    assert_401(client.get("/admin-only"))
