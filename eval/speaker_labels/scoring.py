"""Speaker-label accuracy against the mock-exam speaker logs (task 10.6).

Standard library only, so it runs and is tested without WhisperX or ARC.

Ground truth is a log CSV (logs/V01.csv): one row per turn with Speaker
(Interviewer or Candidate) and h:mm:ss Start/End. A turn without an end time
is left out. The hypothesis is a list of segments with start/end in seconds
of the original video, a diarization speaker ID and, after the ARC step, a
role.

Scoring is on a 0.1 s grid between the first scored turn's start and the
last one's end. Frames within `collar` seconds of a ground-truth speaker
change are not scored, because the log's boundaries are estimated from
caption lines. A pause between hypothesis segments goes to the nearer segment
(see label_frames); frames before the first or after the last count as missed.
"""

import csv
import itertools
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

ROLES = ("Interviewer", "Candidate")
STEP = 0.1
MISSED = "(none)"


@dataclass(frozen=True)
class Turn:
    number: int
    role: str
    start: float
    end: float


@dataclass(frozen=True)
class Log:
    video_id: str
    url: str | None
    turns: list[Turn]
    skipped: list[int]  # turn numbers left out for a missing time
    excluded: list[Turn] = ()  # timed rows that are neither role, e.g. "Silence (prep)" or "Host (sponsor ad)"


def seconds(text: str) -> float:
    """Parse h:mm:ss, m:ss or ss into seconds."""
    total = 0.0
    for part in text.strip().split(":"):
        total = total * 60 + float(part)
    return total


def read_log(path: Path) -> Log:
    """Read a log CSV. Rows whose Speaker is not a role are kept out of scoring."""
    turns, skipped, excluded, url, video_id = [], [], [], None, path.stem
    with path.open(newline="", encoding="utf-8-sig") as file:
        for row in csv.reader(file):
            if not row or not any(cell.strip() for cell in row):
                continue
            first = row[0].strip()
            if first.startswith("http"):
                url = first
                continue
            if first == "Video ID":
                continue
            video_id = first
            number, role, start, end = int(float(row[1])), row[2].strip(), row[3].strip(), row[4].strip()
            if not role:
                raise ValueError(f"{path.name} turn {number}: no speaker")
            if not start or not end:
                skipped.append(number)
                continue
            turn = Turn(number, role, seconds(start), seconds(end))
            (turns if role in ROLES else excluded).append(turn)
    turns.sort(key=lambda t: t.start)
    for earlier, later in itertools.pairwise(sorted(turns + excluded, key=lambda t: t.start)):
        if later.start < earlier.end:
            raise ValueError(f"{path.name}: turns {earlier.number} and {later.number} overlap")
    return Log(video_id, url, turns, skipped, excluded)


def scored_window(log: Log) -> tuple[float, float]:
    return log.turns[0].start, log.turns[-1].end


@dataclass(frozen=True)
class Frames:
    """Per-frame truth, with None for frames excluded by the collar or a gap."""
    times: list[float]
    truth: list[str | None]
    turn: list[int | None]


def truth_frames(log: Log, collar: float) -> Frames:
    begin, end = scored_window(log)
    changes = [b.start for a, b in itertools.pairwise(log.turns) if a.role != b.role]
    count = round((end - begin) / STEP)
    times = [begin + (i + 0.5) * STEP for i in range(count)]
    truth, turn = [], []
    for t in times:
        owner = next((x for x in log.turns if x.start <= t < x.end), None)
        near_change = any(abs(t - c) < collar for c in changes)
        keep = owner is not None and not near_change
        truth.append(owner.role if keep else None)
        turn.append(owner.number if keep else None)
    return Frames(times, truth, turn)


def label_frames(times: list[float], segments: list[dict], key: str) -> list[str]:
    """Label each frame with segments[key]; the latest-starting segment wins an overlap.

    The logs are turn-level (a turn includes its pauses) while WhisperX segments
    cover only spoken words, so a pause between two segments goes to the nearer
    one: all of it when both have the same label, split at its midpoint otherwise.
    Frames before the first or after the last segment stay MISSED.
    """
    ordered = [s for s in sorted(segments, key=lambda s: s["start"]) if s.get(key) is not None]
    labels = []
    for t in times:
        value, before, after = MISSED, None, None
        for segment in ordered:
            if segment["start"] > t:
                after = segment
                break
            if t < segment["end"]:
                value = str(segment[key])
            elif before is None or segment["end"] >= before["end"]:
                before = segment
        if value == MISSED and before is not None and after is not None:
            middle = (before["end"] + after["start"]) / 2
            value = str(before[key] if t < middle else after[key])
        labels.append(value)
    return labels


