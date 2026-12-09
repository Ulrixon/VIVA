"""Task 4.7: authentication and account-role guards on every API route.

Uses the real current_user dependency with Supabase Auth mocked, so the
token handling under test is the deployed one. Every database and storage
call fails the test unless the case expects the guard to let it through.

Adding a route without adding it to ROUTES below fails
test_every_route_is_in_the_guard_matrix.
"""

import functools
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.administration
import repositories.double_grading
import repositories.exam_documents
import repositories.exam_settings
import repositories.exam_statistics
import repositories.feedback
import repositories.grade_approval
import repositories.grade_export
import repositories.grader_agreement
import repositories.grading_jobs
import repositories.summary_review
import repositories.scores
import repositories.speakers
import repositories.ta_drift
import repositories.exams
import repositories.student_exams
import repositories.uploads
import repositories.submissions
import repositories.submission_workspace
from app import app
from core import auth
from test_exam_settings import BODY as SETTINGS_BODY
from test_exams import BODY as EXAM_BODY

ANY = "any account role"
PUBLIC = {("GET", "/health")}
# Shared-secret routes for the CS Launch workers; user tokens are rejected (test_transcription_routes.py,
# test_grading_jobs.py).
WORKER = {("POST", "/internal/transcription/next"), ("POST", "/internal/transcription/result"),
          ("POST", "/internal/transcription/failure"),
          ("POST", "/internal/grading/next"), ("POST", "/internal/grading/result"),
          ("POST", "/internal/summary/next"), ("POST", "/internal/summary/result")}
