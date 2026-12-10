# VIVA architecture

## Runtime at main `9d1271f`, December 10, 2026

| Boundary | Responsibility | Source |
| --- | --- | --- |
| Browser and Cloudflare Pages | React/TypeScript built by Vite. Supabase Auth supplies the session. The UI uses the API for protected operations and transfers exam media directly to R2 with signed URLs. | [Frontend](../frontend/README.md) · [Application routes](../frontend/src/App.tsx) |
| Cloudflare Python Worker | FastAPI validates requests and routes them to services and repositories. Course membership, grading assignments and ownership constrain which operations a caller can perform. | [Backend](../backend/README.md) · [Router registration](../backend/src/app.py) |
| Supabase PostgreSQL | Holds enrollments, exams, rubric criteria, submissions, transcripts, scoring, approvals and audit records. Server-side SQL functions implement permission-checked reads and transactional updates. | [Database](../database/README.md) · [Schema](../database/viva_schema.sql) |
| Cloudflare R2 | Private recordings and reports. The API signs uploads and viewing requests, verifies uploaded files, then finalizes the submitted attempt. Per-question submissions keep the ordered clips and final playback media. | [Upload workflow](../docs/frontend/student-cloud-submission.md) |
| Transcription on CS Launch | A worker polls the API for jobs, reads the media and uses WhisperX to produce timestamped, speaker-labeled segments. | [Transcriber](../services/transcriber/README.md) · [Job contract](../docs/api/transcription-jobs-contract.md) |
| Grading on CS Launch and VT ARC | A separate worker polls for preliminary-grading and draft-summary jobs, calls the ARC model and sends results to the API. Saved scores, evidence checks and approval stay under application control. | [Grader](../services/grader/README.md) · [Draft-summary contract](../docs/api/draft-summary-contract.md) |

## Operational boundaries

- The instructor's approval locks grading. Student-visible feedback uses the main grader's marks, while AI citations refer to transcript segments validated for that submission. [Feedback contract](../docs/api/feedback-contract.md)
- Instructor statistics use `GET /ExamStatistics` and schema section 34. The feedback read uses section 36. Draft-summary generation uses section 37 and the grading worker. Confirm the particular route, migration or worker required for the feature under investigation. [Statistics](../docs/api/exam-statistics-contract.md) · [Feedback](../docs/api/feedback-contract.md) · [Draft summaries](../docs/api/draft-summary-contract.md)
- GitHub Actions deploys Pages and the API under the triggers in their respective workflows. Image builds publish to GHCR. Kubernetes rollout and hosted SQL changes are separate operations. Terraform owns the infrastructure described in its configuration. The early `worker/` directory is a scaffold. [Workflows](../.github/workflows/) · [CS Launch manifests](../deploy/k8s/) · [Terraform](../infra/terraform/README.md)

Earlier architecture notes are available with `git show 9d1271f:memory-bank/architecture.md`.
