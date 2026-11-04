"""Server-only PostgREST RPC that stores a finished transcript (schema section 4).

viva_transcript_save does not exist yet; its owner is the schema owner. Proposed signature:
viva_transcript_save(p_submission_id bigint, p_speech_model text, p_full_text text, p_segments jsonb),
inserting transcripts + transcript_segments in one transaction and setting the submission to
ready_for_grading. PT404 = no such submission, PT409 = transcript already saved.

Called from the transcription pipeline (no HTTP request), so it takes the Worker env and raises
TranscriptSaveFailed instead of HTTP errors.
"""

from typing import Any

from httpx import AsyncClient, HTTPError

CODES = {"PT404": (404, "submission_not_found"), "PT409": (409, "transcript_exists")}


class TranscriptSaveFailed(Exception):
    def __init__(self, code: str):
        super().__init__(f"Transcript save failed: {code}")
        self.code = code


class TranscriptsRepository:
    def __init__(self, env: Any):
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)

    async def save(self, submission_id: str, speech_model: str, segments: list[dict]) -> None:
        if not self.url or not self.key:
            raise TranscriptSaveFailed("not_configured")
        payload = {
            "p_submission_id": submission_id,
            "p_speech_model": speech_model,
            "p_full_text": " ".join(segment["text"] for segment in segments),
            "p_segments": segments,
        }
        try:
            async with AsyncClient(timeout=30) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/viva_transcript_save",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=payload,
                )
        except HTTPError:
            # The write may have committed; a retry gets PT409 rather than a duplicate.
            raise TranscriptSaveFailed("unavailable") from None
        if response.status_code in (200, 204):  # void function: 204 with no body
            return
        try:
            data = response.json()
        except ValueError:
            raise TranscriptSaveFailed("unavailable") from None
        # Do not echo database messages.
        code = data.get("code") if isinstance(data, dict) else None
        if code in CODES and response.status_code == CODES[code][0]:
            raise TranscriptSaveFailed(CODES[code][1])
        raise TranscriptSaveFailed("unavailable")
