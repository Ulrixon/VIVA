# CS Launch nodes are x86_64; torchcodec has no linux/aarch64 wheel.
FROM --platform=linux/amd64 python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.9.7 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --group asr
COPY worker.py utterances.py ./
# Non-root, so the CS Launch Deployment can set runAsNonRoot.
# Only the model cache is written at runtime; chown of /app would copy the whole venv into a new layer.
RUN useradd -u 1000 -m app && mkdir -p /models && chown app /models
USER 1000
# Mount a volume here so model downloads survive restarts.
ENV HF_HOME=/models TORCH_HOME=/models/torch
# pyannote 4 sends each diarized file's duration and speaker count to otel.pyannote.ai by default.
ENV PYANNOTE_METRICS_ENABLED=false
CMD ["uv", "run", "--no-sync", "python", "worker.py"]
