"""Score save: call the SQL function viva_score_submit and check its reply."""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.scores import ScoresRepository, scores_repository
from schemas.scores import Score, ScoreRequest


class ScoresService:
    def __init__(self, repository: ScoresRepository):
        self.repository = repository

    async def submit(self, user: CurrentUser, body: ScoreRequest) -> Score:
        # abs: "-0" passes ge=0, but the database saves and returns 0.00.
        points = f"{abs(body.points):.2f}"  # NUMERIC(5,2) as text, no float rounding
        # Sent only when given, so saves without intervals also work before section 21's p_intervals is applied.
        intervals = {} if body.intervals is None else {"p_intervals": [i.model_dump() for i in body.intervals]}
        reply = await self.repository.submit(user.id, {
            "p_submission_id": body.submission_id,
            "p_criterion_id": body.criterion_id,
            "p_points": points,
            "p_decision": body.decision,
            "p_comment": body.comment,
            "p_ai_suggestion_id": body.ai_suggestion_id,
            "p_time_spent_ms": body.time_spent_ms,
            "p_take_over": body.take_over,
            **intervals,
        })
        unexpected = HTTPException(503, "Unexpected score service response")
        try:
            score = Score.model_validate(reply)
        except ValidationError:
            raise unexpected from None
        expected = (body.submission_id, body.criterion_id, user.id, points, body.decision)
        if (score.submission_id, score.criterion_id, score.grader_id, score.points, score.decision) != expected:
            raise unexpected
        return score


def scores_service(repository: Annotated[ScoresRepository, Depends(scores_repository)]) -> ScoresService:
    return ScoresService(repository)
