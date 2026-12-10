# Hosted end-to-end test

The [Playwright scenario](tests/full-flow.spec.ts) uses two synthetic accounts to exercise the shared dev site. Each run creates a new exam in the dedicated E2E course, uploads a mock recording and PDF, waits for transcription, saves a manual score, approves final grades, and checks the Canvas CSV returned by the export API. The approved exam remains in the course.

For a read-only walkthrough, use the [student](https://viva-dev.pages.dev/demo/student), [TA](https://viva-dev.pages.dev/demo/ta), or [instructor demo](https://viva-dev.pages.dev/demo/instructor). These role links switch the current browser session. The automated scenario uses separate E2E accounts.

## Set up the test accounts

Use an instructor who teaches a dedicated course and a verified student who can take its exams. To provision a new dev environment, create the two synthetic users named in [the E2E seed](../database/seed_e2e_data.sql) in Supabase Auth before applying that SQL. The seed assigns the roles and enrolls the users in `E2E 100`.

Set the following values in your shell environment or create an ignored `e2e/.env` and fill it in locally:

```dotenv
E2E_INSTRUCTOR_EMAIL=
E2E_INSTRUCTOR_PASSWORD=
E2E_STUDENT_EMAIL=
E2E_STUDENT_PASSWORD=
E2E_COURSE="E2E 100"
```

`E2E_COURSE` must match text in the instructor's course selector. By default, the test targets the shared dev frontend and API. To use a different environment, set both `E2E_BASE_URL` and `E2E_API_URL`. The default wait for transcription is 15 minutes, controlled by `E2E_TRANSCRIPT_TIMEOUT_MIN`. [Runtime settings](support/env.ts)

## Run from the repository root

Use Node.js 24 (minimum 22.22.0):

```sh
cd e2e
npm ci
npx playwright install chromium
npm run typecheck
npx playwright test --list
```

The commands above install the runner and list the scenario without creating an exam. When ready to run against the configured test course:

```sh
npm test
npm run report
```

Chromium uses a synthetic camera and the recording in `fixtures/answer.wav` for its microphone. The scenario exercises per-question navigation before recording a whole-exam answer. Scoring is manual in the test, so ARC is optional. The final step makes an authenticated `GET /ExportGrades` request and attaches the CSV to the report. The application also offers an **Export Canvas CSV** button after approval.

## GitHub Actions

Run **Actions → End-to-end test → Run workflow**. The [workflow](../.github/workflows/e2e.yml) reads the five E2E settings above from repository secrets, allows one run at a time, and retains the HTML report for 14 days. Failed runs retain screenshots and video. For local debugging, `E2E_TRACE=1 npm test` also retains a trace on failure. Traces may contain typed credentials and tokens and belong in private local storage.
