import pytest

from transcripts.segments import to_segments


def u(speaker, start, end, text):
    return {"speaker": speaker, "start": start, "end": end, "text": text}


def test_numbers_sorted_segments_in_ms():
    rows = to_segments([u("SPEAKER_01", 2.5, 4.0, "yes"), u("SPEAKER_00", 0.0, 2.25, " hi there ")])
    assert rows == [
        {"segment_no": 1, "start_ms": 0, "end_ms": 2250, "raw_speaker": "SPEAKER_00", "text": "hi there"},
        {"segment_no": 2, "start_ms": 2500, "end_ms": 4000, "raw_speaker": "SPEAKER_01", "text": "yes"},
    ]


def test_zero_length_kept_one_ms():
    assert to_segments([u("A", 1.0, 1.0, "ok")])[0]["end_ms"] == 1001


def test_blank_text_dropped_and_renumbered():
    rows = to_segments([u("A", 0, 1, "  "), u("A", 1, 2, "word")])
    assert [r["segment_no"] for r in rows] == [1] and rows[0]["text"] == "word"


def test_overlap_kept():
    assert len(to_segments([u("A", 0, 3, "a"), u("B", 2, 4, "b")])) == 2


def test_empty_speaker_becomes_unknown():
    assert to_segments([u("", 0, 1, "x")])[0]["raw_speaker"] == "UNKNOWN"


@pytest.mark.parametrize("bad", [
    u("A", -0.1, 1, "x"),
    u("A", 2, 1, "x"),
    u("SPEAKER_0001", 0, 1, "x"),
    {"start": 0},
    u("A", "0", 1, "x"),
    u("A", float("nan"), 1, "x"),
])
def test_rejects_bad_input(bad):
    with pytest.raises(ValueError):
        to_segments([bad])
