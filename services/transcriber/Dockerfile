# CS Launch nodes are x86_64; torchcodec has no linux/aarch64 wheel.
FROM --platform=linux/amd64 python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.9.7 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --group asr
COPY app.py utterances.py ./
# Mount a volume here so model downloads survive restarts.
ENV HF_HOME=/models
EXPOSE 8080
CMD ["uv", "run", "--no-sync", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080"]
