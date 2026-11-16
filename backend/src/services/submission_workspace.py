"""Grader-only workspace reads; no scores, speaker swaps, or other writes."""

import re
from decimal import Decimal, InvalidOperation
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.submissions import SubmissionsRepository, submissions_repository
from repositories.submission_workspace import SubmissionWorkspaceRepository, submission_workspace_repository
from schemas.exams import CriterionOut
from schemas.submissions import SubmissionRecord
from schemas.submission_workspace import SubmissionWorkspace, WorkspaceRubric


def unexpected() -> HTTPException:
    return HTTPException(503, "Unexpected submission workspace response")


def identifier(value) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise unexpected()
    text = str(value)
    if not re.fullmatch(r"[1-9][0-9]{0,18}", text) or int(text) > 9223372036854775807:
        raise unexpected()
    return text


def points(value, positive=False) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise unexpected()
    try:
        number = Decimal(str(value))
        if not number.is_finite() or number < 0 or number > Decimal("999.99") or number != number.quantize(Decimal("0.01")) or (positive and number == 0):
            raise unexpected()
        return f"{number:.2f}"
    except (InvalidOperation, ValueError):
        raise unexpected() from None


def rubric_snapshot(rows) -> WorkspaceRubric:
    if not isinstance(rows, list) or len(rows) > 20:
        raise unexpected()
    criteria = []
    criterion_ids, level_ids = set(), set()
    total = Decimal(0)
    try:
        for position, row in enumerate(rows, 1):
            if not isinstance(row, dict) or type(row.get("position")) is not int or row["position"] != position:
                raise unexpected()
            criterion_id = identifier(row["id"])
            maximum = points(row["max_points"], positive=True)
            if criterion_id in criterion_ids or not isinstance(row.get("rubric_levels"), list) or not 1 <= len(row["rubric_levels"]) <= 10:
                raise unexpected()
            criterion_ids.add(criterion_id)
            levels = []
            for level in row["rubric_levels"]:
                level_id, value = identifier(level["id"]), points(level["points"])
                if level_id in level_ids or Decimal(value) > Decimal(maximum):
                    raise unexpected()
                level_ids.add(level_id)
                levels.append({"level_id": level_id, "label": level["label"], "points": value, "description": level["description"]})
            criteria.append(CriterionOut.model_validate({"criterion_id": criterion_id, "position": position,
                "name": row["name"], "description": row["description"], "max_points": maximum, "levels": levels}))
            total += Decimal(maximum)
        return WorkspaceRubric(total_points=f"{total:.2f}", criteria=criteria)
    except (KeyError, TypeError, ValidationError):
        raise unexpected() from None


class SubmissionWorkspaceService:
    def __init__(self, submissions: SubmissionsRepository, repository: SubmissionWorkspaceRepository):
        self.submissions = submissions
        self.repository = repository

    async def read(self, user: CurrentUser, submission_id: str) -> SubmissionWorkspace:
        # The reviewed SQL checks active account, course/roster and submission
        # access first. Its owning-student permission is deliberately narrowed
        # below before any rubric data is read.
        try:
            submission = SubmissionRecord.model_validate(await self.submissions.read(user.id, submission_id))
        except ValidationError:
            raise unexpected() from None
        if submission.submission_id != submission_id:
            raise unexpected()
        exams = await self.repository.read_exam(submission.exam_id)
        try:
            if not isinstance(exams, list) or len(exams) != 1 or identifier(exams[0]["id"]) != submission.exam_id:
                raise unexpected()
            exam = exams[0]
            course_id = identifier(exam["course_id"])
            title = exam["title"]
            if not isinstance(title, str) or not title.strip():
                raise unexpected()
        except (KeyError, TypeError):
            raise unexpected() from None
        await self.repository.require_staff(user.id, submission.exam_id, course_id)
        rubric_rows = await self.repository.read_rubric(submission.exam_id)
        return SubmissionWorkspace(submission_id=submission_id, exam_id=submission.exam_id, exam_title=title,
            status=submission.status, error_message=submission.error_message, rubric=rubric_snapshot(rubric_rows))


def submission_workspace_service(
    submissions: Annotated[SubmissionsRepository, Depends(submissions_repository)],
    repository: Annotated[SubmissionWorkspaceRepository, Depends(submission_workspace_repository)],
) -> SubmissionWorkspaceService:
    return SubmissionWorkspaceService(submissions, repository)
