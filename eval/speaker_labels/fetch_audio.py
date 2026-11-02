"""Step 1: download each logged video's audio and cut the scored window.

Writes work/_sources/<YouTube ID>.* (full audio, shared by logs of the same video) and
work/<video>/clip.wav (16 kHz mono, the logged turns plus PAD seconds on each side)
with clip.json holding the offset, so later steps can report times in the original
video's seconds.

Usage: uv run --group asr python fetch_audio.py [V01 ...]
"""

import argparse
import json
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from yt_dlp import YoutubeDL

import scoring

HERE = Path(__file__).parent
WORK = HERE / "work"
PAD = 5.0


def youtube_id(url: str) -> str:
    parts = urlsplit(url)
    return parts.path.strip("/") if parts.netloc == "youtu.be" else parse_qs(parts.query)["v"][0]


def video_url(url: str) -> str:
    """Canonical watch URL without tracking (si) or start-time (t) parameters."""
    return f"https://www.youtube.com/watch?v={youtube_id(url)}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("videos", nargs="*", help="video IDs, e.g. V01 (default: every log)")
    args = parser.parse_args()
    logs = sorted((HERE / "logs").glob("*.csv"))
    for path in logs:
        log = scoring.read_log(path)
        if args.videos and log.video_id not in args.videos:
            continue
        if not log.url:
            print(f"{log.video_id}: no video link in the log, skipped")
            continue
        folder = WORK / log.video_id
        folder.mkdir(parents=True, exist_ok=True)
        sources = WORK / "_sources"
        name = youtube_id(log.url)
        if not list(sources.glob(f"{name}.*")):
            options = {"format": "bestaudio/best", "outtmpl": str(sources / f"{name}.%(ext)s"), "quiet": True, "noprogress": True}
            with YoutubeDL(options) as ydl:
                ydl.download([video_url(log.url)])
        source = next(sources.glob(f"{name}.*"))
        begin, end = scoring.scored_window(log)
        offset = max(0.0, begin - PAD)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{offset}", "-to", f"{end + PAD}", "-i", str(source),
                        "-ac", "1", "-ar", "16000", str(folder / "clip.wav")], check=True)
        (folder / "clip.json").write_text(json.dumps({"video_id": log.video_id, "url": video_url(log.url),
                                                     "offset_seconds": offset, "end_seconds": end + PAD}, indent=1))
        print(f"{log.video_id}: clip {offset:.0f}s to {end + PAD:.0f}s ({end + PAD - offset:.0f}s)")


if __name__ == "__main__":
    main()