# (method, path) -> account roles the backend allows, or ANY when access is
# decided only by course role inside the database function.
ROUTES = {
    ("GET", "/exams/{exam_id}/settings"): ANY,
    ("PUT", "/exams/{exam_id}/settings"): ANY,
    ("GET", "/exams/{exam_id}/graders"): ANY,
    ("GET", "/exams/{exam_id}"): ANY,
    ("GET", "/exams"): ANY,
    ("POST", "/exams/{exam_id}/documents"): ANY,
    ("GET", "/StudentList"): ANY,
    ("POST", "/UploadStudentList"): ANY,
    ("PUT", "/UpdateStudentList"): ANY,
    ("GET", "/Exams"): {"student"},
    ("GET", "/StudentExam"): {"student"},
    ("GET", "/StudentExamSubmission"): {"student"},
    ("POST", "/UploadUrl"): {"student"},
    ("POST", "/CompleteUpload"): {"student"},
    ("POST", "/VerifyUpload"): {"student"},
    ("POST", "/SubmitExam"): {"student"},
    ("POST", "/SubmitQuestionExam"): {"student"},
    ("POST", "/UploadAssignment"): {"instructor"},
    ("PUT", "/UpdateAssignment"): {"instructor"},
    ("GET", "/exams/{exam_id}/content"): {"instructor"},
    ("GET", "/ClassSubmissions"): ANY,
    ("GET", "/IndividualSubmission"): ANY,
    ("GET", "/Feedback"): ANY,
    ("GET", "/SubmissionWorkspace"): ANY,
    ("GET", "/ExportGrades"): {"instructor"},
    ("GET", "/SummaryReview"): ANY,
    ("POST", "/SummaryReview"): ANY,
    ("POST", "/StartDraftSummary"): ANY,
    ("GET", "/DraftSummary"): ANY,
    ("GET", "/GradeApproval"): {"instructor"},
    ("POST", "/ApproveGrades"): {"instructor"},
    ("GET", "/DoubleGrading"): ANY,
    ("GET", "/GradingDisagreements"): {"instructor"},
    ("GET", "/GraderAgreement"): {"instructor"},
    ("GET", "/ExamStatistics"): {"instructor", "admin"},
    ("GET", "/TaDrift"): ANY,
    ("POST", "/SwapSpeakers"): ANY,
    ("POST", "/Transcript/Speakers"): ANY,
    ("GET", "/Transcript"): ANY,
    ("POST", "/SubmitScore"): ANY,
    ("POST", "/StartPreliminaryGrading"): ANY,
    ("GET", "/PreliminaryGrading"): ANY,
    ("GET", "/Users"): {"admin"},
    ("PUT", "/UpdateUserRole"): {"admin"},
    ("PUT", "/DeactivateUser"): {"admin"},
    ("PUT", "/ReactivateUser"): {"admin"},
    ("POST", "/Courses"): {"instructor"},
    ("GET", "/Courses"): {"admin"},
    ("GET", "/CourseStaff"): {"instructor", "admin"},
    ("PUT", "/UpdateCourseStaff"): {"instructor", "admin"},
}
# What each route needs to get past request validation to the database.
REQUESTS = {
    ("GET", "/exams/{exam_id}/settings"): ("/exams/7/settings", {}),
    ("PUT", "/exams/{exam_id}/settings"): ("/exams/7/settings", {"json": SETTINGS_BODY}),
    ("GET", "/exams/{exam_id}/graders"): ("/exams/7/graders", {}),
    ("GET", "/exams/{exam_id}"): ("/exams/7", {}),
    ("GET", "/exams"): ("/exams?course_id=12", {}),
    ("POST", "/exams/{exam_id}/documents"): ("/exams/7/documents", {
        "content": b"%PDF-1.7\nsynthetic", "headers": {"Content-Type": "application/pdf", "X-Filename": "synthetic.pdf"},
    }),
    ("GET", "/StudentList"): ("/StudentList?exam_id=7", {}),
    ("POST", "/UploadStudentList"): ("/UploadStudentList", {"json": {"exam_id": "7", "students": [{"email": "synthetic.a@vt.edu"}]}}),
    ("PUT", "/UpdateStudentList"): ("/UpdateStudentList", {"json": {
        "exam_id": "7", "expected_revision": "synthetic", "add": [{"email": "synthetic.a@vt.edu"}], "remove": [],
    }}),
    ("GET", "/Exams"): ("/Exams", {}),
    ("GET", "/StudentExam"): ("/StudentExam?exam_id=7", {}),
    ("GET", "/StudentExamSubmission"): ("/StudentExamSubmission?exam_id=7", {}),
    ("POST", "/UploadUrl"): ("/UploadUrl", {"json": {"examId": 7, "kind": "video", "contentType": "video/webm", "sizeBytes": 1}}),
    ("POST", "/CompleteUpload"): ("/CompleteUpload", {"json": {"uploadId": "u"}}),
    ("POST", "/VerifyUpload"): ("/VerifyUpload", {"json": {"uploadId": "u"}}),
    ("POST", "/SubmitExam"): ("/SubmitExam", {"json": {"videoUploadId": "u", "reportUploadId": "r"}}),
    ("POST", "/SubmitQuestionExam"): ("/SubmitQuestionExam", {"json": {"questionReceipts": ["q"], "reportUploadId": "r"}}),
    ("POST", "/UploadAssignment"): ("/UploadAssignment", {"json": EXAM_BODY}),
    ("PUT", "/UpdateAssignment"): ("/UpdateAssignment", {"json": {
        "exam_id": "7", "expected_updated_at": "2026-10-20T14:03:11.482913Z", "title": "Renamed",
    }}),
    ("GET", "/exams/{exam_id}/content"): ("/exams/7/content", {}),
    ("GET", "/ClassSubmissions"): ("/ClassSubmissions?exam_id=7", {}),
    ("GET", "/IndividualSubmission"): ("/IndividualSubmission?submission_id=21", {}),
    ("GET", "/Feedback"): ("/Feedback?submission_id=21", {}),
    ("GET", "/SubmissionWorkspace"): ("/SubmissionWorkspace?submission_id=21", {}),
    ("GET", "/ExportGrades"): ("/ExportGrades?exam_id=7", {}),
    ("GET", "/SummaryReview"): ("/SummaryReview?submission_id=21", {}),
    ("POST", "/SummaryReview"): ("/SummaryReview", {"json": {"submission_id":"21","draft_id":"1","action":"discard","text":None,"expected_comment":None}}),
    ("GET", "/GradeApproval"): ("/GradeApproval?exam_id=7", {}),
    ("POST", "/ApproveGrades"): ("/ApproveGrades", {"json": {"exam_id": "7"}}),
    ("GET", "/DoubleGrading"): ("/DoubleGrading?submission_id=21", {}),
    ("GET", "/GradingDisagreements"): ("/GradingDisagreements?exam_id=7", {}),
    ("GET", "/GraderAgreement"): ("/GraderAgreement?exam_id=7", {}),
    ("GET", "/ExamStatistics"): ("/ExamStatistics?exam_id=7", {}),
    ("GET", "/TaDrift"): ("/TaDrift?exam_id=7", {}),
    ("POST", "/SwapSpeakers"): ("/SwapSpeakers", {"json": {"submission_id": "21", "speakers_swapped": True}}),
    ("POST", "/Transcript/Speakers"): ("/Transcript/Speakers", {"json": {"submission_id": "21", "scope": "all_student", "expected_revision": 0}}),
    ("GET", "/Transcript"): ("/Transcript?submission_id=21", {}),
    ("POST", "/SubmitScore"): ("/SubmitScore", {"json": {
        "submission_id": "21", "criterion_id": "7", "points": "1.00", "decision": "accepted",
    }}),
    ("POST", "/StartPreliminaryGrading"): ("/StartPreliminaryGrading", {"json": {"submission_id": "21"}}),
    ("GET", "/PreliminaryGrading"): ("/PreliminaryGrading?submission_id=21", {}),
    ("POST", "/StartDraftSummary"): ("/StartDraftSummary", {"json": {"submission_id": "21"}}),
    ("GET", "/DraftSummary"): ("/DraftSummary?submission_id=21", {}),
    ("GET", "/Users"): ("/Users", {}),
    ("PUT", "/UpdateUserRole"): ("/UpdateUserRole", {"json": {"user_id": "22222222-2222-4222-8222-222222222222", "role": "instructor"}}),
    ("PUT", "/DeactivateUser"): ("/DeactivateUser", {"json": {"user_id": "22222222-2222-4222-8222-222222222222"}}),
    ("PUT", "/ReactivateUser"): ("/ReactivateUser", {"json": {"user_id": "22222222-2222-4222-8222-222222222222"}}),
    ("POST", "/Courses"): ("/Courses", {"json": {"code": "SYN 1", "title": "Synthetic", "term": "Fall 2026"}}),
    ("GET", "/Courses"): ("/Courses", {}),
    ("GET", "/CourseStaff"): ("/CourseStaff?course_id=12", {}),
    ("PUT", "/UpdateCourseStaff"): ("/UpdateCourseStaff", {"json": {
        "course_id": "12", "email": "synthetic.ta@vt.edu", "course_role": "ta", "action": "add",
    }}),
}
# /CompleteUpload checks its signed upload token before any database call; this harness sets no
# UPLOAD_TOKEN_SECRET, so it stops at 503 storage_unavailable first.
NO_DATABASE_YET = {("POST", "/CompleteUpload"), ("POST", "/VerifyUpload"), ("POST", "/SubmitExam"), ("POST", "/SubmitQuestionExam")}
REPOSITORIES = (
    repositories.exam_documents, repositories.exam_settings, repositories.exam_statistics, repositories.exams, repositories.student_exams,
    repositories.uploads,
    repositories.submissions, repositories.submission_workspace, repositories.grade_export, repositories.grade_approval, repositories.double_grading,
    repositories.grader_agreement, repositories.grading_jobs, repositories.speakers, repositories.scores,
    repositories.summary_review, repositories.ta_drift, repositories.administration, repositories.feedback,
)
USER_ID = "11111111-1111-4111-8111-111111111111"
FUTURE = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
# Bearer token -> Supabase Auth reply.
SESSIONS = {
    "student": (200, {"id": USER_ID, "app_metadata": {"role": "student"}}),
    "instructor": (200, {"id": USER_ID, "app_metadata": {"role": "instructor"}}),
    "admin": (200, {"id": USER_ID, "app_metadata": {"role": "admin"}}),
    "ta": (200, {"id": USER_ID, "app_metadata": {"role": "ta"}}),
    "no-role": (200, {"id": USER_ID, "app_metadata": {}}),
    "self-promoted": (200, {"id": USER_ID, "app_metadata": {}, "user_metadata": {"role": "instructor"}}),
    "banned": (200, {"id": USER_ID, "app_metadata": {"role": "instructor"}, "banned_until": FUTURE}),
    "expired": (401, {"msg": "JWT expired"}),
    "forged": (403, {"msg": "invalid JWT"}),
}


