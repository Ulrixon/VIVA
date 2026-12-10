# VIVA transcriber

This worker runs WhisperX on CS Launch to produce timestamped, speaker-labeled transcripts of oral exams. It reads private R2 recordings through short-lived signed links and sends the result to the VIVA API. [Worker API contract](../../docs/api/transcription-jobs-contract.md) · [Original worker design](../../docs/superpowers/specs/2026-11-05-whisperx-worker-design.md)

## Worker

The worker has no ingress. It loads the models once, then loops:

1. `POST $VIVA_API_URL/internal/transcription/next`, with header `Authorization: Bearer $TRANSCRIPTION_WORKER_SECRET`. The reply is 204 for no work, a whole-exam job with a signed `audio_url`, or a per-question job with an ordered list of clip URLs and a combined playback destination.
2. Download the recording. The worker rejects files over 550 MiB and never follows redirects.
3. Run WhisperX, then group the words into utterances.
4. `POST .../result` with `{"submission_id", "model", "utterances": [{"id", "speaker", "start", "end", "text"}]}`, where times are in seconds. The API validates the utterances, turns them into `transcript_segments` and saves them.

After storing a transcript, the worker polls again immediately. An empty queue (HTTP 204), a failed claim or job, or a rejected result delays the next poll by `POLL_SECONDS`. The worker makes up to three attempts to post a result after a network or 5xx error and stops immediately on a 4xx. Posting the same transcript again replaces it. The API counts claims and stops handing out a recording after three attempts. Logs record error types and, when available, HTTP status codes. The worker turns off httpx request logging to keep signed audio URLs out of logs.

If the models fail to load at startup (for example, Hugging Face is down), the process exits instead of claiming jobs, and Kubernetes restarts it.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `VIVA_API_URL` | none (required) | VIVA API base URL |
| `TRANSCRIPTION_WORKER_SECRET` | none (required) | Shared secret, also set on the API |
| `HF_TOKEN` | none | Not needed with the GHCR image, which includes the speaker model. A local build without it needs a token from an account that accepted the `pyannote/speaker-diarization-community-1` terms |
| `DIARIZE_MODEL_DIR` | `/opt/pyannote/speaker-diarization-community-1` | Speaker model folder; if it is missing, the model is downloaded from Hugging Face |
| `WHISPER_MODEL` | `large-v3` | Smaller models (`medium`, `small`) use less RAM and time |
| `DEVICE` | `cpu` | `cuda` also needs a CUDA PyTorch build; the image installs the CPU-only one |
| `OMP_NUM_THREADS` | unset: speech-to-text 4, PyTorch all cores | CPU threads for every model step; match the Deployment's CPU request |
| `POLL_SECONDS` | `30` | Wait between polls when there is no work |

## Test and run locally

From the repository root, use uv with Python 3.12 or 3.13. The unit suite runs without the WhisperX model group. Install ffmpeg and ffprobe to include the media assembly integration test.

```sh
cd services/transcriber
uv run --locked --group dev pytest -q
```

To transcribe a single local file, sign in to GHCR with read access to the image. Set the source path below to a synthetic recording. File mode writes utterances as JSON and makes no VIVA API calls. The first run may download and cache model files.

```sh
docker run --rm --platform linux/amd64 \
  -v viva-models:/models -v "$PWD/clip.wav:/clip.wav:ro" \
  ghcr.io/ulrixon/viva-transcriber:latest \
  uv run --no-sync python worker.py --file /clip.wav
```

To build the image from `services/transcriber/`, supply a read-only `HF_TOKEN` from an account that has accepted the speaker model terms and run:

```sh
docker build --secret id=hf_token,env=HF_TOKEN -t viva-transcriber .
```

The Dockerfile uses a BuildKit secret to include the speaker model. A build without it downloads the model at startup and needs runtime Hugging Face access. The image disables pyannote usage telemetry.

## Deploy to CS Launch

The [image workflow](../../.github/workflows/transcriber-image.yml) publishes `ghcr.io/ulrixon/viva-transcriber:sha-<commit>` for matching changes to `main` and on manual dispatch. Main builds also update `latest`. It builds the image without running the unit tests. The [Kubernetes manifests](../../deploy/k8s/whisper-worker/) configure a single CPU worker, a model-cache PVC, and no public ingress.

In the intended CS Launch namespace, configure the `whisper-worker` Secret with the same `TRANSCRIPTION_WORKER_SECRET` as the API, and configure private GHCR pull access on the service account. Provide `HF_TOKEN` at runtime only if the image needs to download the gated speaker model. From the repository root, set `VIVA_NAMESPACE` to that namespace before running:

```sh
kubectl -n "$VIVA_NAMESPACE" apply -k deploy/k8s/whisper-worker
kubectl -n "$VIVA_NAMESPACE" rollout status deployment/whisper-worker
kubectl -n "$VIVA_NAMESPACE" logs deployment/whisper-worker --tail=50
```

For a new image behind the same `latest` tag, initiate a rollout with `kubectl -n "$VIVA_NAMESPACE" rollout restart deployment/whisper-worker`, then check status. If a pod cannot start, inspect the Kubernetes events for image pull, volume mount or model download errors. To verify the full runtime path, check that a synthetic submitted recording reaches a saved transcript. API health and image-build status do not cover this step.

## Model credits

The image includes [pyannote/speaker-diarization-community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) by pyannote, licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/).

## Submissions with a video for each question

The claim includes ordered `question_urls`, an `assembly_put_url` and an `assembled_url`. FFmpeg normalizes the clips on Discovery, including mixed video formats and clips without audio, then joins them in exam order. The worker uploads the combined MP4 using a create-only signed PUT and runs WhisperX on that same timeline. A retry reuses the stored MP4. Individual clips stay available to the student and grader while this job runs. Roll out the worker image before enabling per-question submissions in the API.
