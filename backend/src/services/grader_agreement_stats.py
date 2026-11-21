"""Agreement between two graders who scored the same criteria (task 20.3).

Design: docs/superpowers/specs/2026-11-20-grader-agreement-design.md.
Weighted kappa uses quadratic weights scaled by each criterion's maximum,
((a - b) / max_points)^2, so fractional points and different maximums work.
Pooled kappa sums the observed and expected disagreement of criteria with at least 2 items.
"""

from collections import defaultdict
from decimal import Decimal

# (submission_id, criterion_id, grader_a, grader_b, points_a, points_b)
ScorePair = tuple[str, str, str, str, Decimal, Decimal]


def fmt(value: Decimal | None) -> str | None:
    if value is None:
        return None
    text = format(round(value, 4).normalize(), "f")
    return "0" if text == "-0" else text


def _stats(items: list[ScorePair], disagreement: tuple[Decimal, Decimal]) -> dict:
    gaps = [abs(a - b) for *_, a, b in items]
    observed, expected = disagreement
    kappa = 1 - observed / expected if len(items) >= 2 and expected > 0 else None
    return {
        "items": len(items),
        "submissions": len({item[0] for item in items}),
        "mean_gap": fmt(sum(gaps) / len(gaps)),
        "max_gap": fmt(max(gaps)),
        "exact_agreement": fmt(Decimal(gaps.count(0)) / len(gaps)),
        "weighted_kappa": fmt(kappa),
    }


def _disagreement(items: list[ScorePair], max_points: Decimal) -> tuple[Decimal, Decimal]:
    """Observed and expected weighted disagreement totals for one criterion."""
    def weight(a, b):
        return ((a - b) / max_points) ** 2
    a_scores = [item[4] for item in items]
    b_scores = [item[5] for item in items]
    observed = sum((weight(a, b) for a, b in zip(a_scores, b_scores)), Decimal(0))
    combined = sum((weight(a, b) for a in a_scores for b in b_scores), Decimal(0))
    return observed, combined / len(items)


def _pair(items: list[ScorePair], max_points: dict[str, Decimal]) -> dict:
    by_criterion = defaultdict(list)
    for item in items:
        by_criterion[item[1]].append(item)
    criteria = []
    observed = expected = Decimal(0)
    for criterion_id in max_points:
        if criterion_id not in by_criterion:
            continue
        rows = by_criterion[criterion_id]
        disagreement = _disagreement(rows, max_points[criterion_id])
        # One item has no spread to compare against: it would pull kappa toward 0.
        if len(rows) >= 2:
            observed += disagreement[0]
            expected += disagreement[1]
        criteria.append({"criterion_id": criterion_id, **_stats(rows, disagreement)})

    totals = defaultdict(lambda: [0, Decimal(0), Decimal(0)])
    for submission_id, _, _, _, a, b in items:
        total = totals[submission_id]
        total[0] += 1
        total[1] += a
        total[2] += b
    full = [abs(a - b) for count, a, b in totals.values() if count == len(max_points)]
    overall = _stats(items, (observed, expected))
    overall["mean_total_gap"] = fmt(sum(full) / len(full)) if full else None
    return {"graders": [items[0][2], items[0][3]], "overall": overall, "criteria": criteria}


def agreement(pairs: list[ScorePair], max_points: dict[str, Decimal]) -> list[dict]:
    """Statistics per grader pair, pairs sorted by grader IDs.

    Each pair must have grader_a < grader_b, at most one row per submission
    and criterion, and criterion IDs from max_points.
    """
    by_pair = defaultdict(list)
    for item in pairs:
        by_pair[(item[2], item[3])].append(item)
    return [_pair(by_pair[key], max_points) for key in sorted(by_pair)]
