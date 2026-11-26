"""TA drift (task 20.6): check the database reply and decide which gaps are alerts.

The SQL function (schema section 34) decides who may read it and which scores
count, and returns counts and totals. This module computes the averages.

A TA's average on a criterion is compared with the course instructors' average.
It is an alert when both sides have at least MIN_SCORES scores and the averages
differ by more than THRESHOLD_RATIO of the criterion's maximum. Nothing is
stored: a later read shows the alert cleared once the gap is back within it.
"""

from decimal import Decimal
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.ta_drift import TaDriftRepository, ta_drift_repository
from schemas.ta_drift import TaDriftReply, Totals
from services.grader_agreement_stats import fmt

THRESHOLD_RATIO = Decimal("0.1")
MIN_SCORES = 3


def _totals(rows: list[Totals], max_points: dict[str, Decimal]) -> dict[str, tuple[int, Decimal]]:
    """Counts and totals by criterion; raises ValueError on anything inconsistent."""
    result = {}
    for row in rows:
        total, limit = Decimal(row.total), max_points.get(row.criterion_id)
        if limit is None or row.criterion_id in result or total > limit * row.scores:
            raise ValueError
        result[row.criterion_id] = (row.scores, total)
    return result


def _mean(totals: tuple[int, Decimal] | None) -> Decimal | None:
    return totals[1] / totals[0] if totals else None


def compare(ta: tuple[int, Decimal] | None, instructors: tuple[int, Decimal] | None, max_points: Decimal) -> dict:
    """One TA's criterion against the instructors': averages, gap and status."""
    ta_mean, instructor_mean = _mean(ta), _mean(instructors)
    gap = ta_mean - instructor_mean if ta_mean is not None and instructor_mean is not None else None
    if not ta or not instructors or ta[0] < MIN_SCORES or instructors[0] < MIN_SCORES:
        status = "not_enough_scores"
    elif abs(gap) > max_points * THRESHOLD_RATIO:
        status = "alert"
    else:
        status = "ok"
    return {"scores": ta[0] if ta else 0, "mean": fmt(ta_mean), "gap": fmt(gap), "status": status}


class TaDriftService:
    def __init__(self, repository: TaDriftRepository):
        self.repository = repository

    async def read(self, user: CurrentUser, exam_id: str) -> dict:
        unexpected = HTTPException(503, "Unexpected TA drift response")
        try:
            reply = TaDriftReply.model_validate(await self.repository.read(user.id, exam_id))
            max_points = {c.id: Decimal(c.max_points) for c in reply.criteria}
            if reply.exam_id != exam_id or len(max_points) != len(reply.criteria) or 0 in max_points.values():
                raise ValueError
            instructors = _totals(reply.instructors, max_points)
            tas = [(ta, _totals(ta.criteria, max_points)) for ta in reply.tas]
            if len({ta.id for ta, _ in tas}) != len(tas):
                raise ValueError
            # A TA sees only themselves.
            if reply.viewer_role == "ta" and [ta.id for ta, _ in tas] != [user.id]:
                raise ValueError
        except (ValidationError, ValueError):
            raise unexpected from None

        criteria = []
        for c in reply.criteria:
            limit = max_points[c.id]
            mine = instructors.get(c.id)
            criteria.append({**c.model_dump(), "threshold": fmt(limit * THRESHOLD_RATIO),
                             "instructors": {"scores": mine[0] if mine else 0, "mean": fmt(_mean(mine))}})
        shown = []
        for ta, totals in tas:
            rows = [{"criterion_id": c.id, **compare(totals.get(c.id), instructors.get(c.id), max_points[c.id])}
                    for c in reply.criteria]
            shown.append({"id": ta.id, "full_name": ta.full_name, "email": ta.email,
                          "alerts": sum(row["status"] == "alert" for row in rows), "criteria": rows})
        return {
            "exam_id": exam_id,
            "viewer_role": reply.viewer_role,
            "threshold_ratio": fmt(THRESHOLD_RATIO),
            "min_scores": MIN_SCORES,
            "criteria": criteria,
            "tas": shown,
        }


def ta_drift_service(
    repository: Annotated[TaDriftRepository, Depends(ta_drift_repository)],
) -> TaDriftService:
    return TaDriftService(repository)
