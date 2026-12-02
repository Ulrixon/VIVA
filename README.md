# VIVA

**Voice-Interactive Vetting System**

VIVA is a web platform for creating, taking and grading recorded oral exams. Students record their answers in the browser. VIVA transcribes each recording, an AI assistant suggests rubric scores with cited evidence, and a human grader reviews, approves and exports the final grades to Canvas. Every score can be traced back to the moment in the recording that supports it.

VIVA is the CS 5934 capstone project (Virginia Tech, Fall 2026).

- **Development app:** https://viva-dev.pages.dev (vt.edu accounts; synthetic test data only)
- **Development API:** https://viva-dev-api.cchengshun.workers.dev (`/health` shows the deployed version)
- **How to use VIVA:** [User guide for instructors, TAs and students](docs/user-guide.md)

## Why VIVA?

A recorded oral exam cannot be skimmed like an essay. Graders seek back and forth through each recording, keep rubric notes somewhere else, add up a score and then type it into Canvas. That is slow and hard to audit across a whole class.

VIVA puts that work in one place:

1. An instructor creates an exam with questions, sample answers and a rubric, and uploads the class roster.
2. A student records one video for the whole exam or one per question, attaches a written PDF report and submits.
3. The recording is transcribed into timestamped segments labelled Student or Examiner.
4. An AI assistant suggests a score and a short rationale for each criterion, citing transcript segments. Suggestions that cite anything other than this student's own words are marked Unsupported and show no score.
5. A grader (the instructor or an assigned TA) accepts, overrides or annotates every score, with the video, transcript and rubric side by side.
6. The instructor approves the final grades. Students see their feedback, and the instructor exports a Canvas gradebook CSV.

## Design principles

- **Evidence before automation:** an AI suggestion must point to stored transcript segments and recording times.
- **Human in the loop:** AI output is advisory and never becomes a grade without a person saving it.
- **Traceable feedback:** students and graders can jump from a rubric decision to the matching moment in the recording.
- **Accessible input:** every grading action has a keyboard shortcut; voice input supplements but never replaces it.
- **Auditable:** every score, approval, export and AI run is written to an append-only audit log.
- **Privacy-aware development:** tests, demos and screenshots use synthetic students and mock recordings only.

## Features

| Area | What works today |
| --- | --- |
| Accounts | vt.edu sign-up with an emailed passcode; roles: admin, instructor, student; TA is a role per course |
| Courses | Instructors create courses and add TAs; admins manage accounts and co-instructors |
| Exams | Exam builder with questions, sample answers, rubric criteria and levels, due date, publishing and grader assignment; roster upload from CSV |
| Submission | In-browser recording (whole exam or per question), PDF report, direct upload to private storage, review before submit |
| Transcription | Self-hosted WhisperX with two-speaker labelling; graders can swap speaker labels |
| AI grading | Preliminary grading on the VT ARC LLM, per submission or for the whole class (**Pre-grade class**); citation checker |
| Grading | Split workspace (rubric, video, transcript), accept / override / annotate with shortcuts, marked video intervals, Jump to Evidence, draft summary review |
| Double grading | Per-grader scores kept blind until both graders finish; grader agreement and disagreement review; TA drift alerts |
| Results | Grade approval (locks the exam), Canvas gradebook CSV and comments CSV, student feedback page with evidence links |
| Analytics | Exam statistics SQL (score distribution, per-criterion averages, review time, AI-assist use) and the dashboard page |

### Not finished yet

- **Dashboard data:** the Dashboard page and its SQL exist, but the API endpoint that connects them (task 17.2) is not built, so the page shows an error on real data.
- **Section comparison** for department chairs is a component and a preview only; there is no chair role or cross-section data yet.
- **Draft summaries** can be reviewed, but nothing generates them yet (task 19.2).
- **Automatic pre-grading** when a submission becomes ready is not built; use **Pre-grade class** instead.
- **Second-grader assignment** (task 20.1) has no screen; double grading works only with graders assigned in the database.
- **Canvas import** has not been checked against a real VT Canvas course yet (task 15.4).

## Architecture

| Layer | Technology | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, Video.js | Role-based screens, recording, playback and grading |
| Hosting | Cloudflare Pages (GitHub Actions direct upload) | Production site and a preview site per pull request |
| Backend | FastAPI on Cloudflare Python Workers | Validation, authorization and orchestration |
| Auth | Supabase Auth | Accounts, sessions, account roles |
| Database | Supabase PostgreSQL | Exams, rubrics, submissions, transcripts, scores, audit log. Business rules live in server-only SQL functions |
| Media storage | Cloudflare R2 | Recordings and PDF reports, uploaded by the browser with signed URLs |
| Transcription | WhisperX worker on CS Launch (Kubernetes, VT network) | Timestamps and speaker diarization; recordings never leave VT/Cloudflare |
| AI grading | Grading worker on CS Launch calling the VT ARC LLM (`gpt-oss-120b`) | Suggested scores, rationales and citations |
| Infrastructure | Terraform | Cloudflare and Supabase resources |

Both workers poll the API for jobs; they have no inbound access. Design notes: `docs/superpowers/specs/`.

## Repository structure

