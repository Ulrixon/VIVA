"""Student feedback: check the database reply and sign the video link.

The SQL function (schema section 36) decides who may read what. This layer
refuses malformed or mismatched replies and turns the object key into a
short-lived view link, so keys never reach the client.
"""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import TypeAdapter, ValidationError

from core.auth import CurrentUser
from core.errors import CodedHTTPException
from repositories.feedback import FeedbackRepository, feedback_repository
from schemas.feedback import ApprovedFeedback, ApprovedRecord, FeedbackVideo, PendingFeedback
from storage.view_links import ViewLinkSigner, view_link_signer

REPLY = TypeAdapter(PendingFeedback | ApprovedRecord)


class FeedbackService:
    def __init__(self, repository: FeedbackRepository, signer: ViewLinkSigner | None):
        self.repository = repository
        self.signer = signer

    async def read(self, user: CurrentUser, submission_id: str) -> PendingFeedback | ApprovedFeedback:
        unexpected = HTTPException(503, "Unexpected feedback service response")
        try:
            record = REPLY.validate_python(await self.repository.read(user.id, submission_id))
        except ValidationError:
            raise unexpected from None
        if record.submission_id != submission_id or record.student_id != user.id:
            raise unexpected
        if isinstance(record, PendingFeedback):
            return record
        # Signed only after the database allowed the read.
        unavailable = CodedHTTPException(503, "Feedback video links are not available", "view_links_unavailable")
        if self.signer is None:
            raise unavailable
        key = record.storage.video_key
        try:
            link = self.signer.sign("video", key)
        except ValueError:
            raise unavailable from None
        video = FeedbackVideo(url=link.url, expires_at=link.expires_at,
                              mime_type="video/webm" if key.endswith(".webm") else "video/mp4")
        return ApprovedFeedback(**record.model_dump(exclude={"storage"}), video=video)


def feedback_service(
    repository: Annotated[FeedbackRepository, Depends(feedback_repository)],
    signer: Annotated[ViewLinkSigner | None, Depends(view_link_signer)],
) -> FeedbackService:
    return FeedbackService(repository, signer)
