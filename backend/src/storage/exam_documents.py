"""Private R2 storage through the Worker binding, never browser/S3 credentials."""

from urllib.parse import quote

from fastapi import HTTPException, Request


class StorageUnavailable(Exception):
    pass


def _binding_value(value):
    # Import only inside Workers so ordinary CPython tests need no JS runtime.
    try:
        from js import Object
        from pyodide.ffi import to_js
    except ImportError:
        return value
    # Python bytes are converted to a Uint8Array, not a UTF-8 string. Dicts
    # must become plain JS objects rather than Maps for R2PutOptions.
    return to_js(value, dict_converter=Object.fromEntries)


class ExamDocumentStorage:
    def __init__(self, bucket):
        if bucket is None:
            raise StorageUnavailable("Exam document storage is not configured")
        self.bucket = bucket

    async def put(self, key: str, content: bytes, filename: str):
        options = {
            "httpMetadata": {
                "contentType": "application/pdf",
                "contentDisposition": f"attachment; filename*=UTF-8''{quote(filename, safe='')}",
                "cacheControl": "private, no-store",
            }
        }
        try:
            result = await self.bucket.put(
                key, _binding_value(content), _binding_value(options)
            )
            if result is None:
                raise StorageUnavailable("Object was not stored")
        except Exception:
            # Binding errors can include keys or account details. Do not echo.
            raise StorageUnavailable("Exam document storage is unavailable") from None

    async def delete(self, key: str):
        try:
            await self.bucket.delete(key)
        except Exception:
            raise StorageUnavailable("Exam document cleanup failed") from None


def exam_document_storage(request: Request) -> ExamDocumentStorage:
    try:
        return ExamDocumentStorage(
            getattr(request.scope.get("env"), "EXAM_DOCUMENTS_BUCKET", None)
        )
    except StorageUnavailable:
        raise HTTPException(503, "Exam document storage is not configured") from None
