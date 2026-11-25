"""Grader-only workspace reads: rubric, the caller's own saved scores and AI suggestions (task 12.3). No writes."""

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
from schemas.submission_workspace import AiSuggestion, MyScore, SubmissionWorkspace, SuggestionVerdict, WorkspaceRubric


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


DECISIONS = ("accepted", "overridden", "annotated")


def my_scores(rows, rubric: WorkspaceRubric) -> list[MyScore]:
    maximum = {criterion.criterion_id: Decimal(criterion.max_points) for criterion in rubric.criteria}
    if not isinstance(rows, list) or len(rows) > len(maximum):
        raise unexpected()
    scores, seen = [], set()
    try:
        for row in rows:
            criterion_id = identifier(row["criterion_id"])
            value = points(row["points"])
            if criterion_id not in maximum or criterion_id in seen or Decimal(value) > maximum[criterion_id] or row["decision"] not in DECISIONS:
                raise unexpected()
            seen.add(criterion_id)
            suggestion = None if row["ai_suggestion_id"] is None else identifier(row["ai_suggestion_id"])
            scores.append(MyScore(criterion_id=criterion_id, points=value, decision=row["decision"], comment=row["comment"],
                ai_suggestion_id=suggestion, updated_at=row["updated_at"]))
        return scores
    except (KeyError, TypeError, ValidationError):
        raise unexpected() from None


def cited_segments(citations) -> dict[str, list[str]]:
    """ai_suggestion_citations rows as suggestion ID -> segment IDs."""
    if not isinstance(citations, list):
        raise unexpected()
    cited: dict[str, list[str]] = {}
    try:
        for citation in citations:
            cited.setdefault(identifier(citation["suggestion_id"]), []).append(identifier(citation["segment_id"]))
    except (KeyError, TypeError, ValidationError):
        raise unexpected() from None
    return cited


def segment_ids(rows) -> set[str]:
    if not isinstance(rows, list):
        raise unexpected()
    try:
        return {identifier(row["id"]) for row in rows}
    except (KeyError, TypeError, ValidationError):
        raise unexpected() from None


def suggestions(rows, cited: dict[str, list[str]], student: set[str], rubric: WorkspaceRubric) -> tuple[list[AiSuggestion], list[SuggestionVerdict]]:
    """Keep the newest supported suggestion per criterion (rows arrive newest first)."""
    maximum = {criterion.criterion_id: Decimal(criterion.max_points) for criterion in rubric.criteria}
    if not isinstance(rows, list):
        raise unexpected()
    newest: dict[str, AiSuggestion] = {}
    verdicts = []
    seen: set[str] = set()
    try:
        for row in rows:
            criterion_id = identifier(row["criterion_id"])
            if criterion_id not in maximum or criterion_id in seen:
                continue  # an older suggestion, or a criterion no longer in the rubric
            seen.add(criterion_id)  # the newest row decides, so a re-grade never lets an older score show through
            if row["status"] != "supported":
                verdicts.append(SuggestionVerdict(criterion_id=criterion_id, status=row["status"]))
                continue
            if not set(cited.get(identifier(row["id"]), [])) <= student:
                verdicts.append(SuggestionVerdict(criterion_id=criterion_id, status="unsupported"))
                continue  # a speaker swap since grading made a cited line the examiner's: the checker would reject it now
            value = points(row["suggested_points"])
            if Decimal(value) > maximum[criterion_id]:
                verdicts.append(SuggestionVerdict(criterion_id=criterion_id, status="failed"))
                continue  # never offer a score the grader could not save
            newest[criterion_id] = AiSuggestion(suggestion_id=identifier(row["id"]), criterion_id=criterion_id,
                suggested_points=value, rationale=row["rationale"],
                segment_ids=sorted(cited.get(identifier(row["id"]), []), key=int))
        order = [criterion.criterion_id for criterion in rubric.criteria]
        return sorted(newest.values(), key=lambda item: order.index(item.criterion_id)), verdicts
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
        rubric = rubric_snapshot(await self.repository.read_rubric(submission.exam_id))
        scores = my_scores(await self.repository.read_my_scores(submission_id, user.id), rubric)
        rows = await self.repository.read_suggestions(submission_id)
        cited = cited_segments(await self.repository.read_citations(submission_id))
        wanted = sorted({segment for segments in cited.values() for segment in segments}, key=int)
        student = segment_ids(await self.repository.read_student_segments(submission_id, wanted)) if wanted else set()
        offered, verdicts = suggestions(rows, cited, student, rubric)
        return SubmissionWorkspace(submission_id=submission_id, exam_id=submission.exam_id, exam_title=title,
            status=submission.status, error_message=submission.error_message, rubric=rubric,
            my_scores=scores, ai_suggestions=offered, suggestion_verdicts=verdicts)


def submission_workspace_service(
    submissions: Annotated[SubmissionsRepository, Depends(submissions_repository)],
    repository: Annotated[SubmissionWorkspaceRepository, Depends(submission_workspace_repository)],
) -> SubmissionWorkspaceService:
    return SubmissionWorkspaceService(submissions, repository)
