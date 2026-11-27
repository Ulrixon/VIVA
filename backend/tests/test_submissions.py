import base64
import json
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.submissions as module
from app import app
from core.auth import CurrentUser, current_user
from services.submissions import encode_cursor
from storage.view_links import ViewLinkSigner, view_link_signer

USER = "11111111-1111-4111-8111-111111111111"
STUDENT = {"student_id": "22222222-2222-4222-8222-222222222222", "email": "synthetic.a@vt.edu", "full_name": "Synthetic A"}
ROW = {
    "submission_id": "21", "student": STUDENT, "status": "error", "error_message": "Transcription failed",
    "uploaded_at": "2026-10-20T14:00:00.000000Z", "duration_ms": None, "has_report": False,
}
ROW_B = ROW | {
    "submission_id": "22", "status": "uploaded", "error_message": None, "has_report": True, "duration_ms": 61000,
    "student": STUDENT | {"student_id": "33333333-3333-4333-8333-333333333333", "email": "synthetic.b@vt.edu", "full_name": None},
}
FIELDS = {k: v for k, v in ROW.items() if k != "student"}
FIELDS_B = {k: v for k, v in ROW_B.items() if k != "student"}
STUDENT_C = {"student_id": "44444444-4444-4444-8444-444444444444", "email": "synthetic.c@vt.edu", "full_name": "Synthetic C"}
ENTRY = {"student": STUDENT, "submission": FIELDS}
ENTRY_B = {"student": ROW_B["student"], "submission": FIELDS_B}
ENTRY_C = {"student": STUDENT_C, "submission": None}
COUNTS = {"rostered": 3, "submitted": 2, "needs_attention": 1, "invited": 4}
PAGE = {"exam_id": "9007199254740993", "counts": COUNTS, "students": [ENTRY, ENTRY_B, ENTRY_C], "next_after": None}
RECORD = ROW_B | {
    "exam_id": "9007199254740993", "is_active": True,
    "storage": {"video_key": "courses/1/exams/9/submissions/22/video.webm", "report_key": "courses/1/exams/9/submissions/22/report.pdf"},
}
NOW = datetime(2026, 11, 4, 15, 0, tzinfo=timezone.utc)


def signer():
    return ViewLinkSigner(
        "https://account.r2.cloudflarestorage.com", "key-id", "secret",
        "viva-dev-recordings", "viva-dev-reports", clock=lambda: NOW,
    )


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "student")
    app.dependency_overrides[view_link_signer] = signer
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
    app.dependency_overrides[module.submissions_repository] = lambda: module.SubmissionsRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


# GET /ClassSubmissions

def uploaded(entry):
    return entry | {"submission": entry["submission"] | {"uploaded_at": "2026-10-20T14:00:00Z"}} if entry["submission"] else entry


def test_lists_a_page_of_rostered_students_with_counts_for_the_verified_caller(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, PAGE))
    response = client.get(f"/ClassSubmissions?exam_id=9007199254740993&student_id={STUDENT['student_id']}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "exam_id": "9007199254740993",
        "counts": COUNTS,
        "students": [uploaded(ENTRY), uploaded(ENTRY_B), ENTRY_C],
        "next_cursor": None,
    }
    request = calls[0]
    assert str(request.url) == "https://db.example/rest/v1/rpc/viva_class_submissions_list"
    assert request.headers["apikey"] == "sb_secret_synthetic"
    assert "authorization" not in request.headers
    assert json.loads(request.content) == {
        "p_actor_id": USER, "p_exam_id": "9007199254740993", "p_limit": 100,
        "p_after_email": None, "p_after_student_id": None,
    }


def test_next_cursor_round_trips_to_the_database_position(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, PAGE | {
        "students": [ENTRY], "next_after": {"email": STUDENT["email"], "student_id": STUDENT["student_id"]},
    }))
    first = client.get("/ClassSubmissions?exam_id=9007199254740993&limit=1").json()
    assert first["next_cursor"]
    client.get(f"/ClassSubmissions?exam_id=9007199254740993&limit=1&cursor={first['next_cursor']}")
    sent = json.loads(calls[1].content)
    assert (sent["p_limit"], sent["p_after_email"], sent["p_after_student_id"]) == (1, STUDENT["email"], STUDENT["student_id"])


def bad_cursor(exam="9007199254740993", **data):
    payload = {"x": exam, "e": "synthetic.a@vt.edu", "s": STUDENT["student_id"]} | data
    return base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")


