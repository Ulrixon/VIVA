# CS Launch nodes are x86_64.
FROM --platform=linux/amd64 python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.9.7 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY worker.py ./
# Non-root, so the CS Launch Deployment can set runAsNonRoot. ARC_API_KEY and
# GRADING_WORKER_SECRET come from a Kubernetes Secret at run time, never from the image.
RUN useradd -u 1000 -m app
USER 1000
CMD ["uv", "run", "--no-sync", "python", "worker.py"]
