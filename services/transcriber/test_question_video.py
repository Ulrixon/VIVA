import io
import json
import shutil
import subprocess
from pathlib import Path

import httpx
import pytest

from question_video import assemble


@pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="needs the worker's FFmpeg tools")
def test_assemble_mixed_question_formats_and_transcribe_the_stored_timeline(tmp_path, monkeypatch):
    def ff(*args):
        return subprocess.check_output(["ffmpeg", "-loglevel", "error", "-y", *args])

    first, second = tmp_path / "first.webm", tmp_path / "second.mp4"
    ff("-f", "lavfi", "-i", "color=red:s=80x64:r=12:d=0.5", "-c:v", "libvpx-vp9", str(first))
    ff("-f", "lavfi", "-i", "color=blue:s=64x80:r=20:d=0.5", "-f", "lavfi", "-i", "sine=f=800:d=0.5",
       "-c:v", "libx264", "-c:a", "aac", str(second))
    uploaded = {}
    def put(url, *, headers, content, timeout):
        assert headers["If-None-Match"] == "*" and headers["Content-Type"] == "video/mp4"
        uploaded["combined"] = content.read()
        return httpx.Response(200, request=httpx.Request("PUT", "https://example.invalid"))
    def download(url, dest, max_bytes, *, missing_ok=False):
        if missing_ok and url not in uploaded:
            return False
        data = uploaded[url] if url in uploaded else Path(url).read_bytes()
        assert len(data) <= max_bytes
        dest.write(data); dest.flush()
        return True
    monkeypatch.setattr("question_video.httpx.put", put)
    job = {"question_urls": [str(first), str(second)], "assembled_url": "combined", "assembly_put_url": "write"}
    result = tmp_path / "answers.mp4"
    with result.open("w+b") as target:
        assemble(job, target, download, 500 * 1024**2)
    assert result.read_bytes() == uploaded["combined"]
    info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type",
                                               "-of", "json", result]))
    assert 0.95 <= float(info["format"]["duration"]) < 1.35
    assert {s["codec_type"] for s in info["streams"]} == {"video", "audio"}
    for timestamp, channel in [("0.2", 0), ("0.8", 2)]:
        pixel = ff("-ss", timestamp, "-i", str(result), "-vf", "crop=2:2,scale=1:1", "-vframes", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")
        assert pixel[channel] > 150 and pixel[2 - channel] < 40
    # Cached retry uses the first successful writer's exact bytes.
    cached = io.BytesIO()
    assemble(job, cached, download, 500 * 1024**2)
    assert cached.getvalue() == uploaded["combined"]
