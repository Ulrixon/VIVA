import asyncio
import json
from datetime import datetime, timezone

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import app
from core.auth import CurrentUser, current_user
from core.errors import CodedHTTPException
from storage.submission_objects import SubmissionObject
from storage.upload_token import sign_upload_token
from test_upload_url import STUDENT, OTHER, FakeRepository, api, make_repository, use  # noqa: F401

SECRET = "synthetic-token-secret-0123456789"
KEY_ID = "00000000-0000-4000-8000-000000000001"
STAMP = "2026-11-11T12:00:00+00:00"
STORED = {"submission_id": "1187", "student_id": STUDENT, "exam_id": "42", "status": "uploaded", "uploaded_at": STAMP, "replay": False}
VIDEO = SubmissionObject(1000, "video/webm", '"video-etag"', b"\x1aE\xdf\xa3" + b"x" * 28)
REPORT = SubmissionObject(500, "application/pdf", '"report-etag"', b"%PDF-1.7\n" + b"x" * 23)


def token(kind="video", **changes):
    suffix = "pdf" if kind == "report" else "webm"
    claims = {"sub": STUDENT, "exam": 42, "kind": kind, "type": "application/pdf" if kind == "report" else "video/webm",
              "size": 500 if kind == "report" else 1000, "key": f"uploads/42/{STUDENT}/{KEY_ID}.{suffix}", "exp": 4102444800}
    return sign_upload_token(claims | changes, SECRET)


PAIR = {"videoUploadId": token(), "reportUploadId": token("report")}


class FinalizingRepository(FakeRepository):
    async def question_exists(self, exam_id, question_id):
        return exam_id == 42 and question_id in {"71", "72"}

    def __init__(self, video=VIDEO, report=REPORT, replay=None, copy_failure=None, final_problem=None, result=STORED, **settings):
        super().__init__(**settings)
        self.video, self.report, self.stored = video, report, replay
        self.copy_failure, self.final_problem, self.result = copy_failure, final_problem, result
        self.inspections, self.copies, self.links, self.final_objects, self.cleanups = [], [], [], {}, []

    async def inspect_submission_object(self, bucket, key, now):
        self.inspections.append((bucket, key))
        if key.startswith("submissions/"):
            return self.final_problem or self.final_objects[key]
        return self.report if key.endswith(".pdf") else self.video

    async def copy_submission_object(self, bucket, source, target, info, now):
        self.copies.append((bucket, source, target, info.etag))
        if self.copy_failure and (self.copy_failure == "video" or source.endswith(".pdf")):
            raise CodedHTTPException(503, "Upload storage is unavailable", "storage_unavailable")
        self.final_objects[target] = info

    async def finalize_submission(self, actor, exam, video, report, video_final=None, report_final=None, *, question_videos=None):
        self.question_videos = question_videos
        self.links.append((actor, exam, video, report, video_final, report_final))
        if video_final is None:
            return self.stored
        if isinstance(self.result, Exception):
            raise self.result
        self.stored = self.result
        return self.result

    async def cleanup_submission_objects(self, targets):
        self.cleanups.append(targets)


def question_grant(client, question):
    issued = client.post("/UploadUrl", json={"examId": 42, "kind": "video", "finalization": "atomic",
                         "questionId": question, "sizeBytes": VIDEO.size, "contentType": VIDEO.content_type})
    assert issued.status_code == 200, issued.text
    grant = issued.json()
    assert grant["requiredHeaders"]["If-None-Match"] == "*"
    assert "if-none-match" in grant["uploadUrl"] and f"/question-videos/42/{STUDENT}/{question}/" in grant["uploadUrl"]
    checked = client.post("/VerifyUpload", json={"uploadId": grant["uploadId"]})
    assert checked.status_code == 200, checked.text
    return grant["uploadId"], checked.json()["questionReceipt"]


