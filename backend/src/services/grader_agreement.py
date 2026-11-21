"""Grader agreement: check the database reply and compute the statistics.

The SQL function (schema section 30) decides who may read it and which
scores count; services.grader_agreement_stats computes the numbers.
"""

from decimal import Decimal
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.grader_agreement import GraderAgreementRepository, grader_agreement_repository
from schemas.grader_agreement import GraderAgreementReply
from services.grader_agreement_stats import agreement


class GraderAgreementService:
    def __init__(self, repository: GraderAgreementRepository):
        self.repository = repository

    async def read(self, user: CurrentUser, exam_id: str) -> dict:
        unexpected = HTTPException(503, "Unexpected grader agreement response")
        try:
            reply = GraderAgreementReply.model_validate(await self.repository.read(user.id, exam_id))
        except ValidationError:
            raise unexpected from None
        max_points = {c.id: Decimal(c.max_points) for c in reply.criteria}
        graders = {g.id for g in reply.graders}
        pairs = []
        for p in reply.pairs:
            a, b = Decimal(p.points_a), Decimal(p.points_b)
            limit = max_points.get(p.criterion_id)
            if limit is None or not p.grader_a < p.grader_b or not {p.grader_a, p.grader_b} <= graders \
                    or max(a, b) > limit:
                raise unexpected
            pairs.append((p.submission_id, p.criterion_id, p.grader_a, p.grader_b, a, b))
        if reply.exam_id != exam_id or 0 in max_points.values():
            raise unexpected
        return {
            "exam_id": exam_id,
            "weighting": "quadratic",
            "criteria": [c.model_dump() for c in reply.criteria],
            "graders": [g.model_dump() for g in reply.graders],
            "pairs": agreement(pairs, max_points),
        }


def grader_agreement_service(
    repository: Annotated[GraderAgreementRepository, Depends(grader_agreement_repository)],
) -> GraderAgreementService:
    return GraderAgreementService(repository)
