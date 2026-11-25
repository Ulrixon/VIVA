from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import Field, StrictBool

from controllers.body import read_body
from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from repositories.summary_review import review
from schemas.exams import Id
from schemas.grade_export import Strict
from schemas.submissions import ID_PATTERN

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Text = Annotated[str, Field(max_length=4000)]

class Draft(Strict):
    id: Id
    text: Text

class Review(Strict):
    submission_id: Id
    saved_comment: str | None
    draft: Draft | None
    locked: StrictBool
    decision: Literal["Accepted", "Accepted with edits", "Discarded"] | None

class Decision(Strict):
    submission_id: Id
    draft_id: Id
    action: Literal["accept", "discard"]
    text: Text | None
    expected_comment: str | None

@router.get("/SummaryReview", response_model=Review)
async def read_summary(submission_id: Annotated[str, Query(pattern=ID_PATTERN)], user: User, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await review(request, user.id, p_submission_id=bigint(submission_id, "Submission ID"))

@router.post("/SummaryReview", response_model=Review)
async def decide_summary(user: User, request: Request, response: Response):
    body = await read_body(request, Decision)
    response.headers["Cache-Control"] = "no-store"
    return await review(request, user.id, p_submission_id=body.submission_id, p_draft_id=body.draft_id,
        p_action=body.action, p_text=body.text, p_expected_comment=body.expected_comment)
