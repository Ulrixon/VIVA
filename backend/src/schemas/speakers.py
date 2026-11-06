"""Models for POST /SwapSpeakers (task 10.5, schema section 23)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool

from schemas.submissions import ID_PATTERN


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SwapRequest(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    # The state wanted, not a toggle: a repeated request cannot undo itself.
    speakers_swapped: StrictBool

    def cross_field_error(self) -> None:  # required by read_body
        return None


class SpeakerRole(Strict):
    raw_speaker: str = Field(min_length=1, max_length=10)
    speaker: Literal["examiner", "student", "unknown"]
    speech_ms: int = Field(ge=0)


class SpeakerMapping(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    speakers_swapped: bool
    speakers: list[SpeakerRole]
