"""Speaker swap and transcript read: call the SQL functions (schema sections 23-24) and check their replies."""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.speakers import SpeakersRepository, speakers_repository
from schemas.speakers import SpeakerMapping, Transcript


class SpeakersService:
    def __init__(self, repository: SpeakersRepository):
        self.repository = repository

    async def swap(self, user: CurrentUser, submission_id: str, swapped: bool) -> SpeakerMapping:
        unexpected = HTTPException(503, "Unexpected transcript service response")
        try:
            mapping = SpeakerMapping.model_validate(await self.repository.swap(user.id, submission_id, swapped))
        except ValidationError:
            raise unexpected from None
        raw = [speaker.raw_speaker for speaker in mapping.speakers]
        if mapping.submission_id != submission_id or mapping.speakers_swapped != swapped or len(set(raw)) != len(raw):
            raise unexpected
        return mapping

    async def read(self, user: CurrentUser, submission_id: str) -> Transcript:
        unexpected = HTTPException(503, "Unexpected transcript service response")
        try:
            transcript = Transcript.model_validate(await self.repository.read(user.id, submission_id))
        except ValidationError:
            raise unexpected from None
        roles = {speaker.raw_speaker: speaker.speaker for speaker in transcript.speakers}
        if (
            transcript.submission_id != submission_id
            or len(roles) != len(transcript.speakers)
            or [segment.segment_no for segment in transcript.segments] != list(range(1, len(transcript.segments) + 1))
            or any(segment.end_ms <= segment.start_ms or roles.get(segment.raw_speaker) != segment.speaker
                   for segment in transcript.segments)
        ):
            raise unexpected
        return transcript


def speakers_service(repository: Annotated[SpeakersRepository, Depends(speakers_repository)]) -> SpeakersService:
    return SpeakersService(repository)