@pytest.mark.parametrize("cursor", [
    "not base64!!",
    base64.urlsafe_b64encode(b"[1, 2]").decode(),
    bad_cursor(exam="7"),
    bad_cursor(s="21"),
    bad_cursor(e=""),
    bad_cursor(extra="field"),
    "A" * 1024,
])
def test_cursor_that_is_malformed_or_belongs_to_another_exam_is_refused(client, monkeypatch, cursor):
    calls = install_database(monkeypatch, replying(200, PAGE))
    response = client.get("/ClassSubmissions", params={"exam_id": "9007199254740993", "cursor": cursor})
    assert response.status_code == 422
    assert response.json() == {"detail": "Invalid page cursor", "code": "invalid_cursor"}
    assert calls == []


def test_a_valid_cursor_for_this_exam_is_accepted(client, monkeypatch):
    install_database(monkeypatch, replying(200, PAGE))
    cursor = encode_cursor("9007199254740993", "synthetic.a@vt.edu", STUDENT["student_id"])
    assert client.get("/ClassSubmissions", params={"exam_id": "9007199254740993", "cursor": cursor}).status_code == 200


@pytest.mark.parametrize("query", [
    "exam_id=0", "exam_id=abc", "exam_id=9223372036854775808", "",
    "exam_id=7&limit=0", "exam_id=7&limit=101", "exam_id=7&cursor=", "exam_id=7&cursor=" + "A" * 1025,
])
def test_invalid_query_is_422_without_a_database_call(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, PAGE))
    response = client.get(f"/ClassSubmissions?{query}")
    assert response.status_code == 422
    assert calls == []


@pytest.mark.parametrize("db_status,code,status,body", [
    (401, "PT401", 401, {"detail": "Account is inactive or unavailable"}),
    (403, "PT403", 403, {"detail": "Submission access is not permitted"}),
    (404, "PT404", 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    (422, "PT422", 422, {"detail": "Invalid class submissions request"}),
])
def test_database_errors_map_to_the_contract_without_echoing_messages(client, monkeypatch, db_status, code, status, body):
    install_database(monkeypatch, replying(db_status, {"code": code, "message": "secret detail from postgres"}))
    response = client.get("/ClassSubmissions?exam_id=7")
    assert response.status_code == status
    assert response.json() == body
    assert "secret detail" not in response.text
    if status == 401:
        assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("message,body", [
    ("Limit must be between 1 and 100", {"detail": "Limit must be between 1 and 100"}),
    ("Invalid page cursor", {"detail": "Invalid page cursor", "code": "invalid_cursor"}),
])
def test_known_database_422_messages_pass_through(client, monkeypatch, message, body):
    install_database(monkeypatch, replying(422, {"code": "PT422", "message": message}))
    assert client.get("/ClassSubmissions?exam_id=7").json() == body


@pytest.mark.parametrize("reply", [
    PAGE | {"exam_id": "8"},
    PAGE | {"students": [ENTRY, ENTRY]},
    PAGE | {"students": [ENTRY, {"student": STUDENT_C, "submission": FIELDS}]},
    PAGE | {"students": [{"student": STUDENT, "submission": FIELDS | {"final_comment": "hidden"}}]},
    PAGE | {"students": [{"student": STUDENT, "submission": FIELDS | {"status": "deleted"}}]},
    PAGE | {"students": [ENTRY | {"email": "pending@vt.edu"}]},
    PAGE | {"next_after": {"email": "synthetic.b@vt.edu", "student_id": STUDENT["student_id"]}},
    PAGE | {"students": [], "next_after": {"email": "x@vt.edu", "student_id": STUDENT["student_id"]}},
    PAGE | {"counts": COUNTS | {"rostered": 2}},
    PAGE | {"counts": COUNTS | {"submitted": 4}},
    PAGE | {"counts": COUNTS | {"needs_attention": 3}},
    PAGE | {"counts": COUNTS | {"invited": -1}},
    {k: v for k, v in PAGE.items() if k != "counts"},
    [],
])
def test_unexpected_database_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    response = client.get("/ClassSubmissions?exam_id=9007199254740993")
    assert response.status_code == 503
    assert "hidden" not in response.text


def test_page_longer_than_the_limit_is_503(client, monkeypatch):
    install_database(monkeypatch, replying(200, PAGE))
    assert client.get("/ClassSubmissions?exam_id=9007199254740993&limit=1").status_code == 503


def test_database_down_is_503(client, monkeypatch):
    def fail(request):
        raise httpx.ConnectError("db.example unreachable")

    install_database(monkeypatch, fail)
    response = client.get("/ClassSubmissions?exam_id=7")
    assert response.status_code == 503
    assert "db.example" not in response.text


# GET /IndividualSubmission

@pytest.mark.parametrize("status,has_combined", [("uploaded", False), ("error", False), ("ready_for_grading", True)])
def test_question_playback_signs_every_saved_clip_in_order(client, monkeypatch, status, has_combined):
    owner = RECORD["student"]["student_id"]
    attempt = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    video_key = f"submissions/{RECORD['exam_id']}/{owner}/{attempt}/answers.mp4"
    row = RECORD | {"status": status, "storage": RECORD["storage"] | {"video_key": video_key}}
    clips = [{"question_id": str(i), "key": f"question-videos/{RECORD['exam_id']}/{owner}/{i}/{attempt}.webm"} for i in (71, 72)]
    install_database(monkeypatch, lambda req: httpx.Response(200, json=clips if req.url.path.endswith("_clips") else row))
    res = client.get("/IndividualSubmission?submission_id=22")
    assert res.status_code == 200, res.text
    data = res.json()
    assert [c["question_id"] for c in data["question_videos"]] == ["71", "72"]
    assert all("X-Amz-Signature=" in c["url"] for c in data["question_videos"])
    assert bool(data["video"]) == has_combined
    if has_combined:
        assert "/answers.mp4?" in data["video"]["url"]

def test_reads_one_submission_with_signed_links_and_no_object_keys(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, RECORD))
    response = client.get("/IndividualSubmission?submission_id=22")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    video, report = body.pop("video"), body.pop("report")
    assert body == {k: v for k, v in RECORD.items() if k != "storage"} | {"uploaded_at": "2026-10-20T14:00:00Z"}
    assert video["url"].startswith("https://account.r2.cloudflarestorage.com/viva-dev-recordings/courses/1/exams/9/submissions/22/video.webm?X-Amz-")
    assert report["url"].startswith("https://account.r2.cloudflarestorage.com/viva-dev-reports/courses/1/exams/9/submissions/22/report.pdf?X-Amz-")
    assert video["expires_at"] == report["expires_at"] == "2026-11-04T15:15:00Z"
    assert '"storage"' not in response.text and "video_key" not in response.text
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_submission_id": "22"}
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_submission_read"


