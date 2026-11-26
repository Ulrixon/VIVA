# End-to-end test (task 18.1)

One Playwright scenario drives the hosted dev app (`viva-dev.pages.dev` and `viva-dev-api`) through the whole flow:

1. The instructor signs in and creates an exam with one question and one rubric criterion.
2. The instructor publishes the exam and uploads a student list with the E2E student.
3. The student signs in, records an answer and attaches a PDF report, then submits. The fake microphone plays `fixtures/answer.wav`, about 20 seconds of synthetic text-to-speech about binary search trees.
4. The test waits until the CS Launch WhisperX worker marks the submission **Ready for review**.
5. The instructor overrides the criterion score and approves the final grades.
6. The test exports the Canvas CSV through `GET /ExportGrades`.

Each step is a named `test.step`, so a failing run reports the failing step with a screenshot and video.

## Before the first run

- **Two synthetic accounts:** an instructor who teaches a dedicated E2E course, and a verified student. The student must not be staff in that course.
- **A dedicated course:** every run adds an exam titled `E2E BST <date> <id>` to it. Approved exams can't be deleted, so old runs stay in that course.

To set both up, create `viva.e2e.instructor@vt.edu` and `viva.e2e.student@vt.edu` under **Authentication > Users > Add user** with **Auto Confirm User** checked, then run `database/seed_e2e_data.sql` in the SQL Editor. It sets the roles, creates the course `E2E 100` and enrolls both accounts.

## Run locally

```sh
cd e2e
npm ci
npx playwright install chromium
cp .env.example .env        # fill in the accounts; .env is Git-ignored
npx playwright test         # about 5–20 minutes, mostly waiting for transcription
npx playwright show-report  # HTML report with steps, screenshots and the exported CSV
```

`E2E_TRACE=1 npx playwright test` keeps a trace of a failed run for debugging. A trace records typed passwords and bearer tokens, so never share it or use it in CI.

## CI

`.github/workflows/e2e.yml` runs only on demand (**Actions → End-to-end test → Run workflow**), one run at a time. It needs the repository secrets `E2E_INSTRUCTOR_EMAIL`, `E2E_INSTRUCTOR_PASSWORD`, `E2E_STUDENT_EMAIL`, `E2E_STUDENT_PASSWORD` and `E2E_COURSE`. The HTML report is uploaded as an artifact for 14 days.

## Known gaps

- The instructor view has no Export button (backlog 15.3), so the test calls `GET /ExportGrades` with the instructor's session token, the same call a button would make.
- The test scores by hand (Override). It doesn't depend on the ARC AI suggestions, so an ARC outage doesn't fail the run.
