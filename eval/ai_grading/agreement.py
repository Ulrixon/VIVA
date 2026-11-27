"""Task 13.6: how closely ARC's suggested scores match the team's hand grades.

Reads the CSV from export.sql and prints a Markdown report. The statistics are
task 20.3's (backend/src/services/grader_agreement_stats.py), with the AI as one
grader, so AI-vs-human numbers compare directly with human-vs-human ones.

    python3 agreement.py data/export.csv                          # compare with the scores saved in VIVA
    python3 agreement.py data/export.csv --template > data/hand.csv  # blank sheet, no AI scores
    python3 agreement.py data/export.csv --hand data/hand.csv     # compare with the filled sheet
"""

import argparse
import csv
import dataclasses
import io
import sys
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend" / "src"))
from services.grader_agreement_stats import agreement, fmt  # noqa: E402

AI = "ai"  # sorts before every grader_N label, as agreement() requires


@dataclass(frozen=True)
class Row:
    exam_id: str
    exam_title: str
    submission_id: str
    criterion_id: str
    position: int
    criterion: str
    max_points: Decimal
    ai_status: str | None
    ai_points: Decimal | None
    ai_first_at: str | None
    ai_version: str | None
    grader: str | None
    second_grader: bool
    hand_points: Decimal | None
    decision: str | None
    hand_updated_at: str | None

    @property
    def compared(self) -> bool:
        return self.ai_status == "supported" and self.ai_points is not None and self.hand_points is not None


def _text(value: str | None) -> str | None:
    value = (value or "").strip()
    # The Supabase SQL Editor exports SQL NULL as the text "null".
    return None if value.lower() in ("", "null") else value


def _number(value: str | None) -> Decimal | None:
    value = _text(value)
    return None if value is None else Decimal(value)


def load(lines: Iterable[str]) -> list[Row]:
    rows = []
    for raw in csv.DictReader(lines):
        rows.append(Row(
            exam_id=raw["exam_id"].strip(),
            exam_title=raw["exam_title"].strip(),
            submission_id=raw["submission_id"].strip(),
            criterion_id=raw["criterion_id"].strip(),
            position=int(raw["criterion_position"]),
            criterion=raw["criterion_name"].strip(),
            max_points=Decimal(raw["max_points"]),
            ai_status=_text(raw["ai_status"]),
            ai_points=_number(raw["ai_points"]),
            ai_first_at=_text(raw["ai_first_at"]),
            ai_version=" ".join(v for v in (_text(raw.get("ai_model")), _text(raw.get("ai_prompt_version"))) if v) or None,
            grader=_text(raw["grader"]),
            second_grader=(raw.get("is_second_grader") or "").strip().lower() in ("true", "t"),
            hand_points=_number(raw["hand_points"]),
            decision=_text(raw["decision"]),
            hand_updated_at=_text(raw["hand_updated_at"]),
        ))
    return rows


def _blind(row: Row) -> bool:
    if row.decision == "sheet":  # entered in the hand-grading sheet, which shows no AI scores
        return True
    # The score was last saved before any AI suggestion for this criterion existed.
    # Timestamps are ISO UTC with microseconds, so text order is time order.
    return row.hand_updated_at is not None and row.ai_first_at is not None and row.hand_updated_at < row.ai_first_at


GROUPS: tuple[tuple[str, str, Callable[[Row], bool]], ...] = (
    ("All hand scores", "Every hand score that has a supported AI score to compare with.", lambda row: True),
    ("Excluding Accept", "Leaves out scores saved with Accept, which copy the AI score by definition.",
     lambda row: row.decision != "accepted"),
    ("Blind only", "Only scores last saved before the first AI suggestion for that criterion: the fairest comparison.",
     _blind),
)


SHEET_GROUPS: tuple[tuple[str, str, Callable[[Row], bool]], ...] = (
    ("Hand-grading sheet", "Scores entered in the hand-grading sheet (`--template`), which does not show the AI scores.",
     lambda row: True),
)
SHEET_COLUMNS = ["exam_id", "submission_id", "criterion_id", "criterion_position", "criterion_name", "max_points", "points"]


def _cases(rows: list[Row]) -> dict[tuple[str, str], Row]:
    """One row per (submission, criterion), in exam, submission and criterion order."""
    cases: dict[tuple[str, str], Row] = {}
    for row in sorted(rows, key=lambda r: (int(r.exam_id), int(r.submission_id), r.position)):
        cases.setdefault((row.submission_id, row.criterion_id), row)
    return cases


