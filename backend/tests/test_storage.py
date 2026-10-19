import asyncio
from types import SimpleNamespace

import pytest

import storage.exam_documents as storage
from storage.exam_documents import ExamDocumentStorage, StorageUnavailable


class Bucket:
    def __init__(self):
        self.puts = []
        self.deletes = []
        self.result = SimpleNamespace(key="new-key")
        self.failure = None

    async def put(self, key, content, options):
        self.puts.append((key, content, options))
        if self.failure:
            raise self.failure
        return self.result

    async def delete(self, key):
        self.deletes.append(key)
        if self.failure:
            raise self.failure


def test_binding_required():
    with pytest.raises(StorageUnavailable, match="not configured"):
        ExamDocumentStorage(None)


def test_put_preserves_binary_and_safe_attachment_metadata(monkeypatch):
    monkeypatch.setattr(storage, "_binding_value", lambda value: value)
    bucket = Bucket()
    payload = b"%PDF-1.7\n\x00\xff\x80"
    asyncio.run(ExamDocumentStorage(bucket).put("new-key", payload, "Exam α #1.pdf"))
    key, content, options = bucket.puts[0]
    assert key == "new-key"
    assert content == payload
    metadata = options["httpMetadata"]
    assert metadata["contentType"] == "application/pdf"
    assert metadata["cacheControl"] == "private, no-store"
    assert metadata["contentDisposition"] == "attachment; filename*=UTF-8''Exam%20%CE%B1%20%231.pdf"


def test_put_failure_never_echoes_binding_error():
    bucket = Bucket()
    bucket.failure = RuntimeError("private object key and credential")
    with pytest.raises(StorageUnavailable) as error:
        asyncio.run(ExamDocumentStorage(bucket).put("new-key", b"pdf", "exam.pdf"))
    assert "credential" not in str(error.value)


def test_null_put_result_is_not_success():
    bucket = Bucket()
    bucket.result = None
    with pytest.raises(StorageUnavailable):
        asyncio.run(ExamDocumentStorage(bucket).put("new-key", b"pdf", "exam.pdf"))


def test_delete_only_the_explicit_new_object():
    bucket = Bucket()
    asyncio.run(ExamDocumentStorage(bucket).delete("new-key"))
    assert bucket.deletes == ["new-key"]


def test_delete_failure_never_echoes_binding_error():
    bucket = Bucket()
    bucket.failure = RuntimeError("private object key and credential")
    with pytest.raises(StorageUnavailable) as error:
        asyncio.run(ExamDocumentStorage(bucket).delete("new-key"))
    assert "credential" not in str(error.value)
