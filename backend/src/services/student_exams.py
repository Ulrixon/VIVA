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
from schemas.student_exams import StudentExamContent, StudentExamList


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
