#!/usr/bin/env python3
"""Generate the synthetic student roster used by seed_dev_data.py.

Writes database/seed_data/roster.csv with the columns email, full_name,
and sis_user_id, the same format the student-list upload accepts.

Every row is fictional. Emails use the viva.synthNN prefix and SIS IDs
use the SYNTH- prefix so the data can never be mistaken for real
students. A fixed random seed makes the output identical on every run,
so regenerating the file produces no Git diff.

Uses only the Python standard library.

    python3 database/generate_roster.py           # write the file
    python3 database/generate_roster.py --check   # fail if it is stale
"""

from __future__ import annotations

import csv
import io
import random
import sys
from pathlib import Path

ROSTER_SIZE = 60
RANDOM_SEED = 5202  # task 5.2; change only if the roster must change
OUTPUT = Path(__file__).resolve().parent / "seed_data" / "roster.csv"

FIRST_NAMES = [
    "Avery", "Blake", "Cameron", "Dakota", "Emerson", "Finley", "Gray",
    "Harper", "Indigo", "Jordan", "Kai", "Logan", "Morgan", "Noel",
    "Oakley", "Parker", "Quinn", "Reese", "Sage", "Taylor", "Umi",
    "Val", "Wren", "Xen", "Yael", "Zion",
]
LAST_NAMES = [
    "Ashford", "Brightwater", "Calloway", "Dunmore", "Eastwood",
    "Fairbanks", "Glenhaven", "Hollis", "Ivers", "Jessup", "Kingsley",
    "Lockwood", "Merriweather", "Northcott", "Oakridge", "Pembrook",
    "Quarles", "Ravenscroft", "Stillwell", "Thornbury",
]


def build_roster() -> list[dict[str, str]]:
    rng = random.Random(RANDOM_SEED)
    pairs = [(f, l) for f in FIRST_NAMES for l in LAST_NAMES]
    names = rng.sample(pairs, ROSTER_SIZE)  # sampling keeps names unique
    return [
        {
            "email": f"viva.synth{n:02d}@vt.edu",
            "full_name": f"{first} {last}",
            "sis_user_id": f"SYNTH-{n:04d}",
        }
        for n, (first, last) in enumerate(names, start=1)
    ]


def render(rows: list[dict[str, str]]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=["email", "full_name", "sis_user_id"],
                            lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()


def main() -> None:
    content = render(build_roster())
    if "--check" in sys.argv[1:]:
        current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else ""
        if current != content:
            print(f"{OUTPUT} is out of date. Run: python3 database/generate_roster.py",
                  file=sys.stderr)
            sys.exit(1)
        print(f"{OUTPUT.name} is up to date ({ROSTER_SIZE} students).")
        return
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(content, encoding="utf-8")
    print(f"Wrote {ROSTER_SIZE} synthetic students to {OUTPUT}")


if __name__ == "__main__":
    main()
