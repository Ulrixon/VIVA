"""Transcribe one submission's recording and store its segments.

process_submission is the single call a trigger makes: a Cloudflare Queue consumer or a poller
on submissions.status = 'uploaded' (task 10.1; trigger not chosen yet). Retries and status
changes on failure belong to task 10.4, so failures are raised, not handled here.

Open decision: one blocking HTTP call per recording (about 2x its length on CPU) exceeds a
Queue consumer's ~15 min wall time and typical ingress read timeouts (60-100 s). Options: async
job API on the transcriber (POST returns a job ID; poll or callback) / run the caller next to the
transcriber on CS Launch with long timeouts. Decide with the 10.1 trigger, before deploying.
"""

from httpx import AsyncClient, HTTPError

from transcripts.segments import to_segments


class TranscriptionFailed(Exception):
    pass


async def transcribe(audio_url: str, *, base_url: str, token: str, timeout: float = 1800) -> dict:
    """POST to the self-hosted transcriber (services/transcriber). It answers when finished."""
    try:
        async with AsyncClient(timeout=timeout) as client:
            response = await client.post(
                f"{base_url.rstrip('/')}/transcribe",
                headers={"Authorization": f"Bearer {token}"},
                json={"audio_url": audio_url},
            )
    except HTTPError:
        raise TranscriptionFailed("transcriber unavailable") from None
    if response.status_code != 200:
        # Do not echo the reply; it may hold URLs or upstream detail.
        raise TranscriptionFailed(f"transcriber returned {response.status_code}")
    try:
        result = response.json()
    except ValueError:
        raise TranscriptionFailed("transcriber reply is not JSON") from None
    if not (isinstance(result, dict) and isinstance(result.get("model"), str)
            and isinstance(result.get("utterances"), list)):
        raise TranscriptionFailed("transcriber reply has the wrong shape")
    return result


async def process_submission(submission_id: str, audio_url: str, *, transcribe, save) -> int:
    result = await transcribe(audio_url)
    try:
        segments = to_segments(result["utterances"])
    except ValueError as error:
        raise TranscriptionFailed(f"bad utterances: {error}") from None
    if not segments:
        raise TranscriptionFailed("no speech")
    await save(submission_id, result["model"], segments)
    return len(segments)
