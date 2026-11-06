import copy
import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import controllers.exams as controller
import repositories.exams as module
from app import app
from core.auth import CurrentUser, current_user

ACTOR = "11111111-1111-4111-8111-111111111111"
BODY = {
    "course_id": "12",
    "title": "  Data Structures oral exam 1  ",
    "instructions": "   ",
    "allow_multiple_attempts": True,
    "questions": [
        {"question_number": 1, "prompt": "Explain a stack.", "sample_answer": "Last in, first out."},
        {"question_number": 2, "prompt": "Explain a queue.\nGive an example.", "sample_answer": None},
    ],
    "rubric": [
        {
            "position": 1, "name": "Conceptual accuracy", "description": "Correct definitions.", "max_points": 10,
            "levels": [
                {"label": "Proficient", "points": "10.00", "description": None},
                {"label": "Developing", "points": 5.5, "description": ""},
            ],
        },
        {
            "position": 2, "name": "Communication", "description": None, "max_points": "5",
            "levels": [{"label": "Clear", "points": "5.00", "description": None}],
        },
    ],
}
CREATED = {
    "exam_id": "42", "course_id": "12", "title": "Data Structures oral exam 1", "instructions": None,
    "allow_multiple_attempts": True, "is_published": False, "due_at": None, "total_points": "15.00",
    "created_at": "2026-10-20T14:03:11.482913Z", "updated_at": "2026-10-20T14:03:11.482913Z",
    "content_locked": False,
    "questions": [
        {"question_id": "101", "question_number": 1, "prompt": "Explain a stack.", "sample_answer": "Last in, first out."},
        {"question_id": "102", "question_number": 2, "prompt": "Explain a queue.\nGive an example.", "sample_answer": None},
    ],
    "rubric": [
        {
            "criterion_id": "7", "position": 1, "name": "Conceptual accuracy", "description": "Correct definitions.",
            "max_points": "10.00",
            "levels": [
                {"level_id": "31", "label": "Proficient", "points": "10.00", "description": None},
                {"level_id": "32", "label": "Developing", "points": "5.50", "description": None},
            ],
        },
        {
            "criterion_id": "8", "position": 2, "name": "Communication", "description": None, "max_points": "5.00",
            "levels": [{"level_id": "33", "label": "Clear", "points": "5.00", "description": None}],
        },
    ],
}


def signed_in(role="instructor"):
    app.dependency_overrides[current_user] = lambda: CurrentUser(ACTOR, None, role)


@pytest.fixture
def client():
    signed_in()
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_transport(monkeypatch, handler, configured=True):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))

    def repository():
        request = SimpleNamespace(scope={"env": SimpleNamespace(
            SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic",
        )} if configured else {})
        return module.ExamsRepository(request)

    app.dependency_overrides[module.exams_repository] = repository


def no_database(monkeypatch):
    install_transport(monkeypatch, lambda request: pytest.fail("Rejected request reached the database"))


def changed(change):
    body = copy.deepcopy(BODY)
    change(body)
    return body


def test_creates_the_exam_with_the_verified_actor_and_normalized_body(client, monkeypatch):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json=CREATED)

    install_transport(monkeypatch, handler)
    response = client.post("/UploadAssignment", json=BODY)
    assert response.status_code == 201
    assert response.headers["location"] == "/exams/42"
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["exam_id"] == "42"
    assert response.json()["updated_at"] == "2026-10-20T14:03:11.482913Z"
    assert len(calls) == 1
    request = calls[0]
    assert str(request.url) == "https://db.example/rest/v1/rpc/viva_exam_create"
    assert request.headers["apikey"] == "sb_secret_synthetic"
    assert "authorization" not in request.headers
    sent = json.loads(request.content)
    assert sent["p_actor_id"] == ACTOR
    exam = sent["p_exam"]
    assert exam["title"] == "Data Structures oral exam 1"
    assert exam["instructions"] is None
    assert exam["questions"][1]["prompt"] == "Explain a queue.\nGive an example."
    assert [c["max_points"] for c in exam["rubric"]] == ["10.00", "5.00"]
    assert [level["points"] for level in exam["rubric"][0]["levels"]] == ["10.00", "5.50"]
    assert exam["rubric"][0]["levels"][1]["description"] is None


