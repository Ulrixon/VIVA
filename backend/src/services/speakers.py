"""Validate stored speaker mappings and the effective role of each transcript segment."""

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

    @staticmethod
    def _transcript(data: object, submission_id: str, annotations: bool) -> Transcript:
        unexpected = HTTPException(503, "Unexpected transcript service response")
        try:
            transcript = Transcript.model_validate(data)
        except ValidationError:
            raise unexpected from None
        roles = {speaker.raw_speaker: speaker.speaker for speaker in transcript.speakers}
        if (
            transcript.submission_id != submission_id
            or (annotations and (transcript.speaker_revision is None or transcript.can_correct_speakers is None))
            or len(roles) != len(transcript.speakers)
            or len({s.segment_id for s in transcript.segments}) != len(transcript.segments)
            or [segment.segment_no for segment in transcript.segments] != list(range(1, len(transcript.segments) + 1))
            or any(s.end_ms <= s.start_ms or s.original_speaker == s.speaker
                   or roles.get(s.raw_speaker) != (s.original_speaker or s.speaker) for s in transcript.segments)
        ):
            raise unexpected
        return transcript

    async def read(self, user: CurrentUser, submission_id: str, annotations: bool) -> Transcript:
        return self._transcript(await self.repository.read(user.id, submission_id, annotations), submission_id, annotations)

    async def correct(self, user: CurrentUser, submission_id: str, revision: int, scope: str, segment_id: str | None, speaker: str) -> Transcript:
        data = await self.repository.correct(user.id, submission_id, revision, scope, segment_id, speaker)
        transcript = self._transcript(data, submission_id, True)
        targets = [s for s in transcript.segments if segment_id is None or s.segment_id == segment_id]
        if not targets or any(s.speaker != speaker for s in targets) or transcript.speaker_revision < revision:
            raise HTTPException(503, "Unexpected transcript service response")
        return transcript


def speakers_service(repository: Annotated[SpeakersRepository, Depends(speakers_repository)]) -> SpeakersService:
    return SpeakersService(repository)
