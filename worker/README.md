# Background worker

This folder is reserved for the asynchronous transcription handler. The planned flow is Cloudflare Queue delivery, transcription through AssemblyAI, and validated results stored through the backend/data layer.

Status: scaffold only. No handler, queue binding, or transcription integration is deployed. The development Queue and Worker resource configuration remain on `feat/cloud-infra`; the consumer should stay disabled until a handler is implemented and tested.