def test_accepts_the_exam_builder_request_without_rubric_or_attempts(client, monkeypatch):
    # Exactly what frontend/src/lib/examBuilder.ts sends (task 6.5).
    builder = {
        "course_id": "12", "title": "Synthetic exam", "instructions": None,
        "questions": [{"question_number": 1, "prompt": "Explain a stack.", "sample_answer": None}],
    }
    sent = []

    def handler(request):
        sent.append(json.loads(request.content)["p_exam"])
        return httpx.Response(200, json=CREATED | {
            "title": "Synthetic exam", "total_points": "0.00", "rubric": [], "questions": CREATED["questions"][:1],
        })

    install_transport(monkeypatch, handler)
    response = client.post("/UploadAssignment", json=builder)
    assert response.status_code == 201
    assert response.json()["rubric"] == []
    assert sent[0]["allow_multiple_attempts"] is True
    assert sent[0]["rubric"] == []


def test_accepts_the_largest_possible_total(client, monkeypatch):
    install_transport(monkeypatch, lambda request: httpx.Response(200, json=CREATED | {"total_points": "19999.80"}))
    assert client.post("/UploadAssignment", json=BODY).status_code == 201


@pytest.mark.parametrize("role", ["student", "admin", "ta"])
def test_non_instructor_accounts_get_403_without_a_database_call(client, monkeypatch, role):
    signed_in(role)
    no_database(monkeypatch)
    assert client.post("/UploadAssignment", json=BODY).status_code == 403


