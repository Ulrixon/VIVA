"""Task 13.4: the citation checker (task 13.3) with fake IDs, other submissions and examiner segments."""

import json
import re
from decimal import Decimal

from llm.citations import CheckedSuggestion, check_citations, failure_reason, to_payload
from llm.grading import Criterion, Segment, Suggestion, check_reply

# This submission's segments, with current speakers.
SEGMENTS = [
    Segment("101", "examiner", "What is the invariant of a binary search tree?"),
    Segment("102", "student", "Every left key is smaller and every right key is larger."),
    Segment("103", "unknown", "(door closes)"),
    Segment("104", "student", "So search can skip half the tree."),
]
# A segment of another submission of the same exam.
OTHER_SUBMISSION = Segment("201", "student", "Another student's answer.")


def ok(ids=("102",), points="4", criterion_id="1"):
    return Suggestion(criterion_id, "ok", Decimal(points), "Explains the invariant.", tuple(ids), None)


def one(suggestion, segments=SEGMENTS):
    [checked] = check_citations([suggestion], segments)
    return checked


def test_student_citations_are_supported():
    assert one(ok(("102", "104"))) == CheckedSuggestion("1", "supported", Decimal("4"), "Explains the invariant.", ("102", "104"), None)


def test_fake_id_is_unsupported():
    for fake in ("999", "0", "102 "):
        assert (one(ok(("102", fake))).status, one(ok(("102", fake))).reason) == ("unsupported", "unknown_segment")


def test_other_submissions_segment_is_unsupported():
    # Real, and a student's, but not in this submission.
    checked = one(ok(("102", OTHER_SUBMISSION.id)))
    assert (checked.status, checked.reason) == ("unsupported", "unknown_segment")


def test_examiner_segment_is_unsupported():
    checked = one(ok(("101",)))
    assert (checked.status, checked.reason) == ("unsupported", "not_student_segment")


def test_unknown_speaker_segment_is_unsupported():
    checked = one(ok(("104", "103")))
    assert (checked.status, checked.reason) == ("unsupported", "not_student_segment")


def test_one_bad_citation_among_good_ones_is_enough():
    assert one(ok(("102", "104", "101"))).status == "unsupported"


def test_unsupported_shows_no_score_and_keeps_no_citations():
    checked = one(ok(("101", "102")))
    assert checked.points is None
    assert checked.segment_ids == ()
    assert checked.rationale == "Explains the invariant."


def test_duplicate_citation_is_unsupported():
    checked = one(ok(("102", "102")))
    assert (checked.status, checked.reason) == ("unsupported", "duplicate_segment")


def test_speaker_swap_is_respected():
    swapped = [Segment(s.id, {"student": "examiner", "examiner": "student"}.get(s.speaker, s.speaker), s.text) for s in SEGMENTS]
    assert one(ok(("102",)), swapped).reason == "not_student_segment"
    assert one(ok(("101",)), swapped).status == "supported"


def test_no_citations_needs_a_zero_score():
    assert one(ok((), points="0")).status == "supported"
    assert one(ok((), points="0.00")).status == "supported"
    checked = one(ok((), points="2"))
    assert (checked.status, checked.reason) == ("unsupported", "no_evidence")


def test_no_segments_at_all_makes_every_citation_unknown():
    assert one(ok(("102",)), []).reason == "unknown_segment"


def test_failed_passes_through():
    failed = Suggestion("1", "failed", None, None, (), "invalid_json")
    assert one(failed) == CheckedSuggestion("1", "failed", None, None, (), "invalid_json")


def test_results_keep_order_and_each_criterion_is_checked_alone():
    checked = check_citations([ok(("101",), criterion_id="1"), ok(("102",), criterion_id="2")], SEGMENTS)
    assert [(c.criterion_id, c.status) for c in checked] == [("1", "unsupported"), ("2", "supported")]


def test_failure_reason_only_when_everything_failed():
    failed = [CheckedSuggestion(c, "failed", None, None, (), "truncated") for c in ("1", "2")]
    assert failure_reason(failed) == "truncated"
    assert failure_reason([*failed[:1], one(ok())]) is None
    assert failure_reason([one(ok(("101",)))]) is None
    assert failure_reason([]) is None


def test_payload_matches_viva_grading_complete():
    payload = to_payload([one(ok(("102",), points="3.5")), one(ok(("101",), criterion_id="2"))])
    assert payload == [
        {"criterion_id": "1", "status": "supported", "points": "3.5", "rationale": "Explains the invariant.", "segment_ids": ["102"]},
        {"criterion_id": "2", "status": "unsupported", "points": None, "rationale": "Explains the invariant.", "segment_ids": []},
    ]
    json.dumps(payload)


def test_end_to_end_with_check_reply():
    criteria = [Criterion("1", "Accuracy", None, Decimal("4"), ()), Criterion("2", "Clarity", None, Decimal("3"), ())]
    content = {"criteria": [
        {"criterion_id": "1", "score": 4, "segment_ids": ["102"], "rationale": "Correct."},
        {"criterion_id": "2", "score": 3, "segment_ids": ["101"], "rationale": "Quotes the examiner."},
    ]}
    reply = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(content)}}]}
    checked = check_citations(check_reply(reply, criteria), SEGMENTS)
    assert [(c.status, c.reason) for c in checked] == [("supported", None), ("unsupported", "not_student_segment")]


def test_unsupported_reasons_are_valid_failure_codes():
    # Reasons may be shown or stored as codes; keep them in viva_grading_fail's format.
    for reason in ("unknown_segment", "not_student_segment", "duplicate_segment", "no_evidence"):
        assert re.fullmatch(r"[a-z][a-z0-9_]{0,39}", reason)
