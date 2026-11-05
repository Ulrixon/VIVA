import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from llm.workers_ai import (
    WorkersAIClient,
    WorkersAIOutputError,
    WorkersAIUnavailable,
    workers_ai,
)

# Synthetic, team-written content only.
MESSAGES = [
    {"role": "system", "content": "Grade the answer from 0 to 5."},
    {"role": "user", "content": "Synthetic answer: a binary search tree keeps keys ordered."},
]
SCHEMA = {
    "type": "object",
    "properties": {"score": {"type": "integer"}},
    "required": ["score"],
}


class FakeAI:
    def __init__(self, result=None, failure=None):
        self.result = result
        self.failure = failure
        self.calls = []

    async def run(self, model, inputs):
        self.calls.append((model, inputs))
        if self.failure:
            raise self.failure
        return self.result


def chat(ai):
    return asyncio.run(WorkersAIClient(ai).chat_json(MESSAGES, SCHEMA))


def test_binding_required():
    with pytest.raises(WorkersAIUnavailable, match="AI is not configured"):
        WorkersAIClient(None)


def test_sends_model_messages_schema_and_max_tokens():
    ai = FakeAI(result={"response": '{"score": 4}'})
    assert chat(ai) == {"score": 4}
    model, inputs = ai.calls[0]
    assert model == "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
    assert inputs == {
        "messages": MESSAGES,
        "max_tokens": 1024,
        "response_format": {"type": "json_schema", "json_schema": SCHEMA},
    }


def test_accepts_already_parsed_object():
    assert chat(FakeAI(result={"response": {"score": 4}})) == {"score": 4}


@pytest.mark.parametrize(
    "result",
    [{"response": "not json"}, {"response": "[1]"}, {"response": None}, {}, [], "x"],
)
def test_bad_output_is_output_error(result):
    with pytest.raises(WorkersAIOutputError):
        chat(FakeAI(result=result))


def test_json_mode_failure_never_echoes():
    ai = FakeAI(failure=RuntimeError("JSON Mode couldn't be met: secret prompt text"))
    with pytest.raises(WorkersAIOutputError) as error:
        chat(ai)
    assert "secret" not in str(error.value)


def test_run_failure_is_unavailable_and_never_echoes():
    ai = FakeAI(failure=RuntimeError("4006: daily free allocation used; account 9e21"))
    with pytest.raises(WorkersAIUnavailable) as error:
        chat(ai)
    assert "9e21" not in str(error.value)


def test_dependency_returns_503_without_binding():
    request = SimpleNamespace(scope={"env": SimpleNamespace()})
    with pytest.raises(HTTPException) as error:
        workers_ai(request)
    assert error.value.status_code == 503
