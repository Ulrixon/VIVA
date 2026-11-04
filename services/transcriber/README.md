# VIVA transcriber

Self-hosted WhisperX transcription and two-speaker diarization (replaces AssemblyAI, see PR #46). The VIVA backend sends a signed recording URL; the service downloads it, transcribes it and returns utterances. Recordings are not sent to any third party.

## API

- `GET /health` → `{"ok": true}`
- `POST /transcribe`, header `Authorization: Bearer $TRANSCRIBER_TOKEN`, body `{"audio_url": "https://..."}` →
  `{"model": "large-v3", "utterances": [{"id", "speaker", "start", "end", "text"}]}` (seconds).
  Errors: 401 bad token, 422 non-HTTPS URL, 502 download failed or over 550 MiB, 503 busy (`Retry-After: 60`).

One transcription runs at a time; a second request gets 503 instead of waiting. A request blocks until it finishes (about 2× the recording length on CPU, measured in task 10.6), so callers need a long timeout.

## Configuration

| Variable | Default | |
|---|---|---|
| `TRANSCRIBER_TOKEN` | none (required) | shared secret with the backend |
| `HF_TOKEN` | none | Hugging Face token whose account accepted `pyannote/speaker-diarization-community-1` terms |
| `WHISPER_MODEL` | `large-v3` | smaller models (`medium`, `small`) use less RAM and time |
| `DEVICE` | `cpu` | `cuda` on a GPU node |

## Run

```bash
uv run --group dev pytest -q                     # tests, no WhisperX needed
docker build -t viva-transcriber .
docker run -p 8080:8080 -e TRANSCRIBER_TOKEN=... -e HF_TOKEN=... -v viva-models:/models viva-transcriber
```

## CS Launch status

Not deployed. Unknown until probed (plan Task 6): Discovery project CPU/RAM quota (needs about 6 GiB), outbound access to huggingface.co and R2, real timing. GPU needs an Endeavour project, which only CS faculty/staff can create.
