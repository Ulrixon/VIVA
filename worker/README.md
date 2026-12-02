# Background worker (superseded)

This early scaffold planned a Cloudflare Queue consumer that sent recordings to AssemblyAI. It was never deployed and has no handler.

Transcription now runs in the self-hosted WhisperX worker in [`services/transcriber`](../services/transcriber/README.md), and AI grading in [`services/grader`](../services/grader/README.md). Both run on CS Launch and poll the API for jobs.
