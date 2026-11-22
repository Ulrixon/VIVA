"""Server-only PostgREST calls for transcript reads and speaker corrections."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail, contract code or None).
CODES = {
    "PT401": (401, 401, "Account is inactive or unavailable", None),
    "PT403": (403, 403, "Speaker swap is not permitted", None),
    "PT404": (404, 404, "Submission not found", "submission_not_found"),
    "PT422": (422, 422, "A positive submission ID and speakers_swapped are required", None),
}
READ_CODES = CODES | {
    "PT403": (403, 403, "Transcript access is not permitted", None),
    "PT422": (422, 422, "A positive submission ID is required", None),
}
CORRECTION_CODES = CODES | {
    "PT412": (412, 412, "Speaker labels have changed", "speaker_revision_conflict"),
    "PT422": (422, 422, "Invalid speaker correction", None),
}
# Sections 23 and 24's PT409 messages: fixed text, passed on with a contract code.
PT409_MESSAGES = {
    "Grades for this exam are approved": "grades_locked",
    "Transcript is not ready": "transcript_not_ready",
}


class SpeakersRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Transcript service is not configured")

    async def swap(self, actor_id: str, submission_id: str, swapped: bool) -> Any:
        # p_actor_id comes only from the verified token.
        return await self._call(
            "viva_speakers_swap",
            {"p_actor_id": actor_id, "p_submission_id": submission_id, "p_speakers_swapped": swapped},
            CODES,
        )

    async def read(self, actor_id: str, submission_id: str, annotations: bool) -> Any:
        function = "viva_transcript_annotated_read" if annotations else "viva_transcript_read"
        return await self._call(function, {"p_actor_id": actor_id, "p_submission_id": submission_id}, READ_CODES)

    async def correct(self, actor_id: str, submission_id: str, revision: int, scope: str, segment_id: str | None, speaker: str) -> Any:
        return await self._call("viva_transcript_speakers_set", {
            "p_actor_id": actor_id, "p_submission_id": submission_id, "p_expected_revision": revision,
            "p_scope": scope, "p_segment_id": segment_id, "p_speaker": speaker,
        }, CORRECTION_CODES)

    async def _call(self, function: str, args: dict, codes: dict) -> Any:
        unavailable = HTTPException(503, "Transcript service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{function}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=args,
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected transcript service response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if code == "PT409" and response.status_code == 409 and data.get("message") in PT409_MESSAGES:
            raise CodedHTTPException(409, data["message"], PT409_MESSAGES[data["message"]])
        if isinstance(code, str) and code in codes and response.status_code == codes[code][0]:
            _, status, message, contract_code = codes[code]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, message, contract_code, headers)
            raise HTTPException(status, message, headers)
        raise unavailable


def speakers_repository(request: Request) -> SpeakersRepository:
    return SpeakersRepository(request)
