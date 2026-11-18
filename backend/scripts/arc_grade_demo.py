"""Task 13.1 demo: grade the synthetic BST mock exam with ARC and print the checked suggestions.

VT VPN required (ARC returns 403 off the VT network). Synthetic data only.

    (set -a; . ./.dev.vars; set +a; uv run python scripts/arc_grade_demo.py)

Prints model, prompt version and one checked suggestion per criterion. Never prints the key,
the prompt or ARC's raw reply.
"""

import json
import logging
import os
import sys
from dataclasses import asdict
from decimal import Decimal
from pathlib import Path

import httpx

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND / "src"))

from llm.grading import PROMPT_VERSION, Criterion, Level, Question, Segment, build_request, check_reply  # noqa: E402

RUBRIC_PATH = BACKEND.parent / "database" / "seed_data" / "rubrics.json"
FIXTURE_PATH = BACKEND / "scripts" / "fixtures" / "arc_grade_demo.json"
DEFAULT_BASE_URL = "https://llm-api.arc.vt.edu/api/v1"


def load_fixture(rubric_path: Path, fixture_path: Path) -> tuple[list[Question], list[Criterion], list[Segment]]:
    exam = json.loads(rubric_path.read_text())[0]
    fixture = json.loads(fixture_path.read_text())
    criteria = [
        Criterion(
            str(c["position"]),
            c["name"],
            c.get("description"),
            Decimal(str(c["max_points"])),
            tuple(Level(lv["label"], Decimal(str(lv["points"])), lv.get("description")) for lv in c.get("levels", [])),
        )
        for c in exam["criteria"]
    ]
    questions = [Question(q["number"], q["prompt"], q.get("sample_answer")) for q in fixture["questions"]]
    segments = [Segment(s["id"], s["speaker"], s["text"]) for s in fixture["segments"]]
    return questions, criteria, segments


def run(client: httpx.Client) -> dict:
    questions, criteria, segments = load_fixture(RUBRIC_PATH, FIXTURE_PATH)
    response = client.post("/chat/completions", json=build_request(questions, criteria, segments))
    response.raise_for_status()
    data = response.json()
    suggestions = []
    for s in check_reply(data, criteria):
        row = asdict(s)
        row["points"] = None if s.points is None else str(s.points)
        suggestions.append(row)
    return {"model": data.get("model"), "prompt_version": PROMPT_VERSION, "suggestions": suggestions}


def main() -> int:
    key = os.environ.get("ARC_API_KEY")
    if not key:
        print("ARC_API_KEY is not set (load backend/.dev.vars)", file=sys.stderr)
        return 2
    base_url = os.environ.get("ARC_API_BASE_URL") or DEFAULT_BASE_URL
    if not base_url.startswith("https://"):
        print("ARC_API_BASE_URL must use https", file=sys.stderr)
        return 2
    logging.getLogger("httpx").setLevel(logging.WARNING)
    try:
        with httpx.Client(base_url=base_url, headers={"Authorization": f"Bearer {key}"}, timeout=120) as client:
            result = run(client)
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        hint = " (are you on the VT VPN?)" if status == 403 else ""
        print(f"ARC returned HTTP {status}{hint}", file=sys.stderr)
        return 1
    except httpx.HTTPError as exc:
        print(f"ARC request failed: {type(exc).__name__}", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
