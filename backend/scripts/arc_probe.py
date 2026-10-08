"""Task 5.3 ARC LLM API probe: confirm access, models, and JSON output support.

Dry run (default) lists the checks and sends nothing. With --live it sends a
few tiny synthetic prompts per model using ARC_API_KEY from the environment
and prints a Markdown table for docs/integrations/arc-llm.md. It never prints
the key, request bodies, or response text.

    cd backend
    (set -a; . ./.dev.vars; set +a; uv run python scripts/arc_probe.py --live)
"""

import argparse
import asyncio
import sys
import time
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from llm.arc_client import ArcClient, ArcError  # noqa: E402
from llm.config import ArcConfigError, ArcSettings  # noqa: E402

DOCUMENTED_CHAT_MODELS = ["gpt-oss-120b", "GLM-5.3", "DeepSeek-V4.1-Flash"]

CHAT_PROMPT = [{"role": "user", "content": "Reply with exactly the word OK."}]
JSON_PROMPT = [
    {"role": "system", "content": "Respond only with a JSON object."},
    {"role": "user", "content": 'Return {"ok": true}.'},
]
JSON_SCHEMA_FORMAT = {
    "type": "json_schema",
    "json_schema": {
        "name": "probe",
        "strict": True,
        "schema": {
            "type": "object",
            "properties": {"ok": {"type": "boolean"}},
            "required": ["ok"],
            "additionalProperties": False,
        },
    },
}


@dataclass
class Row:
    model: str
    check: str
    outcome: str
    detail: str
    latency_ms: int


async def _timed(model, check, call, describe):
    start = time.monotonic()
    try:
        result = await call()
        outcome, detail = "ok", describe(result)
    except ArcError as exc:
        outcome = "failed"
        parts = [type(exc).__name__]
        if exc.status_code:
            parts.append(f"HTTP {exc.status_code}")
        if exc.code:
            parts.append(f"code={exc.code}")
        if exc.reason:
            parts.append(f"reason={exc.reason}")
        detail = " ".join(parts)
    return Row(model, check, outcome, detail, int((time.monotonic() - start) * 1000))


def _chat_detail(result):
    tokens = (result.usage or {}).get("total_tokens")
    return f"model={result.model} finish={result.finish_reason} tokens={tokens} empty={not result.text.strip()}"


def _json_detail(result):
    return f"model={result.model} parsed_ok={isinstance(result.data, dict) and result.data.get('ok') is True}"


async def run_checks(client, models, embedding_model):
    rows = []
    for model in models:
        rows.append(await _timed(model, "chat", lambda: client.chat(CHAT_PROMPT, model=model), _chat_detail))
        rows.append(
            await _timed(
                model, "json_object", lambda: client.chat(JSON_PROMPT, model=model, json_mode=True), _json_detail
            )
        )
        rows.append(
            await _timed(
                model,
                "json_schema",
                lambda: client.chat(JSON_PROMPT, model=model, json_mode=True, response_format=JSON_SCHEMA_FORMAT),
                _json_detail,
            )
        )
    if embedding_model:
        rows.append(
            await _timed(
                embedding_model,
                "embedding",
                lambda: client.embed(["VIVA ARC probe"], model=embedding_model),
                lambda vectors: f"dimensions={len(vectors[0])}",
            )
        )
    return rows


def format_report(rows):
    lines = ["| Model | Check | Outcome | Detail | Latency (ms) |", "| --- | --- | --- | --- | ---: |"]
    lines += [f"| {r.model} | {r.check} | {r.outcome} | {r.detail} | {r.latency_ms} |" for r in rows]
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--live", action="store_true", help="send authenticated requests to ARC")
    parser.add_argument("--models", nargs="+", default=DOCUMENTED_CHAT_MODELS, help="chat models to check")
    parser.add_argument("--embedding-model", help="embedding model (default: ARC_EMBEDDING_MODEL or Qwen3-Embedding-4B)")
    parser.add_argument("--no-embedding", action="store_true", help="skip the embedding check")
    args = parser.parse_args(argv)

    if not args.live:
        print("Dry run: no requests sent. Re-run with --live to send these checks:")
        for model in args.models:
            print(f"  {model}: chat, json_object, json_schema")
        if not args.no_embedding:
            print(f"  {args.embedding_model or 'ARC_EMBEDDING_MODEL'}: embedding")
        return 0

    try:
        settings = ArcSettings.from_env()
    except ArcConfigError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        return 2

    embedding_model = None if args.no_embedding else (args.embedding_model or settings.embedding_model)

    async def go():
        async with ArcClient(settings, max_retries=1) as client:
            return await run_checks(client, args.models, embedding_model)

    print(f"ARC base URL: {settings.base_url}")
    print(f"Run at: {time.strftime('%Y-%m-%d %H:%M %Z')}\n")
    print(format_report(asyncio.run(go())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
