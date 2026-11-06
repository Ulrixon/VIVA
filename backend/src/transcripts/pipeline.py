"""Store one submission's transcript from the utterances the worker posts.

The WhisperX worker on CS Launch polls POST /internal/transcription/next and posts its utterances
to /result (docs/superpowers/specs/2026-11-05-whisperx-worker-design.md). Validation happens here,
at the API boundary. Failures are raised with a reason code; the route records them with
viva_transcription_fail (task 10.4, schema section 21).
"""

from transcripts.segments import to_segments


class TranscriptionFailed(Exception):
    def __init__(self, reason: str, detail: str = ""):
        # reason is a viva_transcription_fail code: no_speech or bad_transcript.
        super().__init__(detail or reason.replace("_", " "))
        self.reason = reason


async def store_transcript(submission_id: str, model: str, utterances: list, *, save) -> int:
    try:
        segments = to_segments(utterances)
    except ValueError as error:
        raise TranscriptionFailed("bad_transcript", f"bad utterances: {error}") from None
    if not segments:
        raise TranscriptionFailed("no_speech")
    await save(submission_id, model, segments)
    return len(segments)
