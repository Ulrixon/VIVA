"""Accounts, courses and course staff (schema section 32, docs/Roles and Permissions.pdf §4.1, §6)."""

import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.administration as module
from app import app
from core.auth import CurrentUser, current_user

ADMIN = "11111111-1111-4111-8111-111111111111"
TARGET = "22222222-2222-4222-8222-222222222222"
COURSE = "12"


def account(role="student", active=True, user_id=TARGET):
    return {"user_id": user_id, "email": "synthetic.user@vt.edu", "full_name": None, "role": role,
            "is_active": active, "created_at": "2026-11-22T10:00:00Z"}


def staff(*members, course_id=COURSE):
    instructor = {"user_id": ADMIN, "email": "synthetic.instructor@vt.edu", "full_name": "Fixture Instructor",
                  "course_role": "instructor", "is_active": True}
    return {"course_id": course_id, "code": "SYN 1", "title": "Synthetic", "term": "Fall 2026", "section": "001",
            "staff": [instructor, *members]}


TA = {"user_id": TARGET, "email": "synthetic.ta@vt.edu", "full_name": None, "course_role": "ta", "is_active": True}


def error(status, code, message):
    return httpx.Response(status, json={"code": code, "message": message})


@pytest.fixture
def api(monkeypatch):
    """Routes each call to replies[(method, path)], a list consumed in order."""
    state = SimpleNamespace(calls=[], replies={}, role="admin")

    def handler(request):
        path = request.url.path.removeprefix("/rest/v1/rpc/").removeprefix("/auth/v1/admin/users/")
        key = (request.method, path)
        state.calls.append((request.method, path, json.loads(request.content) if request.content else None))
        assert request.headers["apikey"] == "sb_secret_synthetic"
        replies = state.replies.get(key)
        assert replies, f"unexpected call {key}"
        reply = replies.pop(0)
        return reply if isinstance(reply, httpx.Response) else httpx.Response(200, json=reply)

    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    app.dependency_overrides[current_user] = lambda: CurrentUser(ADMIN, None, state.role)
    app.dependency_overrides[module.administration_repository] = lambda: module.AdministrationRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")}))
    with TestClient(app) as client:
        state.client = client
        yield state
    app.dependency_overrides.clear()


def names(state):
    return [(method, path) for method, path, _ in state.calls]


def test_lists_accounts(api):
    api.replies[("POST", "viva_admin_users_list")] = [{"users": [account(), account("admin", user_id=ADMIN)], "truncated": False}]
    response = api.client.get("/Users")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert len(response.json()["users"]) == 2
    assert api.calls[0][2] == {"p_actor_id": ADMIN}


@pytest.mark.parametrize("reply", [
    {"users": [account(), account()], "truncated": False},
    {"users": [account() | {"password": "never"}], "truncated": False},
    {"users": [account("ta")], "truncated": False},
    [],
])
def test_unexpected_account_lists_are_refused(api, reply):
    api.replies[("POST", "viva_admin_users_list")] = [reply]
    response = api.client.get("/Users")
    assert response.status_code == 503
    assert "never" not in response.text


def test_role_change_updates_auth_then_the_database(api):
    api.replies[("POST", "viva_admin_user_check")] = [account("student")]
    api.replies[("PUT", TARGET)] = [{}]
    api.replies[("POST", "viva_admin_user_role_set")] = [account("instructor")]
    response = api.client.put("/UpdateUserRole", json={"user_id": TARGET, "role": "instructor"})
    assert response.status_code == 200
    assert response.json()["role"] == "instructor"
    assert names(api) == [("POST", "viva_admin_user_check"), ("PUT", TARGET), ("POST", "viva_admin_user_role_set")]
    assert api.calls[1][2] == {"app_metadata": {"role": "instructor"}}
    assert api.calls[2][2] == {"p_actor_id": ADMIN, "p_user_id": TARGET, "p_role": "instructor"}


def test_unchanged_role_touches_nothing(api):
    api.replies[("POST", "viva_admin_user_check")] = [account("instructor")]
    response = api.client.put("/UpdateUserRole", json={"user_id": TARGET, "role": "instructor"})
    assert response.status_code == 200
    assert names(api) == [("POST", "viva_admin_user_check")]


