"""Step 0: export each sheet of the speaker-log workbook to logs/<sheet>.csv.

Times stored as Excel times become h:mm:ss; empty rows are dropped. The video link
row is kept as the last row, as in the hand-made V01.csv.

Usage: uv run --group logs python import_logs.py ["VIVA Mock Oral Exams.xlsx"]
"""

import csv
import datetime
import sys
from pathlib import Path

import openpyxl

HERE = Path(__file__).parent


def cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime.time):
        return f"{value.hour}:{value.minute:02d}:{value.second:02d}"
    if isinstance(value, datetime.timedelta):
        total = int(value.total_seconds())
        return f"{total // 3600}:{total % 3600 // 60:02d}:{total % 60:02d}"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def main() -> None:
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "VIVA Mock Oral Exams.xlsx"
    book = openpyxl.load_workbook(source, data_only=True)
    for sheet in book.worksheets:
        rows = [[cell(v) for v in row[:9]] for row in sheet.iter_rows(values_only=True)]
        rows = [r for r in rows if any(r)]
        links = [r for r in rows if r[0].startswith("http")]
        body = [r for r in rows if not r[0].startswith("http")]
        body[0] = body[0][:8] + ["Notes"]  # some sheets leave the last header empty
        out = HERE / "logs" / f"{sheet.title}.csv"
        with out.open("w", newline="", encoding="utf-8") as file:
            csv.writer(file, lineterminator="\n").writerows(body + links)
        print(f"{sheet.title}: {len(body) - 1} turns -> {out.relative_to(HERE)}")


if __name__ == "__main__":
    main()
