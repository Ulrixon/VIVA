"""Server-only reads after the existing submission SQL authorization check.

The existing service-role-only staff helper prevents an owning student from
reading this grader workspace. No schema changes or user-token table reads.
"""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

SEGMENT_PAGE_SIZE = 1000
MAX_SEGMENTS = 10000


class SubmissionWorkspaceRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Submission workspace is not configured")

    async def _request(self, path: str, params: dict[str, str] | None = None, payload: dict | None = None) -> Any:
        try:
            async with AsyncClient(timeout=10) as client:
                options = {"headers": {"apikey": self.key, "Accept": "application/json"}}
                if payload is not None:
                    response = await client.post(f"{self.url.rstrip('/')}/rest/v1/{path}", json=payload, **options)
                else:
                    response = await client.get(f"{self.url.rstrip('/')}/rest/v1/{path}", params=params, **options)
        except HTTPError:
            raise HTTPException(503, "Submission workspace is unavailable") from None
        # Never echo database error bodies, keys, or secret headers.
        if response.status_code not in (200, 206):
            raise HTTPException(503, "Submission workspace is unavailable")
        try:
            return response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected submission workspace response") from None

    async def read_exam(self, exam_id: str) -> Any:
        return await self._request("exams", {
            "select": "id,course_id,title", "id": f"eq.{exam_id}", "limit": "1",
        })

    async def require_staff(self, actor_id: str, exam_id: str, course_id: str) -> None:
        allowed = await self._request("rpc/viva_submission_staff_access", payload={
            "p_actor_id": actor_id, "p_exam_id": exam_id, "p_course_id": course_id,
        })
        if allowed is False:
            raise HTTPException(403, "Submission workspace access is not permitted")
        if allowed is not True:
            raise HTTPException(503, "Unexpected submission workspace response")

    async def read_rubric(self, exam_id: str) -> Any:
        # Request one beyond the supported maximum so a malformed oversized
        # rubric is rejected rather than silently shown as complete.
        return await self._request("rubric_criteria", {
            "select": "id,position,name,description,max_points,rubric_levels(id,label,points,description)",
            "exam_id": f"eq.{exam_id}", "order": "position.asc", "rubric_levels.order": "points.desc,id.asc", "limit": "21",
        })

    async def read_transcript(self, submission_id: str) -> Any:
        return await self._request("transcripts", {
            "select": "submission_id,attempts,speakers_swapped,completed_at",
            "submission_id": f"eq.{submission_id}", "limit": "1",
        })

    async def read_segments(self, submission_id: str) -> list:
        segments: list = []
        # Continue until an empty page, even if a deployment's response cap is
        # lower than the requested 1000. Offset advances by the rows received.
        for _ in range(MAX_SEGMENTS + 1):
            rows = await self._request("transcript_segments", {
                "select": "id,submission_id,segment_no,start_ms,end_ms,raw_speaker,speaker,speaker_confidence,text",
                "submission_id": f"eq.{submission_id}", "order": "segment_no.asc",
                "limit": str(SEGMENT_PAGE_SIZE), "offset": str(len(segments)),
            })
            if not isinstance(rows, list) or len(rows) > SEGMENT_PAGE_SIZE:
                raise HTTPException(503, "Unexpected submission workspace response")
            if len(segments) + len(rows) > MAX_SEGMENTS:
                raise HTTPException(503, "The transcript is too large to load in this workspace")
            segments.extend(rows)
            if not rows:
                return segments
        raise HTTPException(503, "The transcript is too large to load in this workspace")


def submission_workspace_repository(request: Request) -> SubmissionWorkspaceRepository:
    return SubmissionWorkspaceRepository(request)