def test_question_videos_verify_then_commit_one_report_and_return_all_question_ids(api):
    client, _ = api
    repo = use(FinalizingRepository())
    first, proof1 = question_grant(client, "71")
    second, proof2 = question_grant(client, "72")
    assert first != second and proof1 != proof2 and not repo.links
    body = {"questionReceipts": [proof1, proof2], "reportUploadId": PAIR["reportUploadId"]}
    response = client.post("/SubmitQuestionExam", json=body)
    assert response.status_code == 200, response.text
    assert response.json()["questionIds"] == ["71", "72"]
    assert [c["question_id"] for c in repo.question_videos] == ["71", "72"]
    assert repo.links[-1][-2].endswith("/answers.mp4")
    assert len(repo.copies) == 1 and repo.copies[0][1].endswith(".pdf")
    repo.stored = STORED | {"replay": True}
    assert client.post("/SubmitQuestionExam", json=body).json()["replay"] is True
    assert len(repo.copies) == 1


def test_question_raw_tokens_duplicates_and_cross_account_proofs_cannot_finalize(api):
    client, _ = api
    repo = use(FinalizingRepository())
    raw, proof = question_grant(client, "71")
    body = {"questionReceipts": [raw], "reportUploadId": PAIR["reportUploadId"]}
    assert client.post("/SubmitQuestionExam", json=body).status_code == 422
    assert client.post("/SubmitQuestionExam", json=body | {"questionReceipts": [proof, proof]}).status_code == 400
    assert client.post("/SubmitQuestionExam", json=body | {"reportUploadId": token("report", sub=OTHER)}).status_code == 403
    assert client.post("/CompleteUpload", json={"uploadId": raw}).status_code == 400
    assert client.post("/SubmitExam", json=PAIR | {"videoUploadId": raw}).status_code == 400
    assert not repo.links and not repo.copies


def test_unknown_question_is_rejected_before_a_storage_grant(api):
    client, _ = api
    use(FinalizingRepository())
    reply = client.post("/UploadUrl", json={"examId": 42, "kind": "video", "finalization": "atomic", "questionId": "99",
                                         "contentType": "video/webm", "sizeBytes": 99})
    assert reply.status_code == 409 and reply.json()["code"] == "question_set_changed"


def test_question_set_rejects_wrong_exam_and_total_size_before_copying(api):
    client, _ = api
    repo = use(FinalizingRepository())
    def proof(q, exam=42):
        return token(exam=exam, question=q, verified=True, size=400*1024*1024,
                     key=f"question-videos/{exam}/{STUDENT}/{q}/{KEY_ID}.webm")
    def submit(proofs):
        return client.post("/SubmitQuestionExam", json={"questionReceipts": proofs, "reportUploadId": PAIR["reportUploadId"]})
    assert submit([proof("71", 41)]).status_code == 400
    assert submit([proof("71"), proof("72")]).status_code == 413
    assert not repo.links and not repo.copies


def test_verify_video_and_report_never_create_a_submission(api):
    client, _ = api
    repo = use(FinalizingRepository())
    for kind, expected in (("video", VIDEO), ("report", REPORT)):
        upload_id = token(kind)
        assert len(upload_id) > 128
        response = client.post("/VerifyUpload", json={"uploadId": upload_id})
        assert response.status_code == 200, response.text
        result = response.json()
        assert result == {"uploadId": upload_id, "kind": kind, "status": "verified", "sizeBytes": expected.size,
                          "contentType": expected.content_type, "verifiedAt": result["verifiedAt"]}
        assert "submissionId" not in result
        assert response.headers["cache-control"] == "no-store"
    assert repo.copies == repo.links == []


@pytest.mark.parametrize("object_info,code", [
    (None, "object_missing"),
    (SubmissionObject(999, "video/webm", '"e"', VIDEO.prefix), "object_size_mismatch"),
    (SubmissionObject(1000, "video/mp4", '"e"', VIDEO.prefix), "object_type_mismatch"),
    (SubmissionObject(1000, "video/webm", '"e"', b"not video"), "object_content_invalid"),
])
def test_verify_rejects_storage_problems_without_linking(api, object_info, code):
    client, _ = api
    repo = use(FinalizingRepository(video=object_info))
    response = client.post("/VerifyUpload", json={"uploadId": token()})
    assert (response.status_code, response.json()["code"]) == (422, code)
    assert repo.links == repo.copies == []


