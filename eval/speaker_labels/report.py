"""Step 4: score every video and print a Markdown report.

For each log with work/<video>/utterances.json, scores WhisperX diarization alone and,
for every roles-<model>-run<k>.json, the ARC roles end to end and the ARC step alone,
at collars of 0, 1 and 2 seconds. Totals weight each video by its scored seconds.
Writes the full detail to work/report.json.

Usage: python3 report.py [--model gpt-oss-120b]
"""

import argparse
import json
import statistics
from pathlib import Path

import scoring

HERE = Path(__file__).parent
WORK = HERE / "work"
COLLARS = (0.0, 1.0, 2.0)


def pct(value):
    return "n/a" if value is None else f"{value * 100:.1f}%"


def weighted(reports: list[dict]) -> float | None:
    rows = [r for r in reports if r and r.get("time_accuracy") is not None]
    seconds = sum(r["scored_seconds"] for r in rows)
    return sum(r["time_accuracy"] * r["scored_seconds"] for r in rows) / seconds if seconds else None


def turns(reports: list[dict]) -> tuple[int, int]:
    return sum(r["turns_correct"] for r in reports), sum(r["turns_scored"] for r in reports)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="gpt-oss-120b")
    args = parser.parse_args()
    detail, lines = [], []
    videos = []
    for path in sorted((HERE / "logs").glob("*.csv")):
        log = scoring.read_log(path)
        folder = WORK / log.video_id
        if not (folder / "utterances.json").exists():
            print(f"{log.video_id}: no utterances.json yet, skipped")
            continue
        asr = json.loads((folder / "utterances.json").read_text())
        runs = [json.loads(p.read_text())["utterances"] for p in sorted(folder.glob(f"roles-{args.model}-run*.json"))]
        videos.append((log, asr, runs))
    if not videos:
        return

    first = videos[0][1]
    lines.append(f"ASR `{first['asr_model']}`, diarization `{first['diarization_model']}` "
                 f"(speakers fixed to {first['num_speakers'] or 'auto'}), roles by ARC `{args.model}`.\n")
    for collar in COLLARS:
        diar, e2e_runs, llm_runs = [], {}, {}
        for log, asr, runs in videos:
            d = scoring.score_video(log, asr["utterances"], collar)
            diar.append(d["diarization"])
            row = {"video_id": log.video_id, "collar": collar, "diarization": d["diarization"], "runs": []}
            for k, utterances in enumerate(runs, start=1):
                r = scoring.score_video(log, utterances, collar)
                e2e_runs.setdefault(k, []).append(r["end_to_end"])
                llm_runs.setdefault(k, []).append(r["llm_only"] | {"scored_seconds": r["end_to_end"]["scored_seconds"]})
                row["runs"].append({"run": k, "end_to_end": r["end_to_end"], "llm_only": r["llm_only"]})
            detail.append(row)
        correct, total = turns(diar)
        lines.append(f"### Collar ±{collar:g} s — {len(videos)} video(s), {sum(r['scored_seconds'] for r in diar):.0f} s scored\n")
        lines.append("| Measure | Time accuracy | Turns correct |")
        lines.append("| --- | --- | --- |")
        lines.append(f"| WhisperX diarization (best speaker→role mapping) | {pct(weighted(diar))} | {correct}/{total} |")
        if e2e_runs:
            e2e = [weighted(v) for v in e2e_runs.values()]
            llm = [weighted(v) for v in llm_runs.values()]
            spread = lambda xs: f"{pct(statistics.mean(xs))} (runs {pct(min(xs))}–{pct(max(xs))})"
            tc = [turns(v) for v in e2e_runs.values()]
            lines.append(f"| End to end: WhisperX + ARC roles | {spread(e2e)} | "
                         f"{', '.join(f'{c}/{t}' for c, t in tc)} |")
            lines.append(f"| ARC step alone (vs. each utterance's majority role) | {spread(llm)} | — |")
        lines.append("")
    lines.append("Per video (collar ±2 s, run 1):\n")
    lines.append("| Video | Scored s | Diarization | End to end | Wrong turns | Missed s |")
    lines.append("| --- | --- | --- | --- | --- | --- |")
    for row in (r for r in detail if r["collar"] == COLLARS[-1]):
        run1 = row["runs"][0]["end_to_end"] if row["runs"] else None
        d = row["diarization"]
        lines.append(f"| {row['video_id']} | {d['scored_seconds']:.0f} | {pct(d['time_accuracy'])} | "
                     f"{pct(run1['time_accuracy']) if run1 else 'n/a'} | {run1['wrong_turns'] if run1 else d['wrong_turns']} | "
                     f"{(run1 or d)['missed_seconds']:.1f} |")
    WORK.mkdir(exist_ok=True)
    (WORK / "report.json").write_text(json.dumps(detail, indent=1))
    print("\n".join(lines))


if __name__ == "__main__":
    main()
