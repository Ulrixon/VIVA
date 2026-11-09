"""Models for POST /SwapSpeakers (task 10.5, schema section 23) and GET /Transcript (section 24)."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool

from schemas.submissions import ID_PATTERN


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SwapRequest(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    # The state wanted, not a toggle: a repeated request cannot undo itself.
    speakers_swapped: StrictBool

    def cross_field_error(self) -> None:  # required by read_body
        return None


Speaker = Literal["examiner", "student", "unknown"]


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
    raw_speaker: str = Field(min_length=1, max_length=10)
    text: str = Field(min_length=1)


class Transcript(SpeakerMapping):
    speech_model: str = Field(min_length=1, max_length=60)
    completed_at: AwareDatetime
    segments: list[Segment] = Field(min_length=1)
