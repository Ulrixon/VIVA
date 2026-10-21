from typing import Any

from fastapi import HTTPException


class CodedHTTPException(HTTPException):
    """An HTTP error whose body carries a contract `code` beside `detail`."""

    def __init__(self, status_code: int, detail: str, code: str, headers: dict[str, str] | None = None, **extra: Any):
        super().__init__(status_code, detail, headers)
        self.code = code
        self.extra = extra