```text
VIVA/
├── .github/workflows/  # tests, deploys (frontend, backend, worker images), Terraform checks, manual E2E
├── backend/            # FastAPI Worker: controllers, services, repositories, schemas, tests
├── database/           # viva_schema.sql, seed and setup scripts, PGlite integration tests
├── deploy/k8s/         # CS Launch manifests for the transcription and grading workers
├── docs/               # user guide, API contracts, frontend notes, design PDFs
├── e2e/                # Playwright end-to-end test against the dev app
├── eval/ai_grading/    # AI-versus-human score comparison on the mock exams
├── frontend/           # React app and isolated preview pages
├── infra/terraform/    # Cloudflare and Supabase infrastructure
├── services/
│   ├── grader/         # ARC grading worker
│   └── transcriber/    # WhisperX transcription worker
├── supabase/           # Supabase CLI config
├── memory-bank/        # context for AI coding sessions only, not project documentation
└── worker/             # early transcription scaffold (superseded by services/transcriber)
```

## Getting started

Each component has its own README with setup and test commands:

| Component | Setup | Tests |
| --- | --- | --- |
| [Frontend](frontend/README.md) | `cd frontend && npm ci && npm run dev` (needs `frontend/.env.local`) | `npm test` |
| [Backend](backend/README.md) | `cd backend && uv sync` | `uv run pytest` |
| [Database](database/README.md) | `cd database && npm ci` | `npm test` (in-memory PostgreSQL) |
| [End-to-end](e2e/README.md) | `cd e2e && npm ci` (needs `e2e/.env`) | `npx playwright test` |
| [Transcriber](services/transcriber/README.md) / [Grader](services/grader/README.md) | `uv sync` | `uv run pytest` |

Things to know before changing anything hosted:

- **Database changes** are applied by hand: run the new section of `database/viva_schema.sql` in the Supabase SQL Editor. Deploying the backend does not install SQL.
- **Backend** deploys to the dev Worker automatically when a change to `backend/` reaches `main`. Python packages are pinned in `backend/pyproject.toml` because the deploy installs from it, not from `uv.lock`.
- **Frontend** deploys to Pages from `main`; each pull request gets a preview at `https://pr-<number>.viva-dev.pages.dev`.
- **Secrets** (Supabase secret key, R2 keys, worker secrets) are Worker or GitHub secrets. Never put them in `VITE_` variables, commits or screenshots.
- `main` is protected: changes need a pull request and one approving review.

## Documentation

**Using VIVA**
- [User guide](docs/user-guide.md): instructors, TAs and students
- [Sign-up and passcode](docs/auth/signup-process.md)
- [Canvas gradebook CSV](docs/api/canvas-gradebook-csv.md)

**Design**
- [Project proposal](docs/Capstone%20Project%20Proposal.pdf), [design document](docs/VIVA_Design_doc.pdf), [roles and permissions](docs/Roles%20and%20Permissions.pdf), [ER diagram](docs/db/viva_er_diagram.pdf)
- [LLM provider comparison](docs/integrations/llm-provider-comparison.md)

**API contracts** (`docs/api/`)
- Exams: [builder](docs/api/exam-builder-contract.md), [exams](docs/api/exams-contract.md), [settings](docs/api/exam-settings-contract.md), [documents](docs/api/exam-document-upload.md), [student list](docs/api/student-list-contract.md)
- Submission: [uploads](docs/api/upload-contract.md), [student exams](docs/api/student-exams.md), [cloud submission](docs/api/student-cloud-submission.md), [submissions](docs/api/submissions-contract.md)
- Grading: [transcription jobs](docs/api/transcription-jobs-contract.md), [workspace](docs/api/submission-workspace-contract.md), [submit score](docs/api/submit-score-contract.md), [AI grading jobs](docs/api/grading-jobs-contract.md), [summary review](docs/api/summary-review.md)
- Double grading: [double grading](docs/api/double-grading-contract.md), [grader agreement](docs/api/grader-agreement-contract.md), [disagreements](docs/api/disagreement-review.md), [TA drift](docs/api/ta-drift-contract.md)
- Results: [grade approval](docs/api/grade-approval-contract.md), [grade export](docs/api/grade-export-contract.md), [feedback](docs/api/feedback-contract.md), [exam statistics](docs/api/exam-statistics-contract.md)
- Accounts: [administration](docs/api/administration-contract.md)

**Frontend notes** (`docs/frontend/`): [exam setup](docs/frontend/instructor-exam-setup.md), [recording](docs/frontend/exam-recording.md), [student submission](docs/frontend/student-cloud-submission.md), [grading workspace](docs/frontend/grading-workspace.md), [transcript sync](docs/frontend/transcript-synchronization.md), [evidence navigation](docs/frontend/criterion-evidence-navigation.md), [class dashboard](docs/frontend/class-dashboard.md), [section comparison](docs/frontend/chair-section-comparison.md)

**Operations**: [Terraform](infra/terraform/README.md), [database rollout](database/README.md), [E2E test](e2e/README.md)

## Team

- Rahil Desai
- Cheng-Shun Chuang
- Wei-Ju Li
- Anil Kommineni

## License

This project is available under the [MIT License](LICENSE).
