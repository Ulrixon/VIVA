"""Grader-only workspace reads; no scores, speaker swaps, or other writes."""

import asyncio
import re
from decimal import Decimal, InvalidOperation
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.submissions import SubmissionsRepository, submissions_repository
from repositories.submission_workspace import SubmissionWorkspaceRepository, submission_workspace_repository
from schemas.exams import CriterionOut
from schemas.submissions import SubmissionRecord
from schemas.submission_workspace import SubmissionWorkspace, WorkspaceRubric, WorkspaceSegment, WorkspaceTranscript


def unexpected() -> HTTPException:
    return HTTPException(503, "Unexpected submission workspace response")


def identifier(value) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise unexpected()
    text = str(value)
    if not re.fullmatch(r"[1-9][0-9]{0,18}", text) or int(text) > 9223372036854775807:
        raise unexpected()
    return text


def points(value, positive=False) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise unexpected()
    try:
        number = Decimal(str(value))
        if not number.is_finite() or number < 0 or number > Decimal("999.99") or number != number.quantize(Decimal("0.01")) or (positive and number == 0):
            raise unexpected()
        return f"{number:.2f}"
    except (InvalidOperation, ValueError):
        raise unexpected() from None


def rubric_snapshot(rows) -> WorkspaceRubric:
    if not isinstance(rows, list) or len(rows) > 20:
        raise unexpected()
    criteria = []
    criterion_ids, level_ids = set(), set()
    total = Decimal(0)
    try:
        for position, row in enumerate(rows, 1):
            if not isinstance(row, dict) or type(row.get("position")) is not int or row["position"] != position:
                raise unexpected()
            criterion_id = identifier(row["id"])
            maximum = points(row["max_points"], positive=True)
            if criterion_id in criterion_ids or not isinstance(row.get("rubric_levels"), list) or not 1 <= len(row["rubric_levels"]) <= 10:
                raise unexpected()
            criterion_ids.add(criterion_id)
            levels = []
            for level in row["rubric_levels"]:
                level_id, value = identifier(level["id"]), points(level["points"])
                if level_id in level_ids or Decimal(value) > Decimal(maximum):
                    raise unexpected()
                level_ids.add(level_id)
                levels.append({"level_id": level_id, "label": level["label"], "points": value, "description": level["description"]})
            criteria.append(CriterionOut.model_validate({"criterion_id": criterion_id, "position": position,
                "name": row["name"], "description": row["description"], "max_points": maximum, "levels": levels}))
            total += Decimal(maximum)
        return WorkspaceRubric(total_points=f"{total:.2f}", criteria=criteria)
    except (KeyError, TypeError, ValidationError):
        raise unexpected() from None


def transcript_snapshot(rows, segments, submission: SubmissionRecord) -> WorkspaceTranscript:
    if not isinstance(rows, list) or len(rows) > 1:
        raise unexpected()
    statuses = {"uploaded": "pending", "transcribing": "processing", "error": "failed"}
    status = statuses.get(submission.status, "unavailable")
    if not rows:
        return WorkspaceTranscript(status=status, speakers_swapped=False, attempts=0, completed_at=None, segments=[])
    row = rows[0]
    try:
        if not isinstance(row, dict) or identifier(row["submission_id"]) != submission.submission_id:
            raise unexpected()
        transcript = WorkspaceTranscript(status=status, speakers_swapped=row["speakers_swapped"], attempts=row["attempts"],
            completed_at=row["completed_at"], segments=[])
        if transcript.completed_at is None:
            return transcript
        ids = set()
        parsed = []
        for position, segment in enumerate(segments, 1):
            if not isinstance(segment, dict) or identifier(segment["submission_id"]) != submission.submission_id:
                raise unexpected()
            segment_id = identifier(segment["id"])
            if segment_id in ids or type(segment.get("segment_no")) is not int or segment["segment_no"] != position:
                raise unexpected()
            ids.add(segment_id)
            item = WorkspaceSegment.model_validate({"segment_id": segment_id,
                **{key: segment[key] for key in ("segment_no", "start_ms", "end_ms", "raw_speaker", "speaker", "speaker_confidence", "text")}})
            if item.end_ms <= item.start_ms or not item.text.strip():
                raise unexpected()
            parsed.append(item)
        return transcript.model_copy(update={"status": "ready" if parsed else "unavailable", "segments": parsed})
    except (KeyError, TypeError, ValidationError):
        raise unexpected() from None


class SubmissionWorkspaceService:
    def __init__(self, submissions: SubmissionsRepository, repository: SubmissionWorkspaceRepository):
        self.submissions = submissions
        self.repository = repository

    async def read(self, user: CurrentUser, submission_id: str) -> SubmissionWorkspace:
        # The reviewed SQL checks active account, course/roster and submission
        # access first. Its owning-student permission is deliberately narrowed
        # below before any rubric/transcript data is read.
        try:
            submission = SubmissionRecord.model_validate(await self.submissions.read(user.id, submission_id))
        except ValidationError:
            raise unexpected() from None
        if submission.submission_id != submission_id:
            raise unexpected()
        exams = await self.repository.read_exam(submission.exam_id)
        try:
            if not isinstance(exams, list) or len(exams) != 1 or identifier(exams[0]["id"]) != submission.exam_id:
                raise unexpected()
            exam = exams[0]
            course_id = identifier(exam["course_id"])
            title = exam["title"]
            if not isinstance(title, str) or not title.strip():
                raise unexpected()
        except (KeyError, TypeError):
            raise unexpected() from None
        await self.repository.require_staff(user.id, submission.exam_id, course_id)
        rubric_rows, transcript_rows = await asyncio.gather(
            self.repository.read_rubric(submission.exam_id), self.repository.read_transcript(submission_id),
        )
        # Validate the transcript metadata before deciding whether its segments
        # are ready to read; incomplete jobs never expose partial output.
        transcript = transcript_snapshot(transcript_rows, [], submission)
        segments = await self.repository.read_segments(submission_id) if transcript.completed_at is not None else []
        if transcript.completed_at is not None:
            # A speaker swap updates mapped roles across every segment. If it
            # happened while paging, reject a mixture of old/new mappings and
            # let the caller retry instead of presenting inconsistent voices.
            latest = transcript_snapshot(await self.repository.read_transcript(submission_id), [], submission)
            metadata = {"status", "segments"}
            if transcript.model_dump(exclude=metadata) != latest.model_dump(exclude=metadata):
                raise HTTPException(503, "The transcript changed while loading. Reload the workspace")
        return SubmissionWorkspace(submission_id=submission_id, exam_id=submission.exam_id, exam_title=title,
            status=submission.status, error_message=submission.error_message, rubric=rubric_snapshot(rubric_rows),
            transcript=transcript_snapshot(transcript_rows, segments, submission))


def submission_workspace_service(
    submissions: Annotated[SubmissionsRepository, Depends(submissions_repository)],
    repository: Annotated[SubmissionWorkspaceRepository, Depends(submission_workspace_repository)],
) -> SubmissionWorkspaceService:
    return SubmissionWorkspaceService(submissions, repository)
