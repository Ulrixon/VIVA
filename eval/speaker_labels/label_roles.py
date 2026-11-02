"""Step 3: ask a VT ARC model which role spoke each WhisperX utterance.

Reads work/<video>/utterances.json and writes work/<video>/roles-<model>-run<k>.json,
the utterances plus a "role" field. Needs the VT VPN (ARC returns 403 off campus)
and a personal ARC key in ARC_API_KEY or backend/.dev.vars; the key is never printed.

Usage: uv run --group llm python label_roles.py [V01 ...] [--model gpt-oss-120b] [--runs 3]
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

import httpx

HERE = Path(__file__).parent
WORK = HERE / "work"
DEV_VARS = HERE.parent.parent / "backend" / ".dev.vars"
BASE_URL = "https://llm-api.arc.vt.edu/api/v1"
ROLES = ["Interviewer", "Candidate"]

SYSTEM = """You label speakers in the transcript of a recorded oral exam.
There are exactly two people: the Interviewer, who runs the exam and asks the questions,
and the Candidate, who answers them.
Each utterance has an id, a diarization speaker ID and the recognized text. Speaker IDs come
from automatic diarization and may be wrong, so judge mainly from what is said and how the
conversation flows. Label every utterance with the role of the person who said it."""

SCHEMA = {
    "type": "json_schema",
    "json_schema": {"name": "speaker_roles", "strict": True, "schema": {
        "type": "object", "additionalProperties": False, "required": ["labels"],
        "properties": {"labels": {"type": "array", "items": {
            "type": "object", "additionalProperties": False, "required": ["id", "role"],
            "properties": {"id": {"type": "integer"}, "role": {"type": "string", "enum": ROLES}}}}}}},
}


def api_key() -> str:
    key = os.environ.get("ARC_API_KEY", "").strip()
    if not key and DEV_VARS.exists():
        for line in DEV_VARS.read_text().splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "ARC_API_KEY":
                key = value.strip()
    if not key:
        sys.exit("ARC_API_KEY is not set (environment or backend/.dev.vars).")
    return key


def prompt(utterances: list[dict]) -> str:
    lines = [f'{u["id"]} [{u["speaker"]}] {u["text"]}' for u in utterances]
    return "Transcript (id [speaker] text):\n" + "\n".join(lines)


def label(client: httpx.Client, model: str, utterances: list[dict]) -> tuple[dict[int, str], dict]:
    body = {"model": model, "temperature": 0, "response_format": SCHEMA,
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt(utterances)}]}
    for attempt in range(5):
        response = client.post("/chat/completions", json=body)
        if response.status_code == 429:
            time.sleep(min(30, 2 ** attempt * 2))
            continue
        if response.status_code != 200:
            # Status only: ARC's free-text errors may echo request content.
            sys.exit(f"ARC returned HTTP {response.status_code}" + (" (VT VPN connected?)" if response.status_code == 403 else ""))
        reply = response.json()
        labels = json.loads(reply["choices"][0]["message"]["content"])["labels"]
        roles = {int(x["id"]): x["role"] for x in labels if x.get("role") in ROLES}
        expected = {u["id"] for u in utterances}
        if set(roles) != expected or len(labels) != len(expected):
            sys.exit(f"ARC labeled {len(roles)} of {len(expected)} utterances, or returned unknown ids")
        return roles, {"model_reported": reply.get("model"), "usage": reply.get("usage")}
    sys.exit("ARC kept returning 429")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("videos", nargs="*")
    parser.add_argument("--model", default="gpt-oss-120b")
    parser.add_argument("--runs", type=int, default=3)
    args = parser.parse_args()
    videos = args.videos or sorted(p.name for p in WORK.iterdir() if (p / "utterances.json").exists())
    headers = {"Authorization": f"Bearer {api_key()}"}
    with httpx.Client(base_url=BASE_URL, headers=headers, timeout=300) as client:
        for video in videos:
            utterances = json.loads((WORK / video / "utterances.json").read_text())["utterances"]
            for run in range(1, args.runs + 1):
                started = time.time()
                roles, meta = label(client, args.model, utterances)
                out = WORK / video / f"roles-{args.model}-run{run}.json"
                out.write_text(json.dumps({"model": args.model, **meta, "run": run,
                                           "utterances": [u | {"role": roles[u["id"]]} for u in utterances]}, indent=1))
                print(f"{video} run {run}: {len(roles)} utterances labeled in {time.time() - started:.1f}s -> {out.name}")


if __name__ == "__main__":
    main()
