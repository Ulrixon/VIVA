"""Speaker swap: call the SQL function (schema section 22) and check its reply."""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.speakers import SpeakersRepository, speakers_repository
from schemas.speakers import SpeakerMapping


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


def speakers_service(repository: Annotated[SpeakersRepository, Depends(speakers_repository)]) -> SpeakersService:
    return SpeakersService(repository)
