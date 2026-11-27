# Sprint 5 browser run and known issues

## Approved-submission grading

On base `4e5c12f`, sign in as a course instructor and open an approved submission from the submissions list. The user expects to see their locked grades before exporting. The page offered **Start preliminary grading**. Clicking it sent `POST /StartPreliminaryGrading` and the test service returned the database contract’s HTTP 409. Until the fix is deployed, leave that action alone and return to the exam’s submissions list. The frontend owns the defect. The backend’s refusal is correct.

The fixed run verifies the lock message, the lack of a grading write and the presence of the closed-state explanation. The browser starts from the login form and uses synthetic auth and API responses. Compare [before](../previews/sprint5-e2e/before.png) and [after](../previews/sprint5-e2e/after.png).

The same browser check also passed with all six Sprint 5 PRs combined locally. Its service fixture allows the optional summary panel to read the locked submission. An unexpected write to the summary endpoint fails the check.

From `frontend/`, install the normal dependencies and start Vite with test-only origins. From a second terminal install the standalone browser check and run it.

```sh
VITE_API_BASE_URL=https://api.viva.test VITE_SUPABASE_URL=https://auth.viva.test VITE_SUPABASE_ANON_KEY=synthetic-public-e2e npm run dev -- --port 4173
```

```sh
cd qa
npm ci
npx playwright-core install chromium
APP_ORIGIN=http://localhost:4173 npm test
```

Set `CHROMIUM_PATH` to select an installed Chromium. Set `SCREENSHOTS` to choose the artifact directory.

## Full 18.1 scenario

No 18.1 Playwright file, workflow or trace was found on the fetched branches, in the open PRs or among the recent main CI runs. A full release check still needs Anil’s runner, its isolated test accounts, a working transcription worker and an export-enabled frontend (task 15.3 is open as PR #76). Impact includes the unverified handoffs between submission, grading and export. The local browser check above reproduces the grading step. The existing API export tests cover CSV separately. No backend defect for 18.2 was reproduced, and this branch has no post-merge CI result.
