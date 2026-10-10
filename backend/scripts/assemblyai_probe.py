"""AssemblyAI access probe: confirm the team key, model name, speaker labels,
and millisecond word timestamps.

Dry run (default) lists the checks and sends nothing. With --live it
transcribes AssemblyAI's public sample audio once per model name using
ASSEMBLYAI_API_KEY from the environment, deletes each transcript, and prints a
Markdown table for docs/integrations/assemblyai.md. It never prints the key,
request headers, or transcript text, and never sends student data.

    cd backend
    (set -a; . ./.dev.vars; set +a; uv run python scripts/assemblyai_probe.py --live)
"""

import argparse
import os
import sys
import time
from dataclasses import dataclass

import httpx

BASE_URL = "https://api.assemblyai.com/v2"
# The API reference lists universal-3-5-pro; the pricing page and architecture notes use universal-3-pro.
MODELS = ["universal-3-5-pro", "universal-3-pro"]
SAMPLE_AUDIO_URL = "https://assembly.ai/wildfires.mp3"


@dataclass
class Row:
    model: str
    used: str | None = None
    status: str = ""
    duration_s: int | None = None
    words: int = 0
    ms_timestamps: bool = False
    speakers: int = 0
    delete_status: int | None = None
    seconds: float = 0.0


def timestamps_in_ms(words, audio_duration):
    """True if word end times look like milliseconds rather than seconds."""
    if not words:
        return False
    in_range = all(w["end"] <= audio_duration * 1000 + 1000 for w in words)
    return in_range and words[-1]["end"] > audio_duration * 100


def _with_reason(status, reason):
    """Append AssemblyAI's error message (never contains the key or transcript text)."""
    return f"{status}: {str(reason)[:80]}" if reason else status


def probe_model(client, model, *, poll_interval=3.0, max_polls=100, sleep=None):
    sleep = sleep or time.sleep
    row = Row(model)
    start = time.monotonic()
    transcript_id = None
    try:
        submit = client.post(
            "/transcript",
            json={"audio_url": SAMPLE_AUDIO_URL, "speech_models": [model], "speaker_labels": True},
        )
        if submit.is_error:
            try:
                reason = submit.json().get("error")
            except ValueError:
                reason = None
            row.status = _with_reason(f"rejected HTTP {submit.status_code}", reason)
            return row
        transcript_id = submit.json()["id"]
        row.status = "timeout"
        for _ in range(max_polls):
            result = client.get(f"/transcript/{transcript_id}").raise_for_status().json()
            if result["status"] in ("completed", "error"):
                row.status = _with_reason(result["status"], result.get("error"))
                break
            sleep(poll_interval)
        if row.status == "completed":
            words = result.get("words") or []
            row.used = result.get("speech_model_used")
            row.duration_s = result.get("audio_duration")
            row.words = len(words)
            row.ms_timestamps = timestamps_in_ms(words, row.duration_s or 0)
            row.speakers = len({u["speaker"] for u in result.get("utterances") or []})
    except httpx.HTTPError as exc:
        row.status = f"failed {type(exc).__name__}"
    finally:
        if transcript_id:
            try:
                row.delete_status = client.delete(f"/transcript/{transcript_id}").status_code
            except httpx.HTTPError:
                pass  # delete_status stays None, which the report shows as not deleted
        row.seconds = round(time.monotonic() - start, 1)
    return row


def format_report(rows):
    lines = [
        "| Model requested | Model used | Status | Audio (s) | Words | ms timestamps | Speakers | Delete HTTP | Elapsed (s) |",
        "| --- | --- | --- | ---: | ---: | --- | ---: | --- | ---: |",
    ]
    lines += [
        f"| {r.model} | {r.used or '-'} | {r.status} | {r.duration_s if r.duration_s is not None else '-'} | {r.words} "
        f"| {r.ms_timestamps} | {r.speakers} | {r.delete_status or 'not deleted'} | {r.seconds} |"
        for r in rows
    ]
    return "\n".join(lines)


def main(argv=None, transport=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--live", action="store_true", help="send authenticated requests to AssemblyAI (spends credit)")
    args = parser.parse_args(argv)

    if not args.live:
        print("Dry run: no requests sent. Re-run with --live to transcribe the sample audio with:")
        for model in MODELS:
            print(f"  {model}: speaker_labels=true, then delete the transcript")
        return 0

    key = os.environ.get("ASSEMBLYAI_API_KEY", "").strip()
    if not key:
        print("Configuration error: ASSEMBLYAI_API_KEY is not set.", file=sys.stderr)
        return 2

    with httpx.Client(base_url=BASE_URL, headers={"authorization": key}, transport=transport, timeout=30) as client:
        rows = [probe_model(client, model) for model in MODELS]
    print(f"AssemblyAI base URL: {BASE_URL}")
    print(f"Sample audio: {SAMPLE_AUDIO_URL}")
    print(f"Run at: {time.strftime('%Y-%m-%d %H:%M %Z')}\n")
    print(format_report(rows))
    return 0


if __name__ == "__main__":
    sys.exit(main())
