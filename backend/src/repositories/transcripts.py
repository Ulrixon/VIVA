"""Server-only PostgREST RPCs for transcription jobs and transcripts (schema section 22).

- viva_transcription_claim() returns table(submission_id bigint, video_r2_key text): the oldest
  active submission waiting for transcription (status 'uploaded', or 'transcribing' past its lease),
  under 3 attempts; sets 'transcribing' and attempts + 1; FOR UPDATE SKIP LOCKED; at most one row.
- viva_transcript_save(p_submission_id bigint, p_speech_model text, p_full_text text, p_segments jsonb):
  in one transaction stores the segments with mapped speakers and sets ready_for_grading. Once a
  transcript is saved, a replay changes nothing. Returns true when saved now, false on a replay. PT404 = no such submission, PT409 = not active.
- viva_transcription_fail(p_submission_id bigint, p_reason text): records a failed attempt; back to
  'uploaded' under 3 attempts, 'error' at 3 (task 10.4). Returns {status, attempts}.

Called from the internal worker routes, so it takes the Worker env and raises TranscriptSaveFailed
instead of HTTP errors.
"""

from typing import Any

from httpx import AsyncClient, HTTPError

CODES = {"PT404": (404, "submission_not_found"), "PT409": (409, "submission_inactive")}
# viva_transcription_fail reasons; the worker may report only the last two.
FAILURE_REASONS = ("no_speech", "bad_transcript", "download_failed", "transcriber_failed")


class TranscriptSaveFailed(Exception):
    def __init__(self, code: str):
        super().__init__(f"Transcript save failed: {code}")
        self.code = code


class TranscriptsRepository:
    def __init__(self, env: Any):
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)

    async def claim_next(self) -> dict | None:
        reply = await self._post("viva_transcription_claim", {})
        if reply.status_code != 200:
            raise TranscriptSaveFailed("unavailable")
        try:
            rows = reply.json()
        except ValueError:
            raise TranscriptSaveFailed("unavailable") from None
        if rows == []:
            return None
        row = rows[0] if isinstance(rows, list) and len(rows) == 1 and isinstance(rows[0], dict) else {}
        if row.get("submission_id") is None or not isinstance(row.get("video_r2_key"), str):
            raise TranscriptSaveFailed("unavailable")
        return {"submission_id": str(row["submission_id"]), "video_r2_key": row["video_r2_key"]}

    async def clips(self, submission_id: str):
        response = await self._post("viva_submission_clips", {"p_submission_id": submission_id})
        try:
            if response.status_code == 200:
                return response.json()
        except ValueError:
            pass
        raise TranscriptSaveFailed("unavailable")

    async def _post(self, rpc: str, payload: dict):
        if not self.url or not self.key:
            raise TranscriptSaveFailed("not_configured")
        try:
            async with AsyncClient(timeout=30) as client:
                return await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{rpc}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=payload,
                )
        except HTTPError:
            raise TranscriptSaveFailed("unavailable") from None

    async def save(self, submission_id: str, speech_model: str, segments: list[dict]) -> None:
        # On a network error the write may have committed; a replay replaces the segments rather than duplicating them.
        response = await self._post("viva_transcript_save", {
            "p_submission_id": submission_id,
            "p_speech_model": speech_model,
            "p_full_text": " ".join(segment["text"] for segment in segments),
            "p_segments": segments,
        })
        if response.status_code == 200:  # body true = saved now, false = already saved
            return
        raise self._failure(response)

    async def fail(self, submission_id: str, reason: str) -> dict:
        """Record a failed attempt; returns {status, attempts} after it."""
        response = await self._post("viva_transcription_fail", {"p_submission_id": submission_id, "p_reason": reason})
        if response.status_code != 200:
            raise self._failure(response)
        try:
            data = response.json()
        except ValueError:
            raise TranscriptSaveFailed("unavailable") from None
        if (not isinstance(data, dict) or set(data) != {"status", "attempts"}
                or data["status"] not in ("uploaded", "error", "ready_for_grading", "graded", "approved", "transcribing")
                or not isinstance(data["attempts"], int) or isinstance(data["attempts"], bool)):
            raise TranscriptSaveFailed("unavailable")
        return data

    @staticmethod
    def _failure(response) -> TranscriptSaveFailed:
        try:
            data = response.json()
        except ValueError:
            return TranscriptSaveFailed("unavailable")
        # Do not echo database messages.
        code = data.get("code") if isinstance(data, dict) else None
        if code in CODES and response.status_code == CODES[code][0]:
            return TranscriptSaveFailed(CODES[code][1])
        return TranscriptSaveFailed("unavailable")
