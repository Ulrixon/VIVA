"""Turn transcriber utterances (seconds) into transcript_segments rows (schema section 4)."""

import math

RAW_SPEAKER_MAX = 10  # transcript_segments.raw_speaker VARCHAR(10)


def _seconds(value) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("Utterance times must be finite numbers")
    return value


def to_segments(utterances: list[dict]) -> list[dict]:
    rows = []
    for item in utterances:
        try:
            start, end, text = _seconds(item["start"]), _seconds(item["end"]), item["text"]
            speaker = item["speaker"] or "UNKNOWN"
        except (KeyError, TypeError):
            raise ValueError("Utterance needs speaker, start, end and text") from None
        if not isinstance(text, str) or not isinstance(speaker, str):
            raise ValueError("Utterance speaker and text must be strings")
        if start < 0 or end < start:
            raise ValueError("Utterance times are out of range")
        if len(speaker) > RAW_SPEAKER_MAX:
            raise ValueError("Speaker label is too long")
        if not text.strip():
            continue
        start_ms = round(start * 1000)
        # A word with no duration still carries text; the schema needs end_ms > start_ms.
        end_ms = max(round(end * 1000), start_ms + 1)
        rows.append({"start_ms": start_ms, "end_ms": end_ms, "raw_speaker": speaker, "text": text.strip()})
    rows.sort(key=lambda row: (row["start_ms"], row["end_ms"]))
    return [{"segment_no": number, **row} for number, row in enumerate(rows, 1)]
