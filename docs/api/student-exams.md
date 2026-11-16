# My Exams — task 8.4 frontend handoff

Status (2026-10-15): **[draft PR #23](https://github.com/Ulrixon/VIVA/pull/23)** publishes `feat/student-exam-list`, which started from main `31af578` and integrates main `b6a9f14`, including merged student-list PR #22 and Sprint 1 documentation PR #18 alongside signup/settings/upload work. `StudentExamsPage.tsx` replaces the student's placeholder via `StudentHome` at **`/student`**. It calls **`GET /Exams`**, displays titles/deadlines/current submission states, and supports loading, successful empty, failure and explicit retry/refresh. Review the [hosted synthetic preview](https://pr-23.viva-dev.pages.dev/previews/student-exams/) and [four browser captures](../previews/student-exams.md); the PR remains draft and unmerged.

**No agreed Rahil/Anil `/Exams` JSON contract or implemented uppercase endpoint was found.** Sample responses and the typed adapter below are proposed, not team-approved. The live documented Worker returned HTTP 404 to an unauthenticated routing probe on October 14; no real student-account eligibility test occurred. The existing lowercase `GET /exams?course_id=...` is task 6.7's per-course metadata API without submission state, not a substitute. This task does not implement or independently deploy Anil's backend endpoint/migration.

## Sources versus implementation choices

- Task 8.4: titles, due dates, submission states, loading/empty/failure-retry, two-account isolation and no-exams acceptance.
- `docs/Roles and Permissions.pdf`, §4.2: `GET /Exams` for published exams rostered to the caller; instructors/admins/TAs are not blanket student-view overrides.
- `database/viva_schema.sql`: nullable TIMESTAMPTZ deadline, VARCHAR(255) title, BIGINT identifiers, active/removed exam assignments, `public.users.is_active`, existing course `enrollments.course_role`, one active submission per student/exam and six processing states. **Enrollments have no `is_active`/`active` field.**
- Design document: broader student portal/workflow; it does not specify this exact JSON, ordering/pagination or rendering contract. Memory bank is continuity only, not an API source of truth.
- Proposed choices: JSON envelope/field names below, response `student_id` binding, strict publication/shape validation, at most 1,000 rows as a client safeguard, and presentation mappings. Agree/replace these with Rahil and Anil before calling the integration complete.

## Proposed GET contract

Authenticated request has no body/student-ID query/course-ID query. The server derives identity from the verified bearer token.

```http
GET /Exams
Authorization: Bearer <current student session token>
```

Example successful `200` response (synthetic only):

```json
{
  "student_id": "11111111-1111-4111-8111-111111111111",
  "exams": [
    {
      "exam_id": "9007199254740993",
      "course_id": "12",
      "title": "Synthetic oral exam",
      "due_at": "2026-11-01T20:00:00Z",
      "is_published": true,
      "submission": { "submission_id": "21", "status": "uploaded" }
    }
  ]
}
```

Successful no-exams response is `{ "student_id": "...", "exams": [] }`, not 404/403/500. A missing active submission is `submission: null`; it is not an invented database status. Only the caller's **active** attempt belongs in each row. Exam/course/submission IDs stay positive BIGINT strings, including values above JavaScript's safe-integer range; `student_id` is the caller's canonical UUID. Dates require an explicit ISO offset or null; the display uses the student's browser timezone and preserves the original instant in `<time>`.

The adapter validates identity, publication, required fields, unique exam/submission IDs, known states, actual calendar dates and safe titles. A malformed/unpublished/wrong-account response fails closed as a service error—it is not silently filtered into a misleading empty list. This is defense in depth, **not proof of roster eligibility** or a replacement for backend authorization. An honest identity envelope cannot compensate for wrongly authorized rows.

| Schema status | Student display |
| --- | --- |
| No active submission (`null`) | Not submitted |
| `uploaded` | Uploaded · awaiting processing |
| `transcribing` | Processing · transcribing |
| `ready_for_grading` | Awaiting grading |
| `error` | Processing failed |
| `graded` | Graded |
| `approved` | Grades approved |

Processing labels do not assert that the separate final Submit workflow completed. Failure is not permission to re-upload automatically. Grade feedback access requires its own approval/authorization; no invented exam-start or feedback links are supplied. Past-due published rostered exams may remain list-visible; deadline enforcement belongs to submission endpoints, not client list filtering.

## Authentication and page lifecycle

Main had existing Supabase Auth/session and feature-specific authenticated adapters, but no general backend API client. This branch adds small read-only `authenticatedApiClient.ts` following those patterns; existing settings/PDF adapters are unchanged.

`StudentHome` uses the existing `supabase.auth.getSession()` on **each** request and checks the returned user's ID matches the current signed-in page identity. It sends only that access token, never a Management PAT/service key. The read client restricts origin/path, omits cookies, uses `cache: no-store`, rejects redirects, sanitizes failures and supports AbortSignal; it does not log/store tokens or auto-retry.

The route and inner request session are keyed by account. Changing accounts removes the old list before effects; late/aborted responses cannot repopulate it. Retry, refresh or API-context change shows loading instead of stale eligibility data. Missing configuration/endpoint/auth/server failures are errors, never synthetic data or a successful empty response. Existing signup/instructor/admin routing stays intact.

## Local sample preview

Run `npm ci` and `npm run dev` in `frontend/` (Node 22.22+), then open:

**http://localhost:5173/previews/student-exams/**

No `.env`/login is needed for the independent sample entry. It reuses the actual page and authenticated response adapter, but injects a synthetic GET provider; it never calls real Auth/HTTP/database/storage. Choose Student A, Student B or the no-exams account. Shared exams have different own active submission states; unpublished, removed/unrostered, missing course membership and nonstudent course-role fixtures are excluded by the sample server model. This is **not** a production authorization implementation.

Try slow loading, failure-once/retry, 503, 403, wrong-account or unpublished responses; switch accounts while a request is pending. Refresh resets sample memory. Node-only `VIVA_STUDENT_EXAMS_PREVIEW=true` includes this entry and its four synthetic screenshots in a compiled review artifact; normal builds exclude sample accounts/provider/screenshots. PR Pages CI enables the settings, student-list and student-exams previews and validates each artifact separately. October 14 checks were local only; October 15 publication/hosted mock checks were verified on `09e5ea5` as detailed below. Publishing a frontend review preview does not implement or release the real backend.

```sh
npm test
npm run lint
# Normal production requires the usual public Supabase/API build configuration.
npm run build
node scripts/check-settings-preview-build.mjs production
node scripts/check-student-list-preview-build.mjs production
node scripts/check-student-exams-preview-build.mjs production
VIVA_EXAM_SETTINGS_PREVIEW=true VIVA_STUDENT_LIST_PREVIEW=true VIVA_STUDENT_EXAMS_PREVIEW=true npm run build
node scripts/check-settings-preview-build.mjs preview
node scripts/check-student-list-preview-build.mjs preview
node scripts/check-student-exams-preview-build.mjs preview
npm run preview
```

Built sample entry is **http://localhost:4173/previews/student-exams/**. If validating a clean checkout without `.env.local`, use explicitly synthetic public build values for the normal-app check, e.g. `VITE_SUPABASE_URL=https://synthetic-project.supabase.co`, `VITE_SUPABASE_ANON_KEY=synthetic-publishable-placeholder`, `VITE_API_BASE_URL=https://api.example.test`; never deploy those placeholders as real project configuration. PowerShell uses `$env:NAME` assignments rather than inline flags.

### Verified local evidence (2026-10-14)

465 frontend tests (292 new), 264 backend tests and 29 local SQL tests passed: **758 total**, plus lint/typecheck, configured production build/sample exclusion, combined preview build/inclusion guards and independent settings-only/student-only preview flags. Compiled student and existing settings previews passed desktop/375/320px browser interactions with no overflow, external requests or page errors. The actual `/student` route also passed through the existing Supabase SDK with three synthetic sessions and intercepted authenticated `/Exams` responses: two distinct lists and a successful empty list. These checks do **not** prove real Auth, server eligibility or hosted database behavior; SQL tests use single-connection PGlite/PG18.6 rather than the hosted environment.

Those totals predate the October 15 main integration and are not current combined-source evidence. The merged student-list mock remains a separate reusable control, not a real roster endpoint or Builder. See its [handoff](student-list-upload.md) and the [My Exams screenshot/review guide](../previews/student-exams.md).

### Post-integration verification (2026-10-15)

After integrating main `b6a9f14`, fresh runs passed **710 frontend tests across 24 files + 264 backend tests + 29 local SQL tests = 1,003 tests**, plus lint/typecheck, normal-production/all-preview builds and all three artifact guards. Each preview's independent single-flag build also passed. All three compiled previews passed desktop/375/320px browser interactions without external requests/page errors. The actual `/student` route passed three synthetic Supabase SDK sessions and intercepted authenticated responses. Four synthetic screenshots were captured and visually inspected.

### Draft publication evidence (2026-10-15, code head `09e5ea5`)

Published draft PR #23 passed hosted [backend tests](https://github.com/Ulrixon/VIVA/actions/runs/38840051309), [frontend tests](https://github.com/Ulrixon/VIVA/actions/runs/38840051281), and [Pages build/deployment](https://github.com/Ulrixon/VIVA/actions/runs/38840051380). The [hosted mock entry](https://pr-23.viva-dev.pages.dev/previews/student-exams/) passed A/B/empty, loading/failure/retry, stale-response and responsive flows at 1280/375/320px, with zero external API/Auth requests or page errors. All four hosted screenshots returned HTTP 200 with image/png and byte-matched the committed captures.

GitHub read-back reported `MERGEABLE` against main `b6a9f14`, meaning no merge conflict; `BLOCKED` reflected draft/protection restrictions, not a conflict. No PR merge occurred. These run IDs and browser/image checks belong to `09e5ea5`; the documentation-only follow-up changes the head and requires its own CI/preview read-back. None of this establishes Rahil/Anil's missing contract, the real uppercase backend endpoint or hosted student-account eligibility.

## Coordination and remaining real acceptance

Rahil: approve exact response fields/envelope/submission-null semantics, state mappings, date/timezone representation, ordering/pagination (including the provisional 1,000-row cap) and failure contract. Existing `GET /Exams` path alone does not settle its JSON.

Anil: implement the verified caller's eligible published list across their courses; require active `public.users`, course-student membership and active exam roster. Include only their active submission; no other student's state, private object keys, unpublished metadata or privileged service secrets. Recheck access on detail/submission/feedback routes separately. Align with the schema and course-specific TA roles; do not add fictional enrollment flags or use browser filtering as permission enforcement.

After contract/endpoint review, wire the approved response mapping and deploy the backend through its normal reviewed process, then verify with **two real approved synthetic student Auth accounts** and a third no-exams account: disjoint/appropriate eligible exams, correct own shared-exam submission state, published/roster/profile/course changes reflected, successful empty, real auth/failure/retry and no stale data on account changes. Those hosted checks are pending, not proven by sample fixtures or a health/CI check. No new student accounts/records, SQL migration, infrastructure apply or secret change is authorized by this frontend task.

## `GET /StudentExam?exam_id=` — one exam's instructions and questions (2026-11-11)

Added for the Take Your Oral Exam page, which until now showed synthetic questions. Student accounts only (other roles get 403). Schema section 26, `viva_student_exam_read`.

- **Who sees it:** the same students `GET /Exams` lists the exam for (active account, published exam, active roster row, `student` enrollment in the course). Anything else, including a missing exam, is `404 Exam not found`, so the reply never shows that an exam the caller may not take exists. Past-due exams stay readable; the upload routes enforce the deadline.
- **Never included:** sample answers (they go to the AI grading assistant only) and the rubric.
- **Errors:** `401` inactive account, `403` not a student account, `404` as above, `422` an ID that isn't a positive BIGINT (checked before any database call), `503` anything unexpected. Database messages are never passed on. The reply is `Cache-Control: no-store`.

```json
{
  "exam_id": "41",
  "course_id": "12",
  "title": "Data structures oral exam",
  "instructions": "Explain your reasoning.",
  "due_at": "2026-11-25T23:59:00.000000Z",
  "questions": [
    { "question_id": "31", "question_number": 1, "prompt": "Explain what a stack is." }
  ]
}
```

`instructions` and `due_at` may be `null`; `questions` is ordered by `question_number` (1, 2, 3…) and may be empty. The frontend (`frontend/src/lib/studentRecordingApi.ts`) checks the student's eligibility with `GET /Exams` first, then loads this, and refuses a reply for another exam or course, with extra fields, or with questions out of order. An exam with no questions is shown as not ready, because recordings and drafts are kept per question.
