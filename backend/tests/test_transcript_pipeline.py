import asyncio

import pytest

from transcripts.pipeline import TranscriptionFailed, store_transcript

RESULT = {"model": "large-v3", "utterances": [
    {"id": 1, "speaker": "SPEAKER_00", "start": 0.0, "end": 0.9, "text": "Explain a stack."},
    {"id": 2, "speaker": "SPEAKER_01", "start": 1.0, "end": 2.5, "text": "Last in, first out."},
]}


def run(result=RESULT, saved=None):
    async def fake_save(submission_id, speech_model, segments):
        saved.append((submission_id, speech_model, segments))

    return asyncio.run(store_transcript("42", result["model"], result["utterances"], save=fake_save))


def test_store_saves_segments():
    saved = []
    assert run(saved=saved) == 2
    submission_id, model, segments = saved[0]
    assert (submission_id, model) == ("42", "large-v3")
    assert [s["segment_no"] for s in segments] == [1, 2] and segments[1]["start_ms"] == 1000


def test_store_no_speech_fails_and_saves_nothing():
    saved = []
    with pytest.raises(TranscriptionFailed, match="no speech"):
        run({"model": "large-v3", "utterances": [{"speaker": "A", "start": 0, "end": 1, "text": " "}]}, saved)
    assert saved == []


def test_store_malformed_utterance_fails_and_saves_nothing():
    saved = []
    with pytest.raises(TranscriptionFailed):
        run({"model": "large-v3", "utterances": [{"speaker": "A", "start": 2, "end": 1, "text": "x"}]}, saved)
    assert saved == []
