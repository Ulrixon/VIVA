"""Group WhisperX aligned words into same-speaker utterances.

Copied from eval/speaker_labels/transcribe.py (task 10.6, PR #43, Wei-Ju Li); keep the two in step.
"""

MAX_GAP = 1.0  # seconds of silence that end an utterance even when the speaker stays the same


def utterances_from(segments: list[dict], offset: float) -> list[dict]:
    """Group aligned words into same-speaker runs. Words without timestamps join the current run."""
    runs: list[dict] = []
    for word in (w for s in segments for w in s.get("words", [])):
        speaker = word.get("speaker")
        timed = "start" in word and "end" in word
        last = runs[-1] if runs else None
        same = last and (speaker is None or speaker == last["speaker"])
        if same and (not timed or word["start"] + offset - last["end"] <= MAX_GAP):
            last["text"] += " " + word["word"]
            if timed:
                last["end"] = round(word["end"] + offset, 3)
            continue
        if not timed:
            continue  # an untimed word cannot start a run
        runs.append({"speaker": speaker or "UNKNOWN", "start": round(word["start"] + offset, 3),
                     "end": round(word["end"] + offset, 3), "text": word["word"]})
    return [{"id": i, **run} for i, run in enumerate(runs, start=1)]