def best_speaker_mapping(truth: list[str | None], speakers: list[str]) -> dict[str, str]:
    """One-to-one speaker-to-role mapping with the most matching frames (unmapped speakers score as wrong)."""
    ids = sorted({s for s in speakers if s != MISSED})
    pairs = Counter((s, r) for s, r in zip(speakers, truth) if r is not None and s != MISSED)
    best, best_score = {}, -1
    for chosen in itertools.permutations(ids, min(len(ids), len(ROLES))):
        for roles in itertools.permutations(ROLES, len(chosen)):
            mapping = dict(zip(chosen, roles))
            score = sum(pairs[(s, r)] for s, r in mapping.items())
            if score > best_score:
                best, best_score = mapping, score
    return best


def accuracy_report(frames: Frames, predicted: list[str]) -> dict:
    """Time-weighted accuracy, confusion in seconds and per-turn majority accuracy."""
    scored = [(r, p, n) for r, p, n in zip(frames.truth, predicted, frames.turn) if r is not None]
    correct = sum(r == p for r, p, _ in scored)
    confusion = Counter((r, p) for r, p, _ in scored)
    by_turn: dict[int, Counter] = {}
    turn_role: dict[int, str] = {}
    for r, p, n in scored:
        by_turn.setdefault(n, Counter())[p] += 1
        turn_role[n] = r
    turns_correct = [n for n, votes in by_turn.items() if votes.most_common(1)[0][0] == turn_role[n]]
    return {
        "scored_seconds": round(len(scored) * STEP, 1),
        "time_accuracy": round(correct / len(scored), 4) if scored else None,
        "missed_seconds": round(sum(p == MISSED for _, p, _ in scored) * STEP, 1),
        "confusion_seconds": {f"{r} -> {p}": round(c * STEP, 1) for (r, p), c in sorted(confusion.items())},
        "turns_scored": len(by_turn),
        "turns_correct": len(turns_correct),
        "turn_accuracy": round(len(turns_correct) / len(by_turn), 4) if by_turn else None,
        "wrong_turns": sorted(set(by_turn) - set(turns_correct)),
    }


def segment_reference_roles(frames: Frames, segments: list[dict]) -> list[str | None]:
    """The truth role covering most of each segment's scored frames (None if it has none)."""
    result = []
    for segment in segments:
        votes = Counter(r for t, r in zip(frames.times, frames.truth)
                        if r is not None and segment["start"] <= t < segment["end"])
        result.append(votes.most_common(1)[0][0] if votes else None)
    return result


def llm_report(frames: Frames, segments: list[dict]) -> dict:
    """ARC step alone: did each segment get the role its own audio mostly belongs to?"""
    reference = segment_reference_roles(frames, segments)
    weight = correct = 0.0
    wrong = []
    for segment, ref in zip(segments, reference):
        if ref is None:
            continue
        length = segment["end"] - segment["start"]
        weight += length
        if segment.get("role") == ref:
            correct += length
        else:
            wrong.append({"start": segment["start"], "expected": ref, "got": segment.get("role")})
    return {"segments_scored": sum(r is not None for r in reference),
            "time_accuracy": round(correct / weight, 4) if weight else None, "wrong_segments": wrong}


def score_video(log: Log, segments: list[dict], collar: float) -> dict:
    """All metrics for one video. Segments need start, end, speaker and (optionally) role."""
    frames = truth_frames(log, collar)
    speakers = label_frames(frames.times, segments, "speaker")
    mapping = best_speaker_mapping(frames.truth, speakers)
    diarization = accuracy_report(frames, [mapping.get(s, s) for s in speakers])
    report = {"video_id": log.video_id, "collar_seconds": collar, "skipped_turns": log.skipped,
              "excluded_turns": [f"{t.number} {t.role}" for t in log.excluded],
              "speaker_ids": sorted({s for s in speakers if s != MISSED}),
              "diarization": diarization | {"mapping": mapping}}
    if any("role" in s for s in segments):
        report["end_to_end"] = accuracy_report(frames, label_frames(frames.times, segments, "role"))
        report["llm_only"] = llm_report(frames, segments)
    return report