def test_a_failed_save_restores_the_auth_role(api):
    api.replies[("POST", "viva_admin_user_check")] = [account("student")]
    api.replies[("PUT", TARGET)] = [{}, {}]
    api.replies[("POST", "viva_admin_user_role_set")] = [error(500, "XX000", "secret database text")]
    response = api.client.put("/UpdateUserRole", json={"user_id": TARGET, "role": "admin"})
    assert response.status_code == 503
    assert "secret" not in response.text
    assert [body for method, _, body in api.calls if method == "PUT"] == [
        {"app_metadata": {"role": "admin"}}, {"app_metadata": {"role": "student"}}]


def test_a_failed_restore_is_reported_as_incomplete(api):
    api.replies[("POST", "viva_admin_user_check")] = [account("student")]
    api.replies[("PUT", TARGET)] = [{}, httpx.Response(500, json={})]
    api.replies[("POST", "viva_admin_user_role_set")] = [error(500, "XX000", "boom")]
    response = api.client.put("/UpdateUserRole", json={"user_id": TARGET, "role": "admin"})
    assert response.status_code == 503
    assert response.json() == {"detail": "The account change is incomplete. Try it again.", "code": "change_incomplete"}


def test_an_auth_failure_saves_nothing(api):
    api.replies[("POST", "viva_admin_user_check")] = [account("student")]
    api.replies[("PUT", TARGET)] = [httpx.Response(500, json={})]
    response = api.client.put("/UpdateUserRole", json={"user_id": TARGET, "role": "admin"})
    assert response.status_code == 503
    assert response.json() == {"detail": "Account service unavailable"}
    assert ("POST", "viva_admin_user_role_set") not in names(api)


def test_own_account_and_unknown_roles_are_refused(api):
    api.replies[("POST", "viva_admin_user_check")] = [error(403, "PT403", "You cannot change your own account")]
    response = api.client.put("/UpdateUserRole", json={"user_id": TARGET, "role": "student"})
    assert response.status_code == 403
    assert response.json() == {"detail": "You cannot change your own account", "code": "own_account"}
    # Case 5: 'ta' is a course role, never an account role.
    assert api.client.put("/UpdateUserRole", json={"user_id": TARGET, "role": "ta"}).status_code == 422
    assert api.client.put("/UpdateUserRole", json={"user_id": "not-a-uuid", "role": "student"}).status_code == 422


def test_deactivate_bans_and_reactivate_lifts_the_ban(api):
    api.replies[("POST", "viva_admin_user_check")] = [account(active=True), account(active=False)]
    api.replies[("PUT", TARGET)] = [{}, {}]
    api.replies[("POST", "viva_admin_user_active_set")] = [account(active=False), account(active=True)]
    assert api.client.put("/DeactivateUser", json={"user_id": TARGET}).json()["is_active"] is False
    assert api.client.put("/ReactivateUser", json={"user_id": TARGET}).json()["is_active"] is True
    assert [body for method, _, body in api.calls if method == "PUT"] == [
        {"ban_duration": "876000h"}, {"ban_duration": "none"}]
    assert [body["p_active"] for method, path, body in api.calls if path == "viva_admin_user_active_set"] == [False, True]


def test_a_failed_deactivation_lifts_the_ban_again(api):
    api.replies[("POST", "viva_admin_user_check")] = [account(active=True)]
    api.replies[("PUT", TARGET)] = [{}, {}]
    api.replies[("POST", "viva_admin_user_active_set")] = [error(503, "PT503", "x")]
    assert api.client.put("/DeactivateUser", json={"user_id": TARGET}).status_code == 503
    assert [body for method, _, body in api.calls if method == "PUT"] == [{"ban_duration": "876000h"}, {"ban_duration": "none"}]


def test_a_mismatched_account_reply_is_refused(api):
    api.replies[("POST", "viva_admin_user_check")] = [account(user_id=ADMIN)]
    assert api.client.put("/DeactivateUser", json={"user_id": TARGET}).status_code == 503


def test_creates_a_course(api):
    api.role = "instructor"
    course = {"course_id": "40", "code": "SYN 1", "title": "Synthetic", "term": "Fall 2026", "section": "001"}
    api.replies[("POST", "viva_course_create")] = [course]
    response = api.client.post("/Courses", json={"code": "SYN 1", "title": "Synthetic", "term": "Fall 2026"})
    assert response.status_code == 201
    assert response.json() == course
    assert api.calls[0][2] == {"p_actor_id": ADMIN, "p_code": "SYN 1", "p_title": "Synthetic",
                               "p_term": "Fall 2026", "p_section": None}