@pytest.mark.parametrize("content", [b"{not json", b"x" * (300 * 1024)])
def test_authentication_comes_before_reading_the_body(content):
    with TestClient(app) as client:
        response = client.post("/UploadAssignment", content=content, headers={"Content-Type": "application/json"})
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_body_checks(client, monkeypatch):
    no_database(monkeypatch)
    assert client.post("/UploadAssignment", content=json.dumps(BODY), headers={"Content-Type": "text/plain"}).status_code == 415
    too_big = changed(lambda b: b.update(instructions="x" * (300 * 1024)))
    assert client.post("/UploadAssignment", json=too_big).status_code == 413
    response = client.post("/UploadAssignment", content=b"{not json", headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert response.json() == {"detail": "Request body is not valid JSON"}


@pytest.mark.parametrize("change", [
    lambda b: b.pop("title"),
    lambda b: b.pop("instructions"),
    lambda b: b.update(created_by=ACTOR),
    lambda b: b.update(exam_id="42"),
    lambda b: b["questions"][0].update(question_id="101"),
    lambda b: b["rubric"][0].update(criterion_id="7"),
    lambda b: b.update(is_published=True),
    lambda b: b.update(course_id=12),
    lambda b: b.update(course_id="0"),
    lambda b: b.update(course_id="9223372036854775808"),
    lambda b: b.update(title="   "),
    lambda b: b.update(title="x" * 256),
    lambda b: b.update(title="Tab\there"),
    lambda b: b.update(title="Bad \ud800 text"),
    lambda b: b.update(instructions="x" * 10001),
    lambda b: b.update(allow_multiple_attempts="true"),
    lambda b: b.update(questions=[]),
    lambda b: b.update(questions=[BODY["questions"][0]] * 51),
    lambda b: b["questions"][0].update(prompt=""),
    lambda b: b["questions"][0].update(prompt="NUL \x00 here"),
    lambda b: b["questions"][0].update(question_number="1"),
    lambda b: b.update(rubric=None),
    lambda b: b.update(rubric=[BODY["rubric"][0]] * 21),
    lambda b: b.update(allow_multiple_attempts=None),
    lambda b: b["rubric"][0].update(name="Line\nbreak"),
    lambda b: b["rubric"][0].update(max_points=0),
    lambda b: b["rubric"][0].update(max_points="1000.00"),
    lambda b: b["rubric"][0].update(max_points="7.555"),
    lambda b: b["rubric"][0].update(max_points=True),
    lambda b: b["rubric"][0].update(levels=[]),
    lambda b: b["rubric"][0].update(levels=[BODY["rubric"][0]["levels"][0]] * 11),
    lambda b: b["rubric"][0]["levels"][0].update(points=-1),
    lambda b: b["rubric"][0]["levels"][0].update(label="x" * 81),
    lambda b: b["rubric"][0]["levels"][0].update(extra=1),
])
def test_field_rules_return_fastapi_validation_lists(client, monkeypatch, change):
    no_database(monkeypatch)
    # json.dumps escapes a lone surrogate as "\ud800", as a browser would.
    response = client.post("/UploadAssignment", content=json.dumps(changed(change)), headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, list)
    assert detail[0]["loc"][0] == "body"


@pytest.mark.parametrize("change,message", [
    (lambda b: b["questions"][1].update(question_number=3), "Number questions 1, 2, 3, ... in order"),
    (lambda b: b.update(questions=b["questions"][::-1]), "Number questions 1, 2, 3, ... in order"),
    (lambda b: b["rubric"][1].update(position=1), "Number rubric criteria 1, 2, 3, ... in order"),
    (lambda b: b["rubric"][1].update(name="CONCEPTUAL accuracy"), "Rubric criterion names must be unique"),
    (lambda b: b["rubric"][0]["levels"][1].update(label="proficient"), "Level labels must be unique within criterion 1"),
    (lambda b: b["rubric"][1]["levels"][0].update(points="5.01"), "Level points can't exceed max_points in criterion 2"),
])
def test_cross_field_rules_return_one_message(client, monkeypatch, change, message):
    no_database(monkeypatch)
    response = client.post("/UploadAssignment", json=changed(change))
    assert response.status_code == 422
    assert response.json() == {"detail": message}


@pytest.mark.parametrize("status", [401, 403, 404, 422])
def test_database_refusals_are_mapped_and_sanitized(client, monkeypatch, status):
    install_transport(monkeypatch, lambda request: httpx.Response(status, json={
        "code": f"PT{status}", "message": "PRIVATE SQL / sb_secret_synthetic",
    }))
    response = client.post("/UploadAssignment", json=BODY)
    assert response.status_code == status
    assert "PRIVATE" not in response.text
    assert "sb_secret" not in response.text
    if status == 401:
        assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("status,body", [
    (401, {"code": "PGRST301"}), (403, {"code": "42501"}), (404, {"code": "PGRST202"}),
    (409, {"code": "23505"}), (500, {"code": "XX000"}), (503, {"code": "PT403"}), (200, None),
])
def test_upstream_failures_are_503(client, monkeypatch, status, body):
    if status == 200:
        install_transport(monkeypatch, lambda request: httpx.Response(200, text="not JSON"))
    else:
        install_transport(monkeypatch, lambda request: httpx.Response(status, json=body))
    assert client.post("/UploadAssignment", json=BODY).status_code == 503


@pytest.mark.parametrize("result", [
    {},
    CREATED | {"extra": True},
    CREATED | {"exam_id": 42},
    CREATED | {"total_points": "15"},
    CREATED | {"course_id": "13"},
    CREATED | {"title": "Another exam"},
    CREATED | {"questions": CREATED["questions"][:1]},
])
def test_malformed_replies_fail_closed(client, monkeypatch, result):
    install_transport(monkeypatch, lambda request: httpx.Response(200, json=result))
    assert client.post("/UploadAssignment", json=BODY).status_code == 503


def test_network_failure_returns_503(client, monkeypatch):
    def handler(request):
        raise httpx.ConnectError("network secrets", request=request)
    install_transport(monkeypatch, handler)
    response = client.post("/UploadAssignment", json=BODY)
    assert response.status_code == 503
    assert "network secrets" not in response.text


def test_missing_secret_fails_closed(client, monkeypatch):
    install_transport(monkeypatch, lambda request: pytest.fail("Unconfigured service made an HTTP request"), configured=False)
    assert client.post("/UploadAssignment", json=BODY).status_code == 503


def test_body_limit_matches_the_contract():
    assert controller.MAX_BODY_BYTES == 256 * 1024


def test_route_is_registered_with_cors_for_pages():
    assert "post" in app.openapi()["paths"]["/UploadAssignment"]
    with TestClient(app) as client:
        response = client.options("/UploadAssignment", headers={
            "Origin": "https://viva-dev.pages.dev", "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://viva-dev.pages.dev"


# PUT /UpdateAssignment ------------------------------------------------------

REVISION = "2026-10-20T14:03:11.482913Z"
UPDATE = {"exam_id": "42", "expected_updated_at": REVISION, "title": "  Renamed exam  "}


def test_update_sends_only_the_changed_fields(client, monkeypatch):
    sent = []

    def handler(request):
        sent.append(request)
        return httpx.Response(200, json=CREATED | {"title": "Renamed exam"})

    install_transport(monkeypatch, handler)
    response = client.put("/UpdateAssignment", json=UPDATE | {"instructions": None})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "location" not in response.headers
    request = sent[0]
    assert str(request.url) == "https://db.example/rest/v1/rpc/viva_exam_update"
    assert json.loads(request.content) == {
        "p_actor_id": ACTOR, "p_exam_id": "42", "p_expected_updated_at": "2026-10-20T14:03:11.482913+00:00",
        "p_changes": {"title": "Renamed exam", "instructions": None},
    }


def test_update_can_add_a_rubric_alone(client, monkeypatch):
    sent = []

    def handler(request):
        sent.append(json.loads(request.content)["p_changes"])
        return httpx.Response(200, json=CREATED)

    install_transport(monkeypatch, handler)
    response = client.put("/UpdateAssignment", json={"exam_id": "42", "expected_updated_at": REVISION, "rubric": BODY["rubric"]})
    assert response.status_code == 200
    assert list(sent[0]) == ["rubric"]
    assert [c["max_points"] for c in sent[0]["rubric"]] == ["10.00", "5.00"]


@pytest.mark.parametrize("body,message", [
    ({"exam_id": "42", "expected_updated_at": REVISION}, "Change at least one of: title, instructions, allow_multiple_attempts, questions, rubric"),
    (UPDATE | {"questions": [{"question_number": 2, "prompt": "x", "sample_answer": None}]}, "Number questions 1, 2, 3, ... in order"),
])
def test_update_cross_field_rules(client, monkeypatch, body, message):
    no_database(monkeypatch)
    response = client.put("/UpdateAssignment", json=body)
    assert response.status_code == 422
    assert response.json() == {"detail": message}


@pytest.mark.parametrize("change", [
    lambda b: b.pop("exam_id"),
    lambda b: b.pop("expected_updated_at"),
    lambda b: b.update(expected_updated_at="2026-10-20T14:03:11"),
    lambda b: b.update(expected_updated_at=1760968991),
    lambda b: b.update(exam_id="9223372036854775808"),
    lambda b: b.update(title=None),
    lambda b: b.update(title="Tab\there"),
    lambda b: b.update(allow_multiple_attempts=None),
    lambda b: b.update(questions=None),
    lambda b: b.update(questions=[]),
    lambda b: b.update(rubric=None),
    lambda b: b.update(rubric=[BODY["rubric"][0]] * 21),
    lambda b: b.update(course_id="13"),
    lambda b: b.update(is_published=True),
])
def test_update_field_rules(client, monkeypatch, change):
    no_database(monkeypatch)
    body = dict(UPDATE)
    change(body)
    response = client.put("/UpdateAssignment", json=body)
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)


@pytest.mark.parametrize("upstream,status,body", [
    (409, 409, {"detail": "Exam changed; reload before saving your changes", "code": "exam_changed"}),
    (423, 409, {"detail": "Questions and rubric can't change after a student has submitted", "code": "content_locked"}),
    (404, 404, {"detail": "Exam not found"}),
    (403, 403, {"detail": "Instructor access to this course is required"}),
    (401, 401, {"detail": "Account is inactive or unavailable"}),
    (422, 422, {"detail": "Invalid question numbering or rubric"}),
])
def test_update_database_refusals_are_mapped(client, monkeypatch, upstream, status, body):
    install_transport(monkeypatch, lambda request: httpx.Response(upstream, json={
        "code": f"PT{upstream}", "message": "PRIVATE SQL / sb_secret_synthetic",
    }))
    response = client.put("/UpdateAssignment", json=UPDATE)
    assert response.status_code == status
    assert response.json() == body


@pytest.mark.parametrize("upstream,result", [
    (409, {"code": "PT423"}),
    (500, {"code": "XX000"}),
    (200, CREATED | {"exam_id": "43"}),
    (200, CREATED | {"title": "Something else"}),
])
def test_update_unexpected_replies_fail_closed(client, monkeypatch, upstream, result):
    install_transport(monkeypatch, lambda request: httpx.Response(upstream, json=result))
    assert client.put("/UpdateAssignment", json=UPDATE).status_code == 503


@pytest.mark.parametrize("role", ["student", "admin", "ta"])
def test_update_is_for_instructor_accounts(client, monkeypatch, role):
    signed_in(role)
    no_database(monkeypatch)
    assert client.put("/UpdateAssignment", json=UPDATE).status_code == 403


# GET /exams/{exam_id}/content -------------------------------------------------

def test_read_content_returns_the_whole_exam_for_editing(client, monkeypatch):
    sent = []

    def handler(request):
        sent.append(request)
        return httpx.Response(200, json=CREATED | {"content_locked": True})

    install_transport(monkeypatch, handler)
    response = client.get("/exams/42/content")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["content_locked"] is True
    assert body["questions"][0]["sample_answer"] == "Last in, first out."
    assert body["updated_at"] == "2026-10-20T14:03:11.482913Z"
    assert str(sent[0].url) == "https://db.example/rest/v1/rpc/viva_exam_read_content"
    assert json.loads(sent[0].content) == {"p_actor_id": ACTOR, "p_exam_id": "42"}


@pytest.mark.parametrize("path", ["/exams/0/content", "/exams/abc/content", "/exams/9223372036854775808/content"])
def test_read_content_rejects_bad_ids_without_a_database_call(client, monkeypatch, path):
    no_database(monkeypatch)
    assert client.get(path).status_code == 422


@pytest.mark.parametrize("upstream,status,detail", [
    (404, 404, "Exam not found"),
    (403, 403, "Instructor access to this course is required"),
    (401, 401, "Account is inactive or unavailable"),
])
def test_read_content_database_refusals_are_mapped(client, monkeypatch, upstream, status, detail):
    install_transport(monkeypatch, lambda request: httpx.Response(upstream, json={"code": f"PT{upstream}", "message": "PRIVATE"}))
    response = client.get("/exams/42/content")
    assert response.status_code == status
    assert response.json() == {"detail": detail}


@pytest.mark.parametrize("result", [CREATED | {"exam_id": "43"}, {k: v for k, v in CREATED.items() if k != "content_locked"}, CREATED | {"extra": 1}])
def test_read_content_unexpected_replies_fail_closed(client, monkeypatch, result):
    install_transport(monkeypatch, lambda request: httpx.Response(200, json=result))
    assert client.get("/exams/42/content").status_code == 503


@pytest.mark.parametrize("role", ["student", "admin", "ta"])
def test_read_content_is_for_instructor_accounts(client, monkeypatch, role):
    signed_in(role)
    no_database(monkeypatch)
    assert client.get("/exams/42/content").status_code == 403


@pytest.mark.parametrize("message", sorted(module.PT422_MESSAGES))
@pytest.mark.parametrize("method,path,body", [
    ("POST", "/UploadAssignment", BODY), ("PUT", "/UpdateAssignment", UPDATE),
])
def test_known_database_422_messages_are_passed_on(client, monkeypatch, message, method, path, body):
    install_transport(monkeypatch, lambda request: httpx.Response(422, json={"code": "PT422", "message": message}))
    response = client.request(method, path, json=body)
    assert response.status_code == 422
    assert response.json() == {"detail": message}


@pytest.mark.parametrize("message", [
    "invalid input syntax for type numeric: \"secret\"",
    "Invalid question numbering or rubric for synthetic.student@vt.edu",
    None,
])
def test_other_database_422_messages_stay_generic(client, monkeypatch, message):
    install_transport(monkeypatch, lambda request: httpx.Response(422, json={"code": "PT422", "message": message}))
    response = client.post("/UploadAssignment", json=BODY)
    assert response.status_code == 422
    assert response.json() == {"detail": "Invalid question numbering or rubric"}



def test_passed_on_messages_match_the_schema():
    import re
    from pathlib import Path
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    exam_sections = schema[schema.index("-- 14. SERVER-ONLY EXAM CREATION"):schema.index("-- 17. SERVER-ONLY UPLOAD ELIGIBILITY")]
    raised = set(re.findall(r"ERRCODE = 'PT422', MESSAGE = '([^']*)'", exam_sections))
    assert raised == module.PT422_MESSAGES
