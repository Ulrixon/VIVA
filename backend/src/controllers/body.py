"""Shared JSON body reader for write routes."""

import json
from typing import TypeVar

from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ValidationError

MAX_BODY_BYTES = 256 * 1024
Body = TypeVar("Body", bound=BaseModel)


async def read_body(request: Request, model: type[Body], max_bytes: int = MAX_BODY_BYTES) -> Body:
    # Read the body here rather than as a FastAPI body parameter, so the token
    # and role are checked before an oversized or malformed body is parsed.
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise HTTPException(415, "Use application/json")
    declared = request.headers.get("content-length")
    if declared is not None and declared.isascii() and declared.isdigit() and int(declared) > max_bytes:
        raise HTTPException(413, "Request body is too large")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > max_bytes:
            raise HTTPException(413, "Request body is too large")
        content.extend(chunk)
    try:
        data = json.loads(content)
    except ValueError:
        raise HTTPException(422, "Request body is not valid JSON") from None
    try:
        body = model.model_validate(data)
    except ValidationError as error:
        # Same list format as FastAPI's own body validation, without echoing
        # the rejected input (it may be text that can't be encoded).
        raise RequestValidationError([
            {**item, "loc": ("body", *item["loc"])}
            for item in error.errors(include_url=False, include_context=False, include_input=False)
        ]) from None
    problem = body.cross_field_error() if hasattr(body, "cross_field_error") else None
    if problem:
        raise HTTPException(422, problem)
    return body
