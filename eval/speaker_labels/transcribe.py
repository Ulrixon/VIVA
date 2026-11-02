"""Step 2: WhisperX transcription, word alignment and speaker diarization.

Reads work/<video>/clip.wav and writes work/<video>/utterances.json: runs of words
by the same diarization speaker, with start/end in the original video's seconds.
Diarization uses pyannote/speaker-diarization-community-1, which needs a Hugging Face
token (HF_TOKEN) from an account that accepted the model's terms.

Usage: uv run --group asr python transcribe.py [V01 ...] [--model large-v3] [--speakers 2]
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
WORK = HERE / "work"
DEVICE = "cpu"  # CTranslate2 has no Apple GPU backend
MAX_GAP = 1.0  # seconds of silence that end an utterance even when the speaker stays the same


def utterances_from(segments: list[dict], offset: float) -> list[dict]:
    """Group aligned words into same-speaker runs. Words without timestamps join the current run."""
    runs: list[dict] = []
    for word in (w for s in segments for w in s.get("words", [])):
        speaker = word.get("speaker")
        timed = "start" in word and "end" in word
        last = runs[-1] if runs else None
        same = last and (speaker is None or speaker == last["speaker"])
        if same and (not timed or word["start"] + offset - last["end"] <= MAX_GAP):
            last["text"] += " " + word["word"]
            if timed:
                last["end"] = round(word["end"] + offset, 3)
            continue
        if not timed:
            continue  # an untimed word cannot start a run
        runs.append({"speaker": speaker or "UNKNOWN", "start": round(word["start"] + offset, 3),
                     "end": round(word["end"] + offset, 3), "text": word["word"]})
    return [{"id": i, **run} for i, run in enumerate(runs, start=1)]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("videos", nargs="*")
    parser.add_argument("--model", default="large-v3")
    parser.add_argument("--speakers", type=int, default=2, help="exact speaker count passed to diarization (0 = let it decide)")
    args = parser.parse_args()
    from huggingface_hub import get_token

    # HF_TOKEN, or the token saved by `hf auth login`.
    token = os.environ.get("HF_TOKEN", "").strip() or get_token()
    if not token:
        sys.exit("No Hugging Face token: run `hf auth login` or set HF_TOKEN, after accepting the terms of "
                 "pyannote/speaker-diarization-community-1.")

    import whisperx
    from whisperx.diarize import DiarizationPipeline

    videos = args.videos or sorted(p.name for p in WORK.iterdir() if (p / "clip.wav").exists())
    asr = whisperx.load_model(args.model, DEVICE, compute_type="int8", language="en")
    align_model, align_meta = whisperx.load_align_model(language_code="en", device=DEVICE)
    diarizer = DiarizationPipeline(token=token, device=DEVICE)
    for video in videos:
        folder = WORK / video
        offset = json.loads((folder / "clip.json").read_text())["offset_seconds"]
        audio = whisperx.load_audio(str(folder / "clip.wav"))
        timings = {}
        started = time.time()
        result = asr.transcribe(audio, batch_size=4, language="en")
        timings["transcribe_s"] = round(time.time() - started, 1)
        started = time.time()
        result = whisperx.align(result["segments"], align_model, align_meta, audio, DEVICE, return_char_alignments=False)
        timings["align_s"] = round(time.time() - started, 1)
        started = time.time()
        count = {"num_speakers": args.speakers} if args.speakers else {}
        turns = diarizer(audio, **count)
        result = whisperx.assign_word_speakers(turns, result)
        timings["diarize_s"] = round(time.time() - started, 1)
        utterances = utterances_from(result["segments"], offset)
        (folder / "utterances.json").write_text(json.dumps({
            "video_id": video, "asr_model": args.model, "diarization_model": "pyannote/speaker-diarization-community-1",
            "num_speakers": args.speakers or None, "audio_seconds": round(len(audio) / 16000, 1), **timings,
            "utterances": utterances}, indent=1))
        speakers = sorted({u["speaker"] for u in utterances})
        print(f"{video}: {len(utterances)} utterances, speakers {speakers}, {timings}")


if __name__ == "__main__":
    main()
