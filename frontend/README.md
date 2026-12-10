# VIVA frontend

The React and TypeScript application serves the instructor, TA, student, and admin workspaces. Vite builds the Cloudflare Pages site. Supabase handles sign-in, and the FastAPI Worker handles authorized exam, submission, and grading requests. [Use VIVA](https://viva-dev.pages.dev/) · [Role walkthroughs](../docs/user-guide.md)

## Run locally

Use Node.js 24 to match CI (the package requires 22.22.0 or newer). From the repository root:

```sh
cd frontend
npm ci
test -f .env.local || cp .env.example .env.local
npm run dev
```

Open the address Vite prints, normally `http://localhost:5173`. The example already contains the shared development project's public Supabase URL, publishable key, and API URL. Signing in to an assigned exam uses the shared services, including for uploads and grading. Use synthetic accounts and files.

On the prepared macOS checkout, run `./scripts/local-dev.sh` from the repository root to start the app on port 5173. The launcher prefers the repo-local toolchain and expects dependencies to be installed. To use the same tools for frontend commands, run `../scripts/local-dev.sh npm ci` or `../scripts/local-dev.sh npm test` from this directory.

| Setting in `.env.local` | What to configure |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Public project URL and publishable/anon key for the same Supabase project as the API. |
| `VITE_API_BASE_URL` | The shared dev API from the example, or the address of your own running API. |
| `VITE_R2_UPLOAD_HOSTS` | Comma-separated R2 S3 hostnames allowed for signed student uploads. The empty setting uses VIVA's default dev R2 host. |

Restart Vite after changing environment files. Vite exposes browser settings to visitors. Keep service-role keys, worker secrets and R2 signing credentials on the server.

## Routes and role demos

For a quick check, open one of the three links below. The link switches the active session in that browser to the selected synthetic account.

| Workspace | How to try it |
| --- | --- |
| [Student demo](https://viva-dev.pages.dev/demo/student) | In **My Exams**, choose **Review submission** to see a saved receipt. For an open assigned exam, record or select video, attach a PDF, upload and verify each file, review, then select **Submit answers**. **Practice recording** keeps the practice submission in the browser. |
| [TA demo](https://viva-dev.pages.dev/demo/ta) | In **Grading**, choose an assigned exam and open a submission. Select a transcript timestamp to seek the video. TA permissions come from course enrollment and exam assignment. |
| [Instructor demo](https://viva-dev.pages.dev/demo/instructor) | **Exams** opens the builder, **Courses** manages course membership, and **Submissions** shows the roster and grading workspace. Graders inspect the video, transcript, supported suggestions and rubric scores. Instructors can approve final grades and export a Canvas CSV. |
| Admin | An authorized admin starts at `/admin` to manage users and courses. |

The route guards and role-dependent navigation are in [App.tsx](src/App.tsx). The API and database enforce data access. [Student upload guide](../docs/frontend/student-cloud-submission.md) · [Grading API](../docs/api/grading-jobs-contract.md)

## Test and build

Run these in `frontend/`:

```sh
npm test
npm run lint
npm run build
npm run preview
```

The build type-checks the app and writes `dist/`. Vite's preview server normally serves it at `http://localhost:4173`. The separate [hosted end-to-end test](../e2e/README.md) creates an exam and submission in the shared dev environment.

## Component previews

PR builds include review pages with synthetic data. To reproduce a particular review locally, set its build flag, run its matching build check and serve the output. For example:

```sh
VIVA_SUBMISSION_VIDEO_PREVIEW=true npm run build
node scripts/check-submission-video-preview-build.mjs preview
npm run preview
```

Open `/previews/submission-video/#evidence` on the local preview server. Evidence on assigned submissions comes from the authenticated workspace response. [Historical review captures](../docs/previews/criterion-evidence/README.md)

<a id="task-67-manual-review-preview"></a>

| Local preview path | Build flag |
| --- | --- |
| `/previews/exam-settings/` | `VIVA_EXAM_SETTINGS_PREVIEW=true` |
| `/previews/exam-builder/` | `VIVA_EXAM_BUILDER_PREVIEW=true` |
| `/previews/student-exams/` | `VIVA_STUDENT_EXAMS_PREVIEW=true` |
| `/previews/student-list/` | `VIVA_STUDENT_LIST_PREVIEW=true` |
| `/previews/speech-capture/` | `VIVA_SPEECH_CAPTURE_PREVIEW=true` |
| `/previews/submission-video/` | `VIVA_SUBMISSION_VIDEO_PREVIEW=true` |
| `/previews/sprint5/section-comparison/` and other [sprint 5 entries](previews/sprint5/) | `VIVA_SPRINT5_PREVIEW=true` |

The [Pages workflow](../.github/workflows/deploy-frontend.yml) runs the matching build checks. Main-site builds exclude these fixture pages.

## Configure expo demo sign-in

To enable the role links on the shared site, configure GitHub Actions variables `VITE_DEMO_LOGIN=true` and `VITE_DEMO_<ROLE>_EMAIL`, and secrets `VITE_DEMO_<ROLE>_PASSWORD` for `INSTRUCTOR`, `TA`, and `STUDENT`. The Pages workflow passes these settings to main-site builds. An unknown or unconfigured role shows a demo-unavailable message.

An enabled build embeds the demo account credentials in the public JavaScript bundle. Use dedicated accounts with only synthetic course data. To retire the links, disable `VITE_DEMO_LOGIN`, rebuild the site, and rotate the demo passwords.
