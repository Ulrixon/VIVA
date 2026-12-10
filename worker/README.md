# Background jobs

The running job consumers live in [services/transcriber](../services/transcriber/README.md) and [services/grader](../services/grader/README.md). On CS Launch they poll the [VIVA API](../backend/README.md) for WhisperX transcription, preliminary scoring and draft feedback jobs. Each service README includes its local test and Kubernetes rollout commands.

This directory preserves the original Cloudflare Queue consumer design. It contains no executable worker. The [Terraform configuration](../infra/terraform/README.md) still declares the queue resources with the optional consumer disabled by default.