def template(rows: list[Row]) -> str:
    """A blank hand-grading sheet: every (submission, criterion) of the export, without AI or saved scores."""
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(SHEET_COLUMNS)
    for row in _cases(rows).values():
        writer.writerow([row.exam_id, row.submission_id, row.criterion_id, row.position, row.criterion, fmt(row.max_points), ""])
    return out.getvalue()


def with_sheet(rows: list[Row], lines: Iterable[str]) -> list[Row]:
    """Rows for the filled sheet: each scored line paired with the export's AI score. Blank points are skipped."""
    cases = _cases(rows)
    result, seen = [], set()
    for number, raw in enumerate(csv.DictReader(lines), start=2):
        points = _number(raw.get("points"))
        if points is None:
            continue
        key = ((raw.get("submission_id") or "").strip(), (raw.get("criterion_id") or "").strip())
        base = cases.get(key)
        if base is None:
            raise ValueError(f"line {number}: submission {key[0]} criterion {key[1]} is not in the export")
        if key in seen:
            raise ValueError(f"line {number}: submission {key[0]} criterion {key[1]} is scored twice")
        if not 0 <= points <= base.max_points:
            raise ValueError(f"line {number}: points must be between 0 and {fmt(base.max_points)}")
        seen.add(key)
        result.append(dataclasses.replace(base, grader="sheet", second_grader=False, hand_points=points,
                                          decision="sheet", hand_updated_at=None))
    return result


def _bias(pairs: list[tuple]) -> str | None:
    """Mean of AI minus hand points: positive means the AI scores higher."""
    return fmt(sum((ai - hand for *_, ai, hand in pairs), Decimal(0)) / len(pairs)) if pairs else None


def summarize(rows: list[Row], keep: Callable[[Row], bool]) -> dict:
    """Per exam and grader, per criterion over all graders, and pooled over everything."""
    max_points = {row.criterion_id: row.max_points for row in rows}
    used = [row for row in rows if row.compared and keep(row)]
    by_exam = defaultdict(list)
    for row in used:
        by_exam[row.exam_id].append(row)

    graders = []
    for exam_id in sorted(by_exam, key=int):
        exam_rows = by_exam[exam_id]
        exam_max = {row.criterion_id: row.max_points for row in rows if row.exam_id == exam_id}
        pairs = [(r.submission_id, r.criterion_id, AI, r.grader, r.ai_points, r.hand_points) for r in exam_rows]
        for result in agreement(pairs, exam_max):
            grader = result["graders"][1]
            mine = [p for p in pairs if p[3] == grader]
            graders.append({"exam_id": exam_id, "grader": grader, "bias": _bias(mine), **result["overall"]})

    # Pooled: every (submission, grader) is its own item, so two graders of one submission both count.
    pooled_pairs = [(f"{r.submission_id}/{r.grader}", r.criterion_id, AI, "all", r.ai_points, r.hand_points) for r in used]
    pooled = agreement(pooled_pairs, max_points)
    criteria = []
    if pooled:
        for result in pooled[0]["criteria"]:
            mine = [p for p in pooled_pairs if p[1] == result["criterion_id"]]
            criteria.append({**result, "bias": _bias(mine)})
    overall = {**pooled[0]["overall"], "bias": _bias(pooled_pairs)} if pooled else None
    if overall:
        overall.pop("mean_total_gap")  # totals across different exams are not comparable
        overall["submissions"] = len({r.submission_id for r in used})
    return {"graders": graders, "criteria": criteria, "overall": overall}


def coverage(rows: list[Row]) -> list[dict]:
    """What the AI returned for each (submission, criterion), and how many hand scores exist, per exam."""
    result = []
    for exam_id in sorted({row.exam_id for row in rows}, key=int):
        exam = [row for row in rows if row.exam_id == exam_id]
        status = Counter({(r.submission_id, r.criterion_id): r.ai_status or "none" for r in exam}.values())
        decisions = Counter(r.decision for r in exam if r.hand_points is not None)
        result.append({
            "exam_id": exam_id, "title": exam[0].exam_title,
            "submissions": len({r.submission_id for r in exam}),
            "criteria": len({r.criterion_id for r in exam}),
            "supported": status["supported"], "unsupported": status["unsupported"],
            "failed": status["failed"], "no_ai": status["none"],
            "hand_scores": sum(decisions.values()), "accepted": decisions["accepted"],
            "overridden": decisions["overridden"], "annotated": decisions["annotated"],
            "blind": sum(1 for r in exam if r.hand_points is not None and _blind(r)),
        })
    return result


