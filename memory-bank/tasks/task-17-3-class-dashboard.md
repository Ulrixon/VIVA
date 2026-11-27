# Task 17.3 — Class dashboard page

## 2026-11-26 — Implementation (branch `feat/task-17-3-class-dashboard`, from main `ba517a1`)

Context
- 17.1 (Anil, #102) is on main: `viva_exam_statistics` section 34 + `docs/api/exam-statistics-contract.md`. 17.2 endpoint (Rahil) not built.
- Work was first started by mistake on the 20.6 branch (uncommitted) and moved here with `git stash` before any commit.

Built
- `lib/examStatistics.ts`: strict parser of the 17.1 reply, `createExamStatisticsApi` with **proposed** path `GET /ExamStatistics?exam_id=` (assumption: 17.2 passes the SQL reply through unchanged), error messages, percent/duration helpers.
- `components/ExamDashboard.tsx` (+css): summary cards, distribution and per-criterion charts in HTML/CSS with hidden tables, student table with Open; stacked rows on phones.
- `pages/InstructorDashboardPage.tsx`: exam select (?exam=), route `/instructor/dashboard` in InstructorHome, sidebar item "Dashboard" (short label "Stats").
- Demo: `lib/examStatisticsDemo.ts` builds stats from the mock review API's approval state; new "Class dashboard" tab (`#dashboard`) in the submission-video preview.
- Docs: `docs/frontend/class-dashboard.md`.

Verification (2026-11-26, local)
| Check | Result |
| --- | --- |
| Frontend | 2,548 pass (new: examStatistics, ExamDashboard, examStatisticsDemo; nav tests now expect 5 links); tsc; oxlint no new warnings |
| Builds + guards | production + all-preview builds, 14 guards (preview needs `VIVA_SPRINT5_PREVIEW=true`) |
| Chrome, demo | exam switch, empty exam, Open → grading workspace; no page overflow at 1280 and 375 px (fixed: hidden table was 100% wide; mobile student rows stacked) |

Open
- 17.2 endpoint name and reply shape must match `STATISTICS_PATH` and the parser; tell Rahil. Until then the live page shows the 404 message.
- No hosted data check.
