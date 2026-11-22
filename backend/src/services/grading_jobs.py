"""Preliminary grading (task 13.2 slice B): a grader's start and status, and the grading worker's
next and result steps. The worker only calls ARC; this side builds the request (task 13.1),
checks the reply (13.1) and its citations (13.3), and saves (schema section 29).
"""

import logging
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from llm.citations import check_citations, failure_reason, to_payload
from llm.grading import MODEL, PROMPT_VERSION, Criterion, Level, PromptTooLarge, Question, Segment, build_request, check_reply
from repositories.grading_jobs import GradingJobFailed, GradingJobsRepository, grading_jobs_repository
from schemas.grading_jobs import StartReply, StatusReply

logger = logging.getLogger(__name__)

# Longer than the worker's 180 s ARC wait plus posting the result (~385 s worst case).
LEASE_SECONDS = 600


class GradingJobsService:
    def __init__(self, repository: GradingJobsRepository):
        self.repository = repository

    async def start(self, user: CurrentUser, submission_id: str) -> StartReply:
        try:
            reply = StartReply.model_validate(await self.repository.start(user.id, submission_id))
        except ValidationError:
            raise HTTPException(503, "Unexpected grading service response") from None
        if reply.job.submission_id != submission_id:
            raise HTTPException(503, "Unexpected grading service response")
        return reply

    async def status(self, user: CurrentUser, submission_id: str) -> StatusReply:
        try:
            reply = StatusReply.model_validate(await self.repository.status(user.id, submission_id))
        except ValidationError:
            raise HTTPException(503, "Unexpected grading service response") from None
        if reply.job is not None and reply.job.submission_id != submission_id:
            raise HTTPException(503, "Unexpected grading service response")
        return reply

    async def next_job(self) -> dict | None:
        """The ARC request for the oldest waiting job, or None. A prompt too large for ARC fails its job."""
        while (payload := await self.repository.claim(LEASE_SECONDS)) is not None:
            questions, criteria, segments = parse_payload(payload)
            try:
                return {"job_id": payload["job_id"], "request": build_request(questions, criteria, segments)}
            except PromptTooLarge:
                await self.repository.fail(payload["job_id"], "prompt_too_large")
        return None

    async def result(self, job_id: str, response: dict | None, error: str | None) -> dict:
        if error is not None:
            return outcome(await self.repository.fail(job_id, error))
        # Read again now: a grader may have swapped speakers while ARC was answering.
        payload = await self.repository.payload(job_id)
        if payload is None:
            raise GradingJobFailed("job_not_found")
        if payload.get("state") == "done":
            return {"saved": False, "state": "done"}  # a replay
        if payload.get("state") != "running":
            raise GradingJobFailed("job_not_running")
        _, criteria, segments = parse_payload(payload)
        checked = check_citations(check_reply(response, criteria), segments)
        faults = [f"{c.criterion_id}={c.reason}" for c in checked if c.status == "unsupported"]
        if faults:  # reason codes only: never the rationale or transcript text
            logger.warning("grading job %s unsupported: %s", job_id, ", ".join(faults))
        reason = failure_reason(checked)
        if reason:
            return outcome(await self.repository.fail(job_id, reason))
        try:
            return outcome(await self.repository.complete(job_id, MODEL, PROMPT_VERSION, to_payload(checked)))
        except GradingJobFailed as failed:
            # The database's own citation check disagreed (a swap between our read and its lock).
            # Close the job so a grader can start again; the 422 stands either way.
            if failed.code == "invalid_suggestions":
                try:
                    await self.repository.fail(job_id, "invalid_suggestions")
                except GradingJobFailed:
                    pass
            raise


def outcome(reply: Any) -> dict:
    job = reply.get("job") if isinstance(reply, dict) else None
    if not isinstance(reply.get("saved"), bool) or not isinstance(job, dict) or not isinstance(job.get("state"), str):
        raise GradingJobFailed("unavailable")
    return {"saved": reply["saved"], "state": job["state"]}


def parse_payload(payload: dict) -> tuple[list[Question], list[Criterion], list[Segment]]:
    """viva_grading_payload's reply as task 13.1's types; anything unexpected is a 503."""
    try:
        questions = [Question(int(q["number"]), str(q["prompt"]), q["sample_answer"]) for q in payload["questions"]]
        criteria = [
            Criterion(str(c["criterion_id"]), str(c["name"]), c["description"], Decimal(c["max_points"]),
                      tuple(Level(str(lv["label"]), Decimal(lv["points"]), lv["description"]) for lv in c["levels"]))
            for c in payload["criteria"]
        ]
        segments = [Segment(str(s["segment_id"]), s["speaker"], str(s["text"])) for s in payload["segments"]]
    except (KeyError, TypeError, ValueError, InvalidOperation):
        raise GradingJobFailed("unavailable") from None
    if not criteria or any(s.speaker not in ("student", "examiner", "unknown") for s in segments):
        raise GradingJobFailed("unavailable")
    return questions, criteria, segments


def grading_jobs_service(repository: Annotated[GradingJobsRepository, Depends(grading_jobs_repository)]) -> GradingJobsService:
    return GradingJobsService(repository)
