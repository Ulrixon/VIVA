# VIVA API

The FastAPI application runs on Cloudflare's Python Workers runtime. It verifies Supabase sessions, authorizes exam and grading operations, signs private R2 transfers, and supplies jobs to the transcription and grading workers on CS Launch. [Development health endpoint](https://viva-dev-api.cchengshun.workers.dev/health) · [User guide](../docs/user-guide.md)

## Develop and test

Use Python 3.13 and uv. Local Wrangler commands also need Node.js 22 or newer. Run from the repository root:

```sh
cd backend
uv sync --locked --python 3.13
uv run --locked pytest
```

The unit suite uses synthetic data and test doubles. To work on the UI against the shared dev API, follow the [frontend setup](../frontend/README.md). To run the Worker itself, copy [.dev.vars.example](.dev.vars.example) to `.dev.vars` in this directory, configure the services you will exercise, then run:

```sh
uv run pywrangler dev
# In another terminal
curl --fail http://localhost:8787/health
```

[wrangler.jsonc](wrangler.jsonc) sets the default public Supabase URL and publishable key to the shared development project. Local R2 bindings are emulated by default, while presigned URLs target the configured S3 endpoint and buckets. Keep bindings, endpoints, bucket names and signing credentials pointed at the same storage environment when exercising the full upload path. Use synthetic work in shared development.

| Server setting | Purpose |
| --- | --- |
| `SUPABASE_SECRET_KEY` | Server-side database operations. Use the database project corresponding to `SUPABASE_URL`. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Sign uploads and reads. The complete workflow needs object read/write access scoped to the recordings and reports buckets. |
| `UPLOAD_TOKEN_SECRET` | Signs the tokens used to verify and finalize student uploads. Changing it invalidates outstanding tokens. |
| `TRANSCRIPTION_WORKER_SECRET` | Shared with the WhisperX worker for `/internal/transcription/*`. |
| `GRADING_WORKER_SECRET` | Shared with the ARC grading worker for `/internal/grading/*` and `/internal/summary/*`. Use a separate value from the transcription secret. |

Hosted deployments use Worker Secrets. Keep private credentials out of frontend variables, source control and request logs. The ARC key belongs to the [grading worker](../services/grader/README.md).

## Find an implementation

[src/app.py](src/app.py) registers the routers and CORS middleware. [src/entry.py](src/entry.py) adapts the app to Workers. Routes are in [controllers](src/controllers/), authorization in [core/auth.py](src/core/auth.py), business rules in [services](src/services/), PostgREST calls in [repositories](src/repositories/), and R2 access in [storage](src/storage/).

| Workflow | Entry points and behavior |
| --- | --- |
| Exams and rosters | Instructors create and update exams, rubrics, settings, grader assignments, attached PDFs and rosters. Student reads are filtered by enrollment and publication. [Exam creation](../docs/api/upload-assignment-contract.md) · [Roster](../docs/api/student-list-contract.md) |
| Student submission | The browser requests a signed URL, sends media to R2 and asks the API to verify it. Finalization saves the receipt for either one recording or per-question clips plus the report. [Submission contract](../docs/api/student-cloud-submission.md) |
| Transcription and review | The transcriber claims work through the API. Authorized graders read the rubric, transcript and time-limited media links, correct speaker labels and save scored criteria. [Transcription jobs](../docs/api/transcription-jobs-contract.md) · [Workspace](../docs/api/submission-workspace-contract.md) |
| AI assistance | A grader can request preliminary scores and rubric citations. `POST /StartDraftSummary` requests a draft after scoring. The CS Launch worker calls VT ARC and the API validates its reply. A grader can edit, accept or discard the draft. [Grading jobs](../docs/api/grading-jobs-contract.md) · [Draft generation](../docs/api/draft-summary-contract.md) · [Draft review](../docs/api/summary-review.md) |
| Results | Instructors can approve final grades and export a Canvas CSV. Students can request approved feedback. `GET /ExamStatistics` serves class statistics subject to course authorization. [Export](../docs/api/grade-export-contract.md) · [Feedback](../docs/api/feedback-contract.md) · [Statistics](../docs/api/exam-statistics-contract.md) |

The API allows the development Pages site, permitted PR preview origins and local Vite origins. The buckets have a separate policy for direct browser uploads and playback. [Bucket configuration](../infra/terraform/README.md)

## Deployment and verification

[Backend tests](../.github/workflows/backend-tests.yml) runs pytest on pull requests. [Backend deploy](../.github/workflows/backend-deploy.yml) tests and deploys changes to `backend/` or its deploy workflow on `main`. The workflow checks that `/health` reports the short SHA of the latest commit touching `backend/`. Compare with `git log -1 --format=%h -- backend/` from the repository root.

Install the [required database migrations](../database/README.md) for a release separately, and roll out any changed job consumer from its service directory. A successful health check confirms the Worker release. To verify a changed feature, exercise its authenticated route with synthetic data.

For a manual release, [scripts/deploy.sh](scripts/deploy.sh) expects a clean, committed backend tree and an authorized Cloudflare login or deploy token. For the backend PR acceptance report, run `scripts/pre-pr-check.sh <task-id>` from this directory with `API` set to the deployed base URL and a matching script in [acceptance](acceptance/). It writes the report to `.pre-pr/`. Use `uv run pywrangler tail` to watch the deployed Worker logs.

For an isolated ARC prompt check on the VT network, set `ARC_API_KEY` in the shell and run `uv run python scripts/arc_grade_demo.py` from this directory. The script uses a synthetic fixture. [ARC prompt builder](src/llm/grading.py) · [Citation checks](src/llm/citations.py)
