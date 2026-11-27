import csv
import io
import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.grade_export as module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
EXAM = "9007199254740993"
STUDENT_A = {"email": "aaron@vt.edu", "full_name": "Aaron Synthetic", "sis_user_id": "900000001", "score": "14.5",
             "comment": "Clear answers, cite the lecture next time.\nGood pacing."}
STUDENT_B = {"email": "Beth@VT.EDU", "full_name": None, "sis_user_id": None, "score": "17.5", "comment": None}
EXPORT = {"exam_id": EXAM, "title": "Oral exam 1", "points_possible": "17.5", "students": [STUDENT_A, STUDENT_B]}


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "instructor")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_database(monkeypatch, handler):
    calls = []
    original = httpx.AsyncClient

    def record(request):
        calls.append(request)
        return handler(request)

    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(record), **kw))
    app.dependency_overrides[module.grade_export_repository] = lambda: module.GradeExportRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def rows(response):
    return list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"))))


def test_canvas_layout(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, EXPORT))
    response = client.get(f"/ExportGrades?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    assert response.headers["content-disposition"] == f'attachment; filename="viva-exam-{EXAM}-canvas.csv"'
    assert response.headers["cache-control"] == "no-store"
    assert not response.content.startswith(b"\xef\xbb\xbf")
    assert rows(response) == [
        ["Student", "ID", "SIS User ID", "SIS Login ID", "Section", "Oral exam 1"],
        ["Points Possible", "", "", "", "", "17.5"],
        ["Aaron Synthetic", "", "900000001", "aaron", "", "14.5"],
        ["Beth@VT.EDU", "", "", "beth", "", "17.5"],
    ]
    # Canvas cannot import comments; none leak into its file.
    assert "Clear answers" not in response.text
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_grade_export"
    assert calls[0].headers["apikey"] == "sb_secret_synthetic"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": EXAM}


def test_comments_layout(client, monkeypatch):
    install_database(monkeypatch, replying(200, EXPORT))
    response = client.get(f"/ExportGrades?exam_id={EXAM}&format=comments")
    assert response.status_code == 200
    assert response.headers["content-disposition"] == f'attachment; filename="viva-exam-{EXAM}-comments.csv"'
    assert response.content.startswith(b"\xef\xbb\xbf")
    assert rows(response) == [
        ["Student", "Email", "SIS User ID", "SIS Login ID", "Score", "Points Possible", "Comment"],
        ["Aaron Synthetic", "aaron@vt.edu", "900000001", "aaron", "14.5", "17.5", STUDENT_A["comment"]],
        ["Beth@VT.EDU", "Beth@VT.EDU", "", "beth", "17.5", "17.5", ""],
    ]


def test_an_exam_with_no_approved_students_still_has_the_header_rows(client, monkeypatch):
    install_database(monkeypatch, replying(200, EXPORT | {"students": []}))
    assert len(rows(client.get(f"/ExportGrades?exam_id={EXAM}"))) == 2


def test_spreadsheet_formulas_are_neutralized(client, monkeypatch):
    risky = STUDENT_A | {"full_name": "=HYPERLINK(\"https://evil.example\")", "comment": "+SUM(A1)", "sis_user_id": "-1"}
    install_database(monkeypatch, replying(200, EXPORT | {"title": "@Exam", "students": [risky]}))
    canvas = rows(client.get(f"/ExportGrades?exam_id={EXAM}"))
    assert canvas[0][5] == "'@Exam"
    assert canvas[2][:3] == ["'=HYPERLINK(\"https://evil.example\")", "", "'-1"]
    comments = rows(client.get(f"/ExportGrades?exam_id={EXAM}&format=comments"))
    assert comments[1][6] == "'+SUM(A1)"


def test_a_title_ending_in_a_number_in_parentheses_is_not_read_as_a_canvas_assignment_id(client, monkeypatch):
    install_database(monkeypatch, replying(200, EXPORT | {"title": "Oral exam (2026)"}))
    assert rows(client.get(f"/ExportGrades?exam_id={EXAM}"))[0][5] == "Oral exam [2026]"


@pytest.mark.parametrize("title", ["Final Grade oral exam", "Oral exam: current SCORE", "Section", " root  account ",
                                   "Override  status check"])
def test_a_title_canvas_would_not_recognize_gets_a_safe_column_name(client, monkeypatch, title):
    install_database(monkeypatch, replying(200, EXPORT | {"title": title}))
    assert rows(client.get(f"/ExportGrades?exam_id={EXAM}"))[0][5] == f"VIVA exam {EXAM}"


def test_a_title_that_only_resembles_a_reserved_name_is_kept(client, monkeypatch):
    install_database(monkeypatch, replying(200, EXPORT | {"title": "Section 3 oral exam"}))
    assert rows(client.get(f"/ExportGrades?exam_id={EXAM}"))[0][5] == "Section 3 oral exam"


@pytest.mark.parametrize("query", ["", "exam_id=0", "exam_id=abc", "exam_id=9223372036854775808",
                                   f"exam_id={EXAM}&format=xlsx"])
def test_bad_requests_never_reach_the_database(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, EXPORT))
    assert client.get(f"/ExportGrades?{query}").status_code == 422
    assert calls == []


