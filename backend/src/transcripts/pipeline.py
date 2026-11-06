"""Store one submission's transcript from the utterances the worker posts.

The WhisperX worker on CS Launch polls POST /internal/transcription/next and posts its utterances
to /result (docs/superpowers/specs/2026-11-05-whisperx-worker-design.md). Validation happens here,
at the API boundary. Retries and status changes on failure belong to task 10.4, so failures are
raised, not handled here.
"""

from transcripts.segments import to_segments


class TranscriptionFailed(Exception):
    pass


async def store_transcript(submission_id: str, model: str, utterances: list, *, save) -> int:
    try:
        segments = to_segments(utterances)
    except ValueError as error:
        raise TranscriptionFailed(f"bad utterances: {error}") from None
    if not segments:
        raise TranscriptionFailed("no speech")
    await save(submission_id, model, segments)
    return len(segments)