def test_course_errors_carry_codes(api):
    api.role = "instructor"
    api.replies[("POST", "viva_course_create")] = [error(409, "PT409", "A course with this code, term and section already exists")]
    response = api.client.post("/Courses", json={"code": "SYN 1", "title": "Synthetic", "term": "Fall 2026"})
    assert response.status_code == 409
    assert response.json()["code"] == "course_exists"
    blank = api.client.post("/Courses", json={"code": " ", "title": "Synthetic", "term": "Fall 2026"})
    assert blank.status_code == 422
    assert len(api.calls) == 1


def test_reads_and_updates_course_staff(api):
    api.role = "instructor"
    api.replies[("POST", "viva_course_staff_read")] = [staff()]
    api.replies[("POST", "viva_course_staff_update")] = [staff(TA)]
    assert api.client.get(f"/CourseStaff?course_id={COURSE}").json()["staff"][0]["course_role"] == "instructor"
    response = api.client.put("/UpdateCourseStaff", json={
        "course_id": COURSE, "email": "synthetic.ta@vt.edu", "course_role": "ta", "action": "add"})
    assert response.status_code == 200
    assert [member["course_role"] for member in response.json()["staff"]] == ["instructor", "ta"]
    assert api.calls[1][2] == {"p_actor_id": ADMIN, "p_course_id": COURSE, "p_email": "synthetic.ta@vt.edu",
                               "p_course_role": "ta", "p_action": "add"}


@pytest.mark.parametrize(("status", "message", "code"), [
    (404, "No active account uses this email", "account_not_found"),
    (404, "This person is not on the course staff", "staff_not_found"),
    (409, "This person is a student in this course", "enrolled_as_student"),
    (409, "A co-instructor needs the instructor account role", "needs_instructor_account"),
    (409, "A course must keep at least one instructor", "last_instructor"),
])
def test_staff_errors_carry_codes(api, status, message, code):
    api.role = "instructor"
    api.replies[("POST", "viva_course_staff_update")] = [error(status, f"PT{status}", message)]
    response = api.client.put("/UpdateCourseStaff", json={
        "course_id": COURSE, "email": "synthetic.ta@vt.edu", "course_role": "ta", "action": "add"})
    assert response.status_code == status
    assert response.json() == {"detail": message, "code": code}


@pytest.mark.parametrize("reply", [staff(course_id="13"), staff(TA, TA), {**staff(), "staff": [TA]}, staff() | {"extra": 1}])
def test_unexpected_staff_replies_are_refused(api, reply):
    api.role = "admin"
    api.replies[("POST", "viva_course_staff_read")] = [reply]
    assert api.client.get(f"/CourseStaff?course_id={COURSE}").status_code == 503


def test_unknown_database_messages_are_not_echoed(api):
    api.replies[("POST", "viva_admin_users_list")] = [error(403, "PT403", "secret database text")]
    response = api.client.get("/Users")
    assert response.status_code == 403
    assert response.json() == {"detail": "Not permitted"}


@pytest.mark.parametrize("body", [
    {"course_id": COURSE, "email": "synthetic.ta@vt.edu", "course_role": "student", "action": "add"},
    {"course_id": COURSE, "email": "synthetic.ta@vt.edu", "course_role": "ta", "action": "promote"},
    {"course_id": "0", "email": "synthetic.ta@vt.edu", "course_role": "ta", "action": "add"},
    {"course_id": COURSE, "email": "", "course_role": "ta", "action": "add"},
])
def test_bad_staff_requests_never_reach_the_database(api, body):
    api.role = "instructor"
    assert api.client.put("/UpdateCourseStaff", json=body).status_code == 422
    assert api.calls == []


def test_unconfigured_service_is_unavailable(api):
    app.dependency_overrides[module.administration_repository] = lambda: module.AdministrationRepository(
        SimpleNamespace(scope={"env": SimpleNamespace()}))
    assert api.client.get("/Users").status_code == 503


def test_every_section_32_message_is_known():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema.split("-- 32. SERVER-ONLY ADMINISTRATION", 1)[1].split("\n-- 33.", 1)[0]
    found = {(code, message) for code, message in re.findall(r"ERRCODE = '(PT\d{3})', MESSAGE = '([^']*)'", section)}
    known = {(f"PT{status}", message) for message, (status, _) in module.MESSAGES.items()}
    assert {item for item in found if item[0] != "PT401"} == known