def api_routes():
    # The OpenAPI schema lists every route a client can call, however the
    # routers are nested.
    return {(method.upper(), path) for path, item in app.openapi()["paths"].items() for method in item}


def guarded(table):
    return [(method, path) for (method, path), roles in ROUTES.items() if table(roles)]


@pytest.fixture
def api(monkeypatch):
    state = SimpleNamespace(database_calls=[], storage_calls=[])

    def supabase_auth(request):
        assert str(request.url) == "https://guards.supabase.invalid/auth/v1/user"
        token = request.headers["authorization"].removeprefix("Bearer ")
        status, body = SESSIONS[token]
        return httpx.Response(status, json=body)

    def database(request):
        # The guard let the request through. Fail it here so nothing else runs.
        state.database_calls.append(str(request.url))
        return httpx.Response(500, json={"code": "XX000"})

    class Storage:
        async def put(self, *args):
            state.storage_calls.append("put")
            raise RuntimeError("storage reached")

        async def delete(self, *args):
            state.storage_calls.append("delete")

    monkeypatch.setattr(auth, "AsyncClient", functools.partial(httpx.AsyncClient, transport=httpx.MockTransport(supabase_auth)))
    for module in REPOSITORIES:
        monkeypatch.setattr(module, "AsyncClient", functools.partial(httpx.AsyncClient, transport=httpx.MockTransport(database)))
    env = SimpleNamespace(
        SUPABASE_URL="https://guards.supabase.invalid",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_guards",
        SUPABASE_SECRET_KEY="sb_secret_guards",
        EXAM_DOCUMENTS_BUCKET=Storage(),
    )

    async def with_env(scope, receive, send):
        scope["env"] = env
        await app(scope, receive, send)

    previous = app.dependency_overrides.copy()
    app.dependency_overrides.clear()
    try:
        with TestClient(with_env) as client:
            def call(route, token=None, header=None):
                path, options = REQUESTS[route]
                options = dict(options)
                headers = dict(options.pop("headers", {}))
                if token is not None:
                    headers["Authorization"] = f"Bearer {token}"
                if header is not None:
                    headers["Authorization"] = header
                return client.request(route[0], path, headers=headers, **options)
            state.call = call
            yield state
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


