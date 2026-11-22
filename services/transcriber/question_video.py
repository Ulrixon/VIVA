"""Build one grading timeline from immutable question clips in saved exam order."""
import json
import math
import subprocess
import tempfile
from pathlib import Path

import httpx


def local_media(command, directory):
    return subprocess.run(command, cwd=directory, check=True, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=3600).stdout


def normalize(source, output, directory):
    # Camera WebM often has no duration header. Remux locally to measure its actual packets.
    base = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file", "-format_whitelist", "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2"]
    local_media([*base, "-i", source, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "timed.mkv"], directory)
    info = json.loads(local_media(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type",
                                   "-of", "json", "timed.mkv"], directory))
    duration = float(info["format"]["duration"])
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("Empty question video")
    # Match the audio and video tails to the same frame boundary before concatenating.
    seconds = str(math.ceil(duration * 24) / 24)
    has_audio = any(s["codec_type"] == "audio" for s in info["streams"])
    audio = [] if has_audio else ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
    scale = "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,tpad=stop_mode=clone:stop_duration=" + seconds
    local_media(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", "timed.mkv", *audio,
                 "-map", "0:v:0", "-map", "0:a:0" if has_audio else "1:a:0", "-vf", scale,
                 "-af", "aresample=48000:async=1:first_pts=0,apad", "-t", seconds, "-ac", "2", "-ar", "48000",
                 "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                 "-c:a", "aac", "-b:a", "96k", output], directory)


def assemble(job, destination, download, max_bytes):
    """A competing/retried job always transcribes the bytes actually available to the grader."""
    # The encoded playback copy may be larger than its input clips. R2 already holds
    # it when only WhisperX or transcript persistence failed on a previous attempt.
    output_limit = 5 * 1024**3  # R2 single-PUT limit
    if download(job["assembled_url"], destination, max_bytes=output_limit, missing_ok=True):
        return
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        files = []
        total = 0
        for i, url in enumerate(job["question_urls"]):
            with (root / "source.media").open("wb") as source:
                download(url, source, max_bytes=max_bytes - total)
                total += source.tell()
            if total > max_bytes:
                raise ValueError("Question videos exceed the exam limit")
            name = f"clip-{i}.mp4"
            normalize("source.media", name, directory)
            files.append(f"file '{name}'\n")
        (root / "order.txt").write_text("".join(files), encoding="ascii")
        local_media(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "concat", "-safe", "1", "-i", "order.txt",
                     "-c", "copy", "-movflags", "+faststart", destination.name], directory)
        destination.seek(0)
        # A streaming upload from disk, separate from the authenticated internal API client.
        size = Path(destination.name).stat().st_size
        headers = {"Content-Type": "video/mp4", "If-None-Match": "*", "Content-Length": str(size)}
        with open(destination.name, "rb") as combined:
            reply = httpx.put(job["assembly_put_url"], headers=headers, content=combined, timeout=300)
        if reply.status_code == 412:
            destination.seek(0)
            destination.truncate()
            download(job["assembled_url"], destination, max_bytes=output_limit)
        else:
            reply.raise_for_status()
