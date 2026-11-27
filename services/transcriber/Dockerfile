# CS Launch nodes are x86_64; torchcodec has no linux/aarch64 wheel.
FROM --platform=linux/amd64 python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.9.7 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --group asr
# Bake in the gated pyannote speaker model (CC-BY-4.0, 33 MB) so runs need no HF_TOKEN.
# The token arrives as a BuildKit secret and is never stored in a layer; without it this step is skipped.
RUN --mount=type=secret,id=hf_token,required=false \
    if [ -s /run/secrets/hf_token ]; then \
      HF_TOKEN="$(cat /run/secrets/hf_token)" uv run --no-sync python -c "from huggingface_hub import snapshot_download; snapshot_download('pyannote/speaker-diarization-community-1', local_dir='/opt/pyannote/speaker-diarization-community-1')"; \
    fi
COPY worker.py utterances.py question_video.py ./
# Non-root, so the CS Launch Deployment can set runAsNonRoot.
# Only the model cache is written at runtime; chown of /app would copy the whole venv into a new layer.
RUN useradd -u 1000 -m app && mkdir -p /models && chown app /models
USER 1000
# Mount a volume here so model downloads survive restarts.
ENV HF_HOME=/models TORCH_HOME=/models/torch
# pyannote 4 sends each diarized file's duration and speaker count to otel.pyannote.ai by default.
ENV PYANNOTE_METRICS_ENABLED=false
CMD ["uv", "run", "--no-sync", "python", "worker.py"]
