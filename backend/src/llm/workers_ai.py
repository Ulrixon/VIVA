"""Workers AI through the Worker's AI binding: JSON output requested with JSON Mode.

The schema is enforced by the service only; callers check the keys they read.
"""

import json

from fastapi import HTTPException, Request

from storage.exam_documents import _binding_value

# On Cloudflare's JSON Mode list; 24,000-token context.
DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"


class WorkersAIUnavailable(Exception):
    pass


class WorkersAIOutputError(Exception):
    pass


class WorkersAIClient:
    def __init__(self, binding):
        if binding is None:
            raise WorkersAIUnavailable("Workers AI binding AI is not configured")
        self.binding = binding

    async def chat_json(
        self,
        messages: list[dict],
        schema: dict,
        *,
        model: str = DEFAULT_MODEL,
        # Workers AI defaults to 256 output tokens, too short for grading.
        max_tokens: int = 1024,
    ) -> dict:
        inputs = {
            "messages": messages,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_schema", "json_schema": schema},
        }
        try:
            result = await self.binding.run(model, _binding_value(inputs))
        except Exception as error:
            # Binding errors can include prompts, output or account details. Do not echo.
            if "JSON Mode couldn't be met" in str(error):
                raise WorkersAIOutputError("Model output did not match the schema") from None
            raise WorkersAIUnavailable("Workers AI is unavailable") from None
        if hasattr(result, "to_py"):
            result = result.to_py()
        if not isinstance(result, dict):
            raise WorkersAIOutputError("Model output is not a JSON object")
        response = result.get("response")
        if isinstance(response, str):
            try:
                response = json.loads(response)
            except ValueError:
                raise WorkersAIOutputError("Model output is not JSON") from None
        if not isinstance(response, dict):
            raise WorkersAIOutputError("Model output is not a JSON object")
        return response


def workers_ai(request: Request) -> WorkersAIClient:
    try:
        return WorkersAIClient(getattr(request.scope.get("env"), "AI", None))
    except WorkersAIUnavailable:
        raise HTTPException(503, "AI service is not configured") from None