def test_submit_links_both_unique_final_copies_only_after_every_verification(api):
    client, _ = api
    repo = use(FinalizingRepository())
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 200, response.text
    assert response.json() == {"submissionId": "1187", "examId": "42", "studentId": STUDENT,
                               "status": "uploaded", "submittedAt": "2026-11-11T12:00:00Z", **PAIR, "replay": False}
    assert response.headers["cache-control"] == "no-store"
    assert len(repo.inspections) == 4 and len(repo.links) == 2 and len(repo.copies) == 2
    first, final = repo.links
    assert first[-2:] == (None, None)
    assert final[:2] == (STUDENT, 42)
    assert final[-2].startswith(f"submissions/42/{STUDENT}/") and final[-2].endswith("/video.webm")
    assert final[-1].startswith(f"submissions/42/{STUDENT}/") and final[-1].endswith("/report.pdf")
    assert all(target != source for _, source, target, _ in repo.copies)
    assert [entry[3] for entry in repo.copies] == ['"video-etag"', '"report-etag"']


def test_replay_returns_canonical_saved_receipt_before_copy_or_deadline_recheck(api):
    client, _ = api
    repo = use(FinalizingRepository(replay=STORED | {"status": "ready_for_grading", "replay": True}))
    repo.facts = repo.facts | {"closed": True}
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 200, response.text
    assert response.json()["submissionId"] == "1187" and response.json()["replay"] is True
    assert response.json()["status"] == "ready_for_grading"
    assert len(repo.links) == 1 and repo.inspections == repo.copies == []


def test_retry_after_lost_response_does_not_copy_or_link_a_second_submission(api):
    client, _ = api
    repo = use(FinalizingRepository())
    assert client.post("/SubmitExam", json=PAIR).status_code == 200
    repo.stored = STORED | {"replay": True}
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 200 and response.json()["replay"] is True
    assert len(repo.copies) == 2 and len(repo.links) == 3


@pytest.mark.parametrize("problem", ["missing", "bad-type", "bad-magic"])
def test_report_failure_prevents_any_final_copy_or_link(api, problem):
    client, _ = api
    report = None if problem == "missing" else SubmissionObject(500, "text/plain" if problem == "bad-type" else "application/pdf", '"e"', b"bad PDF")
    repo = use(FinalizingRepository(report=report))
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 422
    assert len(repo.links) == 1 and repo.links[0][-2:] == (None, None)
    assert repo.copies == []


@pytest.mark.parametrize("which", ["video", "report"])
def test_copy_failure_never_calls_the_mutating_rpc(api, which):
    client, _ = api
    repo = use(FinalizingRepository(copy_failure=which))
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 503
    assert len(repo.links) == 1 and repo.stored is None
    assert len(repo.cleanups) == 1


def test_final_copy_is_reverified_before_atomic_link(api):
    client, _ = api
    repo = use(FinalizingRepository(final_problem=SubmissionObject(1, "video/webm", '"e"', VIDEO.prefix)))
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 422 and len(repo.links) == 1
    assert len(repo.cleanups) == 1


def test_ambiguous_database_failure_never_deletes_possibly_committed_files(api):
    client, _ = api
    repo = use(FinalizingRepository(result=HTTPException(503, "Submission confirmation is unavailable")))
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 503 and len(repo.copies) == 2
    assert repo.cleanups == []


def test_confirmed_database_refusal_discards_only_the_new_unlinked_final_copies(api):
    client, _ = api
    repo = use(FinalizingRepository(result=CodedHTTPException(403, "Exam closed", "exam_closed")))
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 403 and len(repo.cleanups) == 1
    assert all(key.startswith(f"submissions/42/{STUDENT}/") for _, key in repo.cleanups[0])


def test_losing_concurrent_attempt_discards_its_unique_copies_after_canonical_confirmation(api):
    client, _ = api
    repo = use(FinalizingRepository(result=STORED | {"replay": True}))
    response = client.post("/SubmitExam", json=PAIR)
    assert response.status_code == 200 and response.json()["replay"] is True
    assert len(repo.cleanups) == 1


