# VIVA transcriber

A self-hosted WhisperX transcription and two-speaker diarization worker. It replaces AssemblyAI (see PR #46). Recordings are not sent to any third party. Design: `docs/superpowers/specs/2026-11-05-whisperx-worker-design.md`.

## Worker

The worker has no ingress. It loads the models once, then loops:

1. `POST $VIVA_API_URL/internal/transcription/next`, with header `Authorization: Bearer $TRANSCRIPTION_WORKER_SECRET`. The reply is 204 for no work, a whole-exam job with a signed `audio_url`, or a per-question job with an ordered list of clip URLs and a combined playback destination.
2. Download the recording. The worker rejects files over 550 MiB and never follows redirects.
3. Run WhisperX, then group the words into utterances.
4. `POST .../result` with `{"submission_id", "model", "utterances": [{"id", "speaker", "start", "end", "text"}]}`, where times are in seconds. The API validates the utterances, turns them into `transcript_segments` and saves them.

After a stored transcript it polls again at once. Anything else makes it sleep for `POLL_SECONDS` first: a 204 reply, a failed `/next`, a failed job, or a rejected result. That way a fault affecting every job (a bad signer, a database outage) cannot use up every queued recording's attempts. A failed result post is retried up to 3 times if it fails on the network or with a 5xx. A 4xx is not retried. Saving the same result twice replaces it, so a retry is safe. The API's claim step counts attempts, and stops handing out a recording after 3. Failures are logged by error type only. httpx request logging is turned off, so `audio_url`, whose signature is a credential, never reaches the log.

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

## Run

```bash
uv run --group dev pytest -q                     # tests; WhisperX not needed
# Team image: no Hugging Face token needed. Log in to GHCR with a token that has read:packages.
docker run --rm --platform linux/amd64 -v viva-models:/models -v "$PWD/clip.wav:/clip.wav:ro" \
  ghcr.io/ulrixon/viva-transcriber:latest \
  uv run --no-sync python worker.py --file /clip.wav   # one local file, no API calls
```

To build it yourself, pass a read-only Hugging Face token as a build secret so the speaker model is included: `HF_TOKEN=... docker build --secret id=hf_token,env=HF_TOKEN -t viva-transcriber .` Without the secret the build still works, and the model is downloaded at startup instead (then `HF_TOKEN` must be set). The `Transcriber image` workflow uses the `HF_TOKEN` repository secret for this.

## CS Launch

The manifests are in `deploy/k8s/whisper-worker/` (one replica, a model-cache PVC, no Service or Ingress). Create the Secret by hand. Never commit it.

The image is a private GHCR package, `ghcr.io/ulrixon/viva-transcriber`. The `Transcriber image` workflow builds it on every push to `main` that changes `services/transcriber/`, and on any branch from "Run workflow" in the Actions tab. Each build is tagged `sha-<commit>`; builds from `main` also move `latest`. The CPU-only PyTorch build keeps it near 3.7 GB; the Discovery cluster has no GPUs. The cluster pulls with a classic GitHub token that has only `read:packages`, from an account with read access to the repository.

```bash
kubectl create secret docker-registry ghcr-pull --docker-server=ghcr.io \
  --docker-username=<github user> --docker-password=<read:packages token>
kubectl patch serviceaccount default -p '{"imagePullSecrets":[{"name":"ghcr-pull"}]}'
kubectl create secret generic whisper-worker \
  --from-literal=TRANSCRIPTION_WORKER_SECRET=... --from-literal=HF_TOKEN=...
kubectl apply -k deploy/k8s/whisper-worker
```

The image turns off pyannote's usage telemetry (`PYANNOTE_METRICS_ENABLED=false`), which would otherwise send each file's duration and speaker count to pyannote.

Status (probed 2026-11-06, Discovery cluster): the image from `a659911` runs in a test namespace. It downloaded and loaded every model (`huggingface.co` and `download.pytorch.org` are reachable) and holds about 3.9 GiB idle. It polls `viva-dev-api`, which returns 404 until the internal routes are deployed. Still unknown: R2 egress, the memory peak on a real recording, and real timing. One node, `rb15-re-29-2`, could not mount Ceph volumes (`rbd.csi.ceph.com not found`). If the pod sticks in `ContainerCreating` there, delete it so it reschedules.

## Model credits

The image includes [pyannote/speaker-diarization-community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) by pyannote, licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/).

A GPU needs an Endeavour project, which only CS faculty or staff can create.

## Submissions with a video for each question

The claim includes ordered `question_urls`, an `assembly_put_url` and an `assembled_url`. FFmpeg normalizes the clips on Discovery, including mixed video formats and clips without audio, then joins them in exam order. The worker uploads the combined MP4 using a create-only signed PUT and runs WhisperX on that same timeline. A retry reuses the stored MP4. Individual clips stay available to the student and grader while this job runs. Roll out the worker image before enabling per-question submissions in the API.
