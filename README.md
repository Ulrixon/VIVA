# VIVA

VIVA (Voice-Interactive Vetting System) is a Virginia Tech CS 5934 capstone project for grading recorded oral exams. Students submit a recording and written report. Graders can replay a student’s words from the transcript, check an AI suggestion against the rubric and save their own score and feedback. The instructor decides when to release grades.

## Try the development website

Open the [VIVA development site](https://viva-dev.pages.dev/) to sign in, or use a demo link below. The demo links sign in automatically with shared test accounts. Open one role at a time in the same browser. The sample exam is **Binary Search Trees – Oral Check 1**. Use synthetic work on the shared development site.

| Role | Quick walkthrough |
| --- | --- |
| [Student demo](https://viva-dev.pages.dev/demo/student) | In **My Exams**, choose **Review submission**. The receipt shows the saved video and PDF. **Practice recording** lets you try the recorder separately. |
| [Teaching assistant demo](https://viva-dev.pages.dev/demo/ta) | In **Grading**, choose **Grade submission** for a submitted response. Select a timestamp in **Transcript** to replay that part of the answer alongside the rubric. |
| [Instructor demo](https://viva-dev.pages.dev/demo/instructor) | In **Submissions**, select the exam to inspect the roster and grading status. Expand **Final grade approval for this exam** to inspect the summary. Confirming approval releases grades and locks scoring. |

The [user guide](docs/user-guide.md) covers sign-up, course and TA assignments, exam setup, submission, grading and export. New accounts start as students. An instructor assigns TAs to courses and exams.

## What works on main

| Workflow | Implementation |
| --- | --- |
| Exam setup | Instructors create courses, questions, rubric criteria and score levels, import a CSV roster, assign graders and publish. |
| Student submission | Students record or upload one video for the exam or one per question, attach a PDF, wait for file verification, review the files and select **Submit answers** to receive a receipt. |
| Transcription and AI grading | WhisperX produces timestamped speaker segments. A grader requests preliminary scores for one submission, or an instructor selects **Pre-grade class**. The API validates citations against the stored student transcript. |
| Grading and feedback | The workspace pairs the rubric with the recording and transcript. Graders can accept or revise suggested scores, add comments and mark video intervals. After scoring all criteria, an eligible grader can request a **Draft summary**, then edit, accept or discard it. |
| Release and export | Instructor approval locks scoring and releases student feedback. Approved results can be downloaded as a Canvas gradebook CSV and a separate comments CSV. |
| Instructor analytics | **Dashboard** reads per-exam statistics through `GET /ExamStatistics`. Double grading, disagreement review and TA grading-drift views are available when the relevant grader assignments and scores exist. |

### Remaining work

- Department-chair section comparison is available with synthetic data in the [review preview](docs/frontend/chair-section-comparison.md). A live chair role and an authorized cross-section data source are still needed.
- Preliminary grading starts on request. The instructor interface does not yet assign a second grader to an individual submission.
- The [Canvas export format](docs/api/canvas-gradebook-csv.md) is implemented. Import into a real Virginia Tech Canvas course still needs verification.
- Draft-summary generation needs schema section 37 in the target database and a CS Launch grading worker that handles summary jobs. An API release or a published image alone does not verify an end-to-end job. See the [draft summary contract](docs/api/draft-summary-contract.md).

## Getting started

For local UI work, use Node.js 24 (the version used in frontend CI). Run these commands from the repository root. The example environment file points to the shared development services.

```sh
test -f frontend/.env.local || cp frontend/.env.example frontend/.env.local
npm --prefix frontend ci
npm --prefix frontend run dev -- --host localhost --port 5173 --strictPort
```

Open [http://localhost:5173](http://localhost:5173) and sign in with a VIVA development account. Stop Vite with **Ctrl+C**. Assigned exams use the shared API and private R2 storage. For a local exercise without a submission, use **Practice recording**. For a login-free mock screen, open [the local Exam Builder preview](http://localhost:5173/previews/exam-builder/) while Vite is running.

On this project's prepared macOS checkout, `./scripts/local-dev.sh` is an optional shortcut for starting Vite. It prefers the tools in `.cache/local-dev/bin` and also accepts commands such as `./scripts/local-dev.sh npm --prefix frontend test`. The npm commands above work on a fresh clone. To run an independent local API, follow the [backend instructions](backend/README.md), set `VITE_API_BASE_URL` in `frontend/.env.local` to the local API origin and restart Vite.

### Component setup and tests

Run the commands in the directory named in the first column. The Python components use uv and Python 3.13. Frontend, backend, database and service unit tests run with local fixtures.

| Component | Install | Check |
| --- | --- | --- |
| [Frontend](frontend/README.md) | `npm ci` | `npm test`, `npm run lint`, `npm run build` |
| [API](backend/README.md) | `uv sync --locked --python 3.13` | `uv run pytest` |
| [Database](database/README.md) | `npm ci --ignore-scripts` | `npm test` runs the SQL suite in PGlite using Node.js 22.22.3+ or 24 |
| [Transcriber](services/transcriber/README.md) and [grader](services/grader/README.md) | In each service, `uv sync --locked --python 3.13` | `uv run pytest` |
| [Hosted end-to-end test](e2e/README.md) | `npm ci`, `npx playwright install chromium`, configure the dedicated E2E accounts | `npx playwright test` creates, submits, grades and approves a synthetic exam on shared dev |

Evaluation data and instructions are under [AI scoring](eval/ai_grading/README.md) and [speaker labels](eval/speaker_labels/README.md).

## Architecture and deployment

| Component | Responsibility |
| --- | --- |
| React, TypeScript and Vite on Cloudflare Pages | Student, TA, instructor and admin screens. Video.js handles playback. |
| FastAPI on Cloudflare Workers | Authenticates requests, enforces access with the database, issues signed media URLs and coordinates worker jobs. |
| Supabase Auth and PostgreSQL | Accounts, course roles, exams, scores, feedback and audit records. Server-only SQL functions enforce access to sensitive operations. |
| Cloudflare R2 | Private video and PDF storage. The browser transfers media using short-lived signed URLs. |
| CS Launch on the VT network | The transcription worker runs WhisperX. The grading worker calls the VT ARC model for preliminary scores and draft summaries. Both poll the API. |

- **Frontend.** GitHub Actions deploys `main` to the shared Pages site and builds separate previews for eligible same-repository PRs. The role demo links require an explicitly enabled main-site build and disposable demo accounts. Frontend build variables are public. Keep service-role keys, R2 credentials and worker tokens server-side. [Pages workflow](.github/workflows/deploy-frontend.yml)
- **API.** Changes under `backend/` on `main` trigger tests, deployment and a health check. The [live health endpoint](https://viva-dev-api.cchengshun.workers.dev/health) reports the last commit that changed the backend. [Backend workflow](.github/workflows/backend-deploy.yml)
- **Database.** Apply the reviewed SQL for the target environment separately. Use the [database guide](database/README.md) for the canonical schema, migrations and prerequisites. Backend deployment does not run SQL migrations.
- **Workers.** GitHub Actions publishes the worker images. Rolling those images out to CS Launch is a separate operator step. Use the [transcriber](services/transcriber/README.md), [grader](services/grader/README.md) and [manifests](deploy/k8s/) for the exact steps. The old [worker scaffold](worker/README.md) is retained for reference.
- **Infrastructure.** [Terraform](infra/terraform/README.md) manages shared resources. Its README explains state ownership, credential-free checks and how to plan against existing resources.

## Documentation

- [User guide](docs/user-guide.md), [account signup](docs/auth/signup-process.md) and [administration](docs/api/administration-contract.md)
- [Instructor exam setup](docs/frontend/instructor-exam-setup.md), [recording](docs/frontend/exam-recording.md) and [cloud submission](docs/frontend/student-cloud-submission.md)
- [Grading workspace](docs/frontend/grading-workspace.md), [evidence navigation](docs/frontend/criterion-evidence-navigation.md), [transcript synchronization](docs/frontend/transcript-synchronization.md) and [grading jobs](docs/api/grading-jobs-contract.md)
- [Feedback](docs/api/feedback-contract.md), [summary review](docs/api/summary-review.md), [grade approval](docs/api/grade-approval-contract.md), [grade export](docs/api/grade-export-contract.md) and [exam statistics](docs/api/exam-statistics-contract.md)
- [Project proposal](docs/Capstone%20Project%20Proposal.pdf), [design document](docs/VIVA_Design_doc.pdf), [roles and permissions](docs/Roles%20and%20Permissions.pdf) and [database diagram](docs/db/viva_er_diagram.pdf)

## Team

Rahil Desai, Cheng-Shun Chuang, Wei-Ju Li and Anil Kommineni.

## License

VIVA is distributed under the [MIT License](LICENSE). Copyright © 2026 Cheng-Shun Chuang.
