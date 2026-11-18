"""Student exam list: call the SQL query and validate its reply.

The SQL function decides which exams are visible (published, actively
rostered, enrolled as a student). This layer only refuses a reply that is
malformed or belongs to another account.
"""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.student_exams import StudentExamsRepository, student_exams_repository
from repositories.uploads import UploadsRepository, uploads_repository
from schemas.student_exams import StudentExamContent, StudentExamDetail, StudentExamList


class StudentExamsService:
    def __init__(self, repository: StudentExamsRepository):
        self.repository = repository

    async def list_exams(self, user: CurrentUser) -> StudentExamList:
        unexpected = HTTPException(503, "Unexpected exam service response")
        try:
            result = StudentExamList.model_validate(await self.repository.list_for_student(user.id))
        except ValidationError:
            raise unexpected from None
        exam_ids = [item.exam_id for item in result.exams]
        submission_ids = [item.submission.submission_id for item in result.exams if item.submission]
        if (
            result.student_id != user.id
            or len(set(exam_ids)) != len(exam_ids)
            or len(set(submission_ids)) != len(submission_ids)
        ):
            raise unexpected
        return result

    async def read_exam(self, user: CurrentUser, exam_id: str) -> StudentExamContent:
        unexpected = HTTPException(503, "Unexpected exam service response")
        try:
            result = StudentExamContent.model_validate(await self.repository.read_for_student(user.id, exam_id))
        except ValidationError:
            raise unexpected from None
        numbers = [question.question_number for question in result.questions]
        if result.exam_id != exam_id or numbers != sorted(set(numbers)):
            raise unexpected
        return result


def student_exams_service(
    repository: Annotated[StudentExamsRepository, Depends(student_exams_repository)],
) -> StudentExamsService:
    return StudentExamsService(repository)


def _eligible(facts: dict) -> None:
    names = ("exam_found", "course_student", "rostered", "published", "closed", "has_submission", "allow_multiple_attempts")
    if not isinstance(facts, dict) or type(facts.get("exam_found")) is not bool:
        raise HTTPException(503, "Unexpected exam service response")
    if not facts["exam_found"]:
        raise HTTPException(404, "Exam not found")
    if any(type(facts.get(name)) is not bool for name in names):
        raise HTTPException(503, "Unexpected exam service response")
    if not all(facts[name] for name in ("course_student", "rostered", "published")):
        raise HTTPException(403, "This exam is not available to your student account")


def _id(value) -> str:
    if type(value) is int and 0 < value <= 2**63 - 1:
        return str(value)
    if isinstance(value, str) and value.isascii() and value.isdecimal() and not value.startswith("0") and 0 < int(value) <= 2**63 - 1:
        return value
    raise ValueError("Invalid database ID")


class StudentExamDetailsService:
    def __init__(self, repository: StudentExamsRepository, uploads: UploadsRepository):
        self.repository = repository
        self.uploads = uploads

    async def load(self, user: CurrentUser, exam_id: int) -> StudentExamDetail:
        _eligible(await self.uploads.eligibility(user.id, exam_id))
        rows = await self.repository.load_detail_rows(user.id, exam_id)
        # Recheck after the bounded reads so ordinary enrollment/publication
        # changes cannot revive an earlier authorized snapshot.
        facts = await self.uploads.eligibility(user.id, exam_id)
        _eligible(facts)
        unavailable = HTTPException(503, "Exam content is unavailable. Reload the exam.")
        try:
            if len(rows["exam"]) != 1 or len(rows["submission"]) > 1:
                raise ValueError
            exam = rows["exam"][0]
            if _id(exam["id"]) != str(exam_id) or exam["is_published"] is not True or exam["allow_multiple_attempts"] is not facts["allow_multiple_attempts"]:
                raise ValueError
            questions = sorted(rows["questions"], key=lambda item: (item["question_number"], int(_id(item["id"]))))
            if any(_id(item["exam_id"]) != str(exam_id) or type(item["question_number"]) is not int or item["question_number"] < 1 for item in questions):
                raise ValueError
            if len({_id(item["id"]) for item in questions}) != len(questions) or len({item["question_number"] for item in questions}) != len(questions):
                raise ValueError
            saved = rows["submission"][0] if rows["submission"] else None
            if saved and (saved["student_id"] != user.id or _id(saved["exam_id"]) != str(exam_id) or
                          (saved["report_r2_key"] is not None and (not isinstance(saved["report_r2_key"], str) or not saved["report_r2_key"]))):
                raise ValueError
            if not questions and not saved:
                raise ValueError
            if exam["instructions"] is not None and not isinstance(exam["instructions"], str):
                raise ValueError
            return StudentExamDetail.model_validate({
                "student_id": user.id, "exam_id": str(exam_id), "course_id": _id(exam["course_id"]), "title": exam["title"],
                "due_at": exam["due_at"], "instructions": exam["instructions"] or "",
                "allow_multiple_attempts": facts["allow_multiple_attempts"],
                "can_submit": bool(questions) and not facts["closed"] and (not facts["has_submission"] or facts["allow_multiple_attempts"]),
                "questions": [{"question_id": _id(item["id"]), "prompt": item["prompt"]} for item in questions],
                "submission": {"submission_id": _id(saved["id"]), "status": saved["status"], "submitted_at": saved["uploaded_at"],
                               "has_report": saved["report_r2_key"] is not None} if saved else None,
            })
        except (ValidationError, ValueError, TypeError, KeyError):
            raise unavailable from None


def student_exam_details_service(
    repository: Annotated[StudentExamsRepository, Depends(student_exams_repository)],
    uploads: Annotated[UploadsRepository, Depends(uploads_repository)],
) -> StudentExamDetailsService:
    return StudentExamDetailsService(repository, uploads)
