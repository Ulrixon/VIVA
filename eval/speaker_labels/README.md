# Speaker-label accuracy (task 10.6)

The [November 2 evaluation](RESULTS.md) compares ten hand-annotated excerpts from four mock oral-exam videos. To check the scoring code without model downloads or credentials, run `python3 -m unittest discover -s eval/speaker_labels` from the repository root.

This evaluation runs WhisperX and asks VT ARC to assign interviewer and candidate roles. The [application transcription service](../../services/transcriber/README.md) documents the deployed worker interface.

```
YouTube mock exam → WhisperX (transcript + SPEAKER_00/01) → VT ARC LLM (Interviewer / Candidate) → compare with logs/*.csv
```

## Inputs

The source is the workbook `VIVA Mock Oral Exams.xlsx`, one sheet per log (V01–V10, cut from four YouTube videos). `import_logs.py` exports each sheet to `logs/<sheet>.csv`: one row per turn, `Speaker` is `Interviewer` or `Candidate`, `Start`/`End` are `h:mm:ss` in the video, and the last row holds the YouTube link.

- A turn without an end time is left out of scoring.
- Rows whose `Speaker` is something else (V02's `Silence (prep)` and `Host (sponsor ad)`) are not scored.
- Neighbouring logs of the same video share their edge turn (for example turn 24 is in both V02 and V03), so totals count those turns twice.

## Setup

1. Install ffmpeg (for example, `brew install ffmpeg` on macOS) and uv. This evaluation specifies Python 3.12 or 3.13.
2. From `eval/speaker_labels/`, run `uv sync --locked --group asr --group llm --group logs`. Allow about 1 GB for dependencies and 3.5 GB for the first model download.
3. Hugging Face: accept the terms of [pyannote/speaker-diarization-community-1](https://huggingface.co/pyannote/speaker-diarization-community-1), create a read token, and run `uv run --group asr hf auth login` (or set `HF_TOKEN`).
4. VT ARC: personal key from llm.arc.vt.edu (Settings > Account > API keys) in `backend/.dev.vars` as `ARC_API_KEY=...`, and connect to the VT VPN.

Never commit or paste tokens. `pyannote` warns that `torchcodec` cannot load with FFmpeg 8 or later; that is harmless here because WhisperX passes audio to it in memory.

## Run the evaluation

Run these commands from `eval/speaker_labels/`. The ground-truth CSVs are already tracked. Regenerate them when the source workbook changes.

```sh
uv run --group logs python import_logs.py       # logs/V01.csv … from the workbook
uv run --group asr python fetch_audio.py        # work/<video>/clip.wav
uv run --group asr python transcribe.py         # work/<video>/utterances.json (slow on CPU)
uv run --group llm python label_roles.py        # work/<video>/roles-gpt-oss-120b-run1..3.json
python3 report.py                               # Markdown tables; detail in work/report.json
python3 -m unittest discover -s .               # scoring tests (no models needed)
```

Each script takes video IDs (`V01 V02`) to limit the run. `work/` is Git-ignored and can be rebuilt.

## What the numbers mean

- **Time accuracy**: share of the logged turn time (0.1 s frames) labeled with the right role. The logs are turn-level, so a turn includes its pauses, while WhisperX marks only spoken words. A pause between two WhisperX utterances is therefore given to the nearer one (all of it when both have the same label, split at the midpoint otherwise). Logged time before the first or after the last utterance counts as wrong ("missed").
- **Collar**: frames within ±N s of a logged speaker change are not scored, because the logs' boundaries are estimated from caption lines. The report shows ±0, ±1 and ±2 s.
- **Turns correct**: a logged turn is correct when most of its scored time has the right role.
- **WhisperX diarization**: speaker IDs have no meaning, so each is mapped one to one to the role it agrees with most. This isolates diarization errors.
- **End to end**: the roles ARC assigned, compared directly. This is the number that matters for VIVA.
- **ARC step alone**: each WhisperX utterance is compared with the role covering most of its own audio. A boundary error (an utterance that spans a speaker change) is not charged to ARC, but an utterance whose speaker ID is wrong is, since ARC sees the text and could correct it.

ARC runs at temperature 0 three times; the report shows the mean and the range.

## Limits

- Ground-truth times are estimates (see each log's `Boundary precision` column), so use ±1 s as the headline. ±2 s drops most 1–2 s turns from scoring and overstates accuracy on short answers.
- WhisperX runs on CPU here (Apple M1, 8 GB): about 2 minutes of processing per minute of audio and up to 4.3 GB of memory. The recorded timings describe that machine.
- The diarizer is told there are exactly two speakers (`--speakers 2`); use `--speakers 0` to let it decide.