@pytest.mark.parametrize("db_status,body,status,expected", [
    (409, {"code": "PT409", "message": "Grades for this exam are not approved"}, 409,
     {"detail": "Grades for this exam are not approved", "code": "grades_not_approved"}),
    (409, {"code": "PT409", "message": "Approved grades are incomplete"}, 409,
     {"detail": "Approved grades are incomplete", "code": "grades_incomplete"}),
    (409, {"code": "PT409", "message": "something else"}, 503, {"detail": "Grade export service unavailable"}),
    (404, {"code": "PT404", "message": "Exam not found"}, 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "Grade export is not permitted"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or unavailable"}),
    (422, {"code": "PT422", "message": "x"}, 422, {"detail": "A positive exam ID is required"}),
    (400, {"code": "22P02", "message": "secret detail sb_secret_synthetic"}, 503, {"detail": "Grade export service unavailable"}),
])
def test_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    response = client.get(f"/ExportGrades?exam_id={EXAM}")
    assert response.status_code == status
    assert response.json() == expected
    assert (response.headers.get("www-authenticate") == "Bearer") == (status == 401)


@pytest.mark.parametrize("reply", [
    EXPORT | {"exam_id": "42"},
    EXPORT | {"students": [STUDENT_A, STUDENT_A | {"email": "AARON@vt.edu"}]},
    EXPORT | {"extra": 1},
    EXPORT | {"students": [STUDENT_A | {"score": "14.50"}]},
    EXPORT | {"students": [STUDENT_A | {"score": "-1"}]},
    EXPORT | {"students": [STUDENT_A | {"email": "aaron@example.com"}]},
    EXPORT | {"students": [STUDENT_A | {"criterion_scores": []}]},
    EXPORT | {"points_possible": 17.5},
    [EXPORT],
])
def test_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    response = client.get(f"/ExportGrades?exam_id={EXAM}")
    assert response.status_code == 503
    assert "aaron" not in response.text.lower()


def test_unreachable_database_is_503(client, monkeypatch):
    def fail(request):
        raise httpx.ConnectError("down")
    install_database(monkeypatch, fail)
    assert client.get(f"/ExportGrades?exam_id={EXAM}").status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 20. SERVER-ONLY GRADE EXPORT"):schema.index("-- 21. SERVER-ONLY SCORE SAVE")]
    raised = set(re.findall(r"ERRCODE = 'PT409', MESSAGE = '([^']*)'", section))
    assert raised == set(module.PT409_MESSAGES)
    assert set(re.findall(r"ERRCODE = 'PT422', MESSAGE = '([^']*)'", section)) == {module.CODES["PT422"][2]}


@pytest.mark.parametrize("layout,sample", [("canvas", "canvas-gradebook-import.csv"), ("comments", "grade-export-comments.csv")])
def test_the_documented_samples_are_what_the_endpoint_writes(client, monkeypatch, layout, sample):
    students = [
        STUDENT_A | {"comment": "Clear answers, cite the lecture next time."},
        {"email": "beth@vt.edu", "full_name": None, "sis_user_id": None, "score": "17.5", "comment": None},
        {"email": "carla@vt.edu", "full_name": "Carla Synthetic", "sis_user_id": "900000003", "score": "9",
         "comment": "Review question 2.\nGood pacing."},
    ]
    install_database(monkeypatch, replying(200, EXPORT | {"students": students}))
    response = client.get(f"/ExportGrades?exam_id={EXAM}&format={layout}")
    path = Path(__file__).parents[2] / "docs" / "api" / "samples" / sample
    assert rows(response) == list(csv.reader(io.StringIO(path.read_text(encoding="utf-8-sig"))))