def test_submission_without_report_has_null_report_link(client, monkeypatch):
    install_database(monkeypatch, replying(200, RECORD | {"has_report": False, "storage": RECORD["storage"] | {"report_key": None}}))
    body = client.get("/IndividualSubmission?submission_id=22").json()
    assert body["report"] is None
    assert body["video"]["url"].startswith("https://account.r2.cloudflarestorage.com/viva-dev-recordings/")


def test_without_link_settings_allowed_reads_are_503_after_the_database_check(client, monkeypatch):
    app.dependency_overrides[view_link_signer] = lambda: None
    calls = install_database(monkeypatch, replying(200, RECORD))
    response = client.get("/IndividualSubmission?submission_id=22")
    assert response.status_code == 503
    assert response.json() == {"detail": "Submission view links are not available", "code": "view_links_unavailable"}
    assert len(calls) == 1


def test_permission_errors_win_over_missing_link_settings(client, monkeypatch):
    app.dependency_overrides[view_link_signer] = lambda: None
    install_database(monkeypatch, replying(403, {"code": "PT403", "message": "x"}))
    assert client.get("/IndividualSubmission?submission_id=22").status_code == 403


@pytest.mark.parametrize("db_status,code,status,body", [
    (401, "PT401", 401, {"detail": "Account is inactive or unavailable"}),
    (403, "PT403", 403, {"detail": "Submission access is not permitted"}),
    (404, "PT404", 404, {"detail": "Submission not found", "code": "submission_not_found"}),
])
def test_read_errors_map_to_the_contract(client, monkeypatch, db_status, code, status, body):
    install_database(monkeypatch, replying(db_status, {"code": code, "message": "secret detail"}))
    response = client.get("/IndividualSubmission?submission_id=22")
    assert (response.status_code, response.json()) == (status, body)


@pytest.mark.parametrize("query", ["submission_id=0", "submission_id=x", "submission_id=9223372036854775808", ""])
def test_invalid_submission_id_is_422_without_a_database_call(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, RECORD))
    assert client.get(f"/IndividualSubmission?{query}").status_code == 422
    assert calls == []


@pytest.mark.parametrize("reply", [
    RECORD | {"submission_id": "21"},
    RECORD | {"has_report": False},
    RECORD | {"final_comment": "hidden"},
    RECORD | {"storage": {"video_key": ""}},
    {k: v for k, v in RECORD.items() if k != "storage"},
])
def test_unexpected_read_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    response = client.get("/IndividualSubmission?submission_id=22")
    assert response.status_code == 503
    assert "hidden" not in response.text and "courses/1" not in response.text


def test_passed_on_messages_match_the_schema():
    import re
    from pathlib import Path
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 18. SERVER-ONLY SUBMISSION READS"):schema.index("-- 19. SERVER-ONLY UPLOAD COMPLETION")]
    raised = set(re.findall(r"ERRCODE = 'PT422', MESSAGE = '([^']*)'", section))
    assert raised == set(module.PT422_MESSAGES)