def test_every_route_is_in_the_guard_matrix():
    assert api_routes() == set(ROUTES) | PUBLIC | WORKER
    assert set(REQUESTS) == set(ROUTES)


def test_health_is_public(api):
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200


@pytest.mark.parametrize("route", sorted(ROUTES))
@pytest.mark.parametrize("token,header", [
    (None, None), (None, "Basic dXNlcjpwYXNz"), (None, "Bearer "), ("expired", None), ("forged", None), ("banned", None),
])
def test_unauthenticated_requests_get_401_before_any_data_access(api, route, token, header):
    response = api.call(route, token=token, header=header)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert api.database_calls == []
    assert api.storage_calls == []


@pytest.mark.parametrize("route", sorted(guarded(lambda roles: roles is not ANY)))
@pytest.mark.parametrize("session", ["student", "instructor", "admin", "ta", "no-role", "self-promoted"])
def test_account_role_guards(api, route, session):
    allowed = ROUTES[route]
    # No role counts as student; a role in user_metadata is ignored.
    role = "student" if session in ("no-role", "self-promoted") else session
    response = api.call(route, token=session)
    if role in allowed:
        assert response.status_code == 503  # reached the (failing) database
        assert len(api.database_calls) == (0 if route in NO_DATABASE_YET else 1)
    else:
        assert response.status_code == 403
        assert response.json() == {"detail": "Insufficient role"}
        assert api.database_calls == []
    assert api.storage_calls == []


@pytest.mark.parametrize("route", sorted(guarded(lambda roles: roles is ANY)))
@pytest.mark.parametrize("session", ["student", "instructor", "admin", "ta", "no-role"])
def test_course_role_routes_defer_to_the_database_check(api, route, session):
    # These routes have no account-role guard: the SQL function decides by
    # course role. Every signed-in account must reach that check, and no
    # account may reach storage before it.
    response = api.call(route, token=session)
    assert response.status_code == 503
    assert len(api.database_calls) == 1
    assert api.storage_calls == []


@pytest.mark.parametrize("method,path", [
    ("POST", "/UploadStudentList"), ("PUT", "/UpdateStudentList"), ("PUT", "/exams/1/settings"),
])
@pytest.mark.parametrize("content", [b"{not json", b"x" * (4 * 1024 * 1024)], ids=["bad-json", "4MiB"])
def test_write_routes_check_the_token_before_reading_the_body(method, path, content):
    with TestClient(app) as client:
        response = client.request(method, path, content=content, headers={"Content-Type": "application/json"})
    assert response.status_code == 401