@pytest.mark.parametrize("upload_id,status,code", [
    ("forged", 404, "upload_not_found"), (token(exp=1), 410, "upload_expired"),
    (token(sub=OTHER), 403, "not_owner"), (token(size=True), 404, "upload_not_found"),
    (token(exam=True), 404, "upload_not_found"), (token(key="uploads/other/file.webm"), 404, "upload_not_found"),
])
def test_token_problems_stop_before_database_or_storage(api, upload_id, status, code):
    client, _ = api
    repo = use(FinalizingRepository())
    for path, body in (("/VerifyUpload", {"uploadId": upload_id}), ("/SubmitExam", PAIR | {"videoUploadId": upload_id})):
        response = client.post(path, json=body)
        assert (response.status_code, response.json()["code"]) == (status, code)
    assert repo.links == repo.inspections == repo.copies == []


@pytest.mark.parametrize("changes", [
    {"reportUploadId": token("report", sub=OTHER)}, {"reportUploadId": token()},
    {"reportUploadId": token("report", exam=43, key=f"uploads/43/{STUDENT}/{KEY_ID}.pdf")},
])
def test_finalization_needs_owned_video_and_pdf_of_same_exam(api, changes):
    client, _ = api
    repo = use(FinalizingRepository())
    response = client.post("/SubmitExam", json=PAIR | changes)
    assert response.status_code in (400, 403)
    assert repo.links == repo.inspections == repo.copies == []


def test_no_required_report_means_no_submission(api):
    client, _ = api
    repo = use(FinalizingRepository())
    assert client.post("/SubmitExam", json={"videoUploadId": token()}).status_code == 400
    assert repo.links == []


@pytest.mark.parametrize("path", ["/VerifyUpload", "/SubmitExam"])
def test_real_auth_and_student_role_guard_apply_before_body(path, api):
    client, _ = api
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, "instructor")
    assert client.post(path, content=b"bad").status_code == 403


@pytest.mark.parametrize("wrong", [STORED | {"student_id": OTHER}, STORED | {"exam_id": "99"}, STORED | {"submission_id": 0}, STORED | {"uploaded_at": "bad"}])
def test_unverified_confirmation_is_not_reported_success(api, wrong):
    client, _ = api
    repo = use(FinalizingRepository(result=wrong))
    assert client.post("/SubmitExam", json=PAIR).status_code == 503


def test_repository_posts_lookup_and_atomic_finalization_rpc(monkeypatch):
    seen = []
    def handler(request):
        seen.append((str(request.url), json.loads(request.content)))
        return httpx.Response(200, json=STORED if len(seen) > 1 else {"found": False})
    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.finalize_submission(STUDENT, 42, "video", "report")) is None
    assert asyncio.run(repo.finalize_submission(STUDENT, 42, "video", "report", "final-video", "final-report")) == STORED
    assert seen[0][0] == "https://db.example/rest/v1/rpc/viva_submit_exam"
    assert seen[0][1]["p_video_final_key"] is None and seen[1][1]["p_report_final_key"] == "final-report"


@pytest.mark.parametrize("response,status", [
    (httpx.Response(409, json={"code": "PT409", "message": "submission_upload_conflict"}), 409),
    (httpx.Response(200, text="not json secret"), 503),
    (httpx.Response(500, json={"message": "secret"}), 503),
    (httpx.Response(200, json=[1]), 503),
])
def test_repository_maps_only_fixed_confirmation_errors(monkeypatch, response, status):
    repo = make_repository(monkeypatch, lambda r: response)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.finalize_submission(STUDENT, 42, "video", "report"))
    assert caught.value.status_code == status and "secret" not in str(caught.value.detail)


def test_cleanup_uses_native_bindings_and_never_deletes_staged_or_unknown_bucket_keys(monkeypatch):
    class Bucket:
        def __init__(self):
            self.deleted = []
        async def delete(self, key):
            self.deleted.append(key)
    videos, reports = Bucket(), Bucket()
    repo = make_repository(monkeypatch, lambda r: pytest.fail("Cleanup must not use HTTP"),
                           RECORDINGS_BUCKET=videos, EXAM_DOCUMENTS_BUCKET=reports)
    asyncio.run(repo.cleanup_submission_objects([
        ("viva-dev-recordings", "submissions/42/own/video.webm"),
        ("viva-dev-reports", "submissions/42/own/report.pdf"),
        ("viva-dev-recordings", "uploads/42/legacy.webm"),
        ("unknown", "submissions/42/unrelated.webm"),
    ]))
    assert videos.deleted == ["submissions/42/own/video.webm"]
    assert reports.deleted == ["submissions/42/own/report.pdf"]