def _cell(value) -> str:
    return "—" if value is None else str(value)


def _table(headers: list[str], rows: list[list]) -> list[str]:
    lines = ["| " + " | ".join(headers) + " |", "|" + " --- |" * len(headers)]
    lines += ["| " + " | ".join(_cell(v) for v in row) + " |" for row in rows]
    return lines


def report(rows: list[Row], groups=GROUPS) -> str:
    names = {row.criterion_id: (row.exam_id, row.position, row.criterion, row.max_points) for row in rows}
    lines = ["# AI vs hand grades (task 13.6)", ""]
    lines += ["## Data", ""]
    lines += _table(
        ["Exam", "Submissions", "Criteria", "AI supported", "Unsupported", "Failed", "No AI",
         "Hand scores", "Accept", "Override", "Annotate", "Blind"],
        [[f"{c['exam_id']} {c['title']}", c["submissions"], c["criteria"], c["supported"], c["unsupported"],
          c["failed"], c["no_ai"], c["hand_scores"], c["accepted"], c["overridden"], c["annotated"], c["blind"]]
         for c in coverage(rows)])
    versions = sorted({row.ai_version for row in rows if row.ai_version})
    lines += ["", "AI model and prompt version: " + (", ".join(versions) or "none") + "."]
    for title, note, keep in groups:
        result = summarize(rows, keep)
        lines += ["", f"## {title}", "", note, ""]
        if not result["overall"]:
            lines.append("No score pairs.")
            continue
        o = result["overall"]
        lines += _table(
            ["Scope", "Items", "Submissions", "Exact", "Mean gap", "Max gap", "AI − hand", "Weighted kappa", "Mean total gap"],
            [["All exams", o["items"], o["submissions"], o["exact_agreement"], o["mean_gap"], o["max_gap"],
              o["bias"], o["weighted_kappa"], None]]
            + [[f"Exam {g['exam_id']}, {g['grader']}", g["items"], g["submissions"], g["exact_agreement"], g["mean_gap"],
                g["max_gap"], g["bias"], g["weighted_kappa"], g["mean_total_gap"]] for g in result["graders"]])
        lines += [""]
        lines += _table(
            ["Criterion", "Max", "Items", "Exact", "Mean gap", "Max gap", "AI − hand", "Weighted kappa"],
            [[f"Exam {names[c['criterion_id']][0]} #{names[c['criterion_id']][1]} {names[c['criterion_id']][2]}",
              fmt(names[c["criterion_id"]][3]), c["items"], c["exact_agreement"], c["mean_gap"], c["max_gap"],
              c["bias"], c["weighted_kappa"]] for c in result["criteria"]])
    return "\n".join(lines) + "\n"


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="agreement.py", description="Task 13.6: AI vs hand grades.")
    parser.add_argument("export", help="CSV from export.sql")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--template", action="store_true", help="print a blank hand-grading sheet")
    mode.add_argument("--hand", metavar="SHEET", help="compare with a filled hand-grading sheet")
    args = parser.parse_args(argv[1:])
    with open(args.export, newline="", encoding="utf-8-sig") as file:
        rows = load(file)
    if not rows:
        print("The export has no rows.", file=sys.stderr)
        return 1
    if args.template:
        sys.stdout.write(template(rows))
        return 0
    groups = GROUPS
    if args.hand:
        with open(args.hand, newline="", encoding="utf-8-sig") as file:
            try:
                sheet = with_sheet(rows, file)
            except ValueError as error:
                print(f"{args.hand}: {error}", file=sys.stderr)
                return 1
        if not sheet:
            print(f"{args.hand}: no points filled in", file=sys.stderr)
            return 1
        # AI-only rows keep the Data table's AI counts; the saved VIVA scores are left out.
        rows = [dataclasses.replace(r, grader=None, hand_points=None, decision=None, hand_updated_at=None)
                for r in _cases(rows).values()] + sheet
        groups = SHEET_GROUPS
    sys.stdout.write(report(rows, groups))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
