"""Validate the saved exam-order manifest before issuing any private media links."""
import re
from dataclasses import dataclass


@dataclass(frozen=True)
class QuestionClip:
    question_id: str
    key: str


def question_clips(raw: object, combined_key: str) -> list[QuestionClip]:
    target = re.fullmatch(r"submissions/([1-9][0-9]*)/([a-f0-9-]{36})/[a-f0-9-]{36}/answers\.mp4", combined_key)
    if not target or not isinstance(raw, list) or not 1 <= len(raw) <= 1000:
        raise ValueError("Invalid question recording manifest")
    result = []
    seen = set()
    for row in raw:
        question = row.get("question_id") if isinstance(row, dict) else None
        if not isinstance(question, str) or not re.fullmatch(r"[1-9][0-9]{0,18}", question) or question in seen:
            raise ValueError("Invalid question recording ID")
        prefix = f"question-videos/{target[1]}/{target[2]}/{question}/"
        key = row.get("key")
        if not isinstance(key, str) or not re.fullmatch(re.escape(prefix) + r"[a-f0-9-]{36}\.(mp4|webm)", key):
            raise ValueError("Invalid question recording key")
        result.append(QuestionClip(question, key))
        seen.add(question)
    return result
