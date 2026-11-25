from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import Field, ValidationError

from controllers.submissions import bigint
from core.auth import CurrentUser, require_account_role
from repositories.double_grading import DoubleGradingRepository, double_grading_repository
from schemas.double_grading import Decimal, DoubleGrading, Id, Ms
from schemas.grade_export import Strict
from schemas.submissions import ID_PATTERN, UUID_PATTERN
from services.double_grading import checked

router = APIRouter()
Uid = Annotated[str, Field(pattern=UUID_PATTERN)]

class Pair(Strict):
    submission_id: Id
    student: str
    grader_a: Uid
    grader_b: Uid
    gap: Decimal

class Citation(Strict):
    suggestion_id: Id
    criterion_id: Id
    segment_id: Id
    start_ms: Ms
    text: str

class Review(Strict):
    exam_id: Id
    pairs: list[Pair]
    detail: DoubleGrading | None
    citations: list[Citation]

@router.get("/GradingDisagreements", response_model=Review)
async def disagreements(exam_id: Annotated[str, Query(pattern=ID_PATTERN)], response: Response,
        user: Annotated[CurrentUser, Depends(require_account_role("instructor"))],
        repo: Annotated[DoubleGradingRepository, Depends(double_grading_repository)],
        submission_id: Annotated[str | None, Query(pattern=ID_PATTERN)] = None):
    exam = bigint(exam_id, "Exam ID")
    sub = bigint(submission_id, "Submission ID") if submission_id else None
    raw = await repo.disagreements(user.id, exam, sub)
    invalid = HTTPException(503, "Unexpected completed-pair response")
    try:
        result = Review.model_validate(raw)
    except ValidationError:
        raise invalid from None
    if result.exam_id != exam or (result.detail is None) != (sub is None):
        raise invalid
    if sub is None:
        if result.citations:
            raise invalid
    else:
        detail = checked(raw["detail"], user.id, sub)
        if detail.exam_id != exam or not detail.complete or any(g.hidden or not g.finished for g in detail.graders):
            raise invalid
        ids = {grader.grader_id for grader in detail.graders}
        current_pairs = [pair for pair in result.pairs if pair.submission_id == sub]
        offered = {(score.ai_suggestion_id, score.criterion_id) for grader in detail.graders for score in grader.scores or []}
        if (not current_pairs or any(p.grader_a == p.grader_b or not {p.grader_a, p.grader_b} <= ids for p in current_pairs)
                or any((citation.suggestion_id, citation.criterion_id) not in offered for citation in result.citations)):
            raise invalid
    response.headers["Cache-Control"] = "no-store"
    return result
