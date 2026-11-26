"""Transcript, annotated segment and speaker-correction contracts for sections 23 and 24."""

from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, RootModel, StrictBool

from schemas.submissions import ID_PATTERN


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SwapRequest(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    # The state wanted, not a toggle: a repeated request cannot undo itself.
    speakers_swapped: StrictBool


Speaker = Literal["examiner", "student", "unknown"]
Revision = Annotated[int, Field(strict=True, ge=0, le=2147483647)]


class Correction(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    expected_revision: Revision


class SegmentCorrection(Correction):
    scope: Literal["segment"]
    segment_id: str = Field(pattern=ID_PATTERN)
    speaker: Speaker


class AllStudentCorrection(Correction):
    scope: Literal["all_student"]


class CorrectSpeakersRequest(RootModel[Annotated[SegmentCorrection | AllStudentCorrection, Field(discriminator="scope")]]):
    pass


class SpeakerRole(Strict):
    raw_speaker: str = Field(min_length=1, max_length=10)
    speaker: Speaker
    speech_ms: int = Field(ge=0)


class SpeakerMapping(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    speakers_swapped: bool
    speakers: list[SpeakerRole]


class Segment(Strict):
    segment_id: str = Field(pattern=ID_PATTERN)  # what AI suggestions cite
    segment_no: int = Field(ge=1)
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=1)
    speaker: Speaker
    original_speaker: Speaker | None = None
    raw_speaker: str = Field(min_length=1, max_length=10)
    text: str = Field(min_length=1)


class Transcript(SpeakerMapping):
    speech_model: str = Field(min_length=1, max_length=60)
    completed_at: AwareDatetime
    segments: list[Segment] = Field(min_length=1)
    speaker_revision: Revision | None = None
    can_correct_speakers: StrictBool | None = None
