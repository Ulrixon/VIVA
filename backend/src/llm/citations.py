"""Task 13.3: the citation checker, between check_reply (13.1) and the save.

Pure functions, no I/O. Every cited segment must exist, belong to this
submission and be a student segment; otherwise the suggestion is
unsupported and shows no score. The caller passes this submission's
segments as read just before the save, so a speaker swap is respected;
viva_grading_complete (schema section 29) repeats the student check under
a row lock. Contract: docs/api/grading-jobs-contract.md.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from llm.grading import Segment, Suggestion


@dataclass(frozen=True)
class CheckedSuggestion:
    criterion_id: str
    status: Literal["supported", "unsupported", "failed"]
    points: Decimal | None  # only when supported
    rationale: str | None
    segment_ids: tuple[str, ...]  # only when supported; the IDs of an unsupported one may not exist
    reason: str | None  # failed: check_reply's code; unsupported: the first citation fault


def _fault(suggestion: Suggestion, speakers: dict[str, str]) -> str | None:
    ids = suggestion.segment_ids
    if len(set(ids)) != len(ids):
        return "duplicate_segment"
    for segment_id in ids:
        speaker = speakers.get(segment_id)
        if speaker is None:
            # Fake, or another submission's: this submission has no such segment.
            return "unknown_segment"
        if speaker != "student":
            return "not_student_segment"
    # A score above zero needs evidence (Anil Kommineni, 2026-11-21).
    if not ids and suggestion.points:
        return "no_evidence"
    return None


def check_citations(suggestions: Sequence[Suggestion], segments: Sequence[Segment]) -> list[CheckedSuggestion]:
    """One result per suggestion, in order. `segments` must be this submission's, with current speakers."""
    speakers = {s.id: s.speaker for s in segments}
    checked = []
    for s in suggestions:
        if s.status != "ok":
            checked.append(CheckedSuggestion(s.criterion_id, "failed", None, None, (), s.reason))
            continue
        fault = _fault(s, speakers)
        if fault:
            checked.append(CheckedSuggestion(s.criterion_id, "unsupported", None, s.rationale, (), fault))
        else:
            checked.append(CheckedSuggestion(s.criterion_id, "supported", s.points, s.rationale, s.segment_ids, None))
    return checked


def failure_reason(checked: Sequence[CheckedSuggestion]) -> str | None:
    """check_reply's code when every criterion failed (send viva_grading_fail); otherwise None (save)."""
    if checked and all(c.status == "failed" for c in checked):
        return checked[0].reason or "failed"
    return None


def to_payload(checked: Sequence[CheckedSuggestion]) -> list[dict]:
    """p_suggestions for viva_grading_complete."""
    return [
        {
            "criterion_id": c.criterion_id,
            "status": c.status,
            "points": format(c.points, "f") if c.points is not None else None,
            "rationale": c.rationale,
            "segment_ids": list(c.segment_ids),
        }
        for c in checked
    ]
