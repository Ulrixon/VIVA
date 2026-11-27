# Class dashboard (task 17.3)

Status (2026-11-26): built by Wei-Ju Li on branch `feat/task-17-3-class-dashboard`. The numbers come from task 17.1 (`viva_exam_statistics`, [contract](../api/exam-statistics-contract.md)) through the task 17.2 endpoint, which is **not built yet**.

## Where

Instructor sidebar → **Dashboard** (`/instructor/dashboard?exam=<id>`). The exam list is the one on the submissions page; the first exam opens by default and the choice stays in the URL.

## What it shows

- **Summary cards:** graded of submitted (and rostered), average score with percent, median with range and standard deviation, mean review time per graded submission, and AI assist (scores started from an AI suggestion, with accepted / overridden / annotated and the mean change).
- **Score distribution:** graded totals in ten 10% bands (100% counts in 90–100).
- **Average per criterion:** mean as a percent of each criterion's points, with range and count.
- **Students:** every rostered student with status and score; **Open** goes to that submission on the submissions page. On phones each student is a stacked row.
- With nothing graded, the cards show counts and dashes, the charts are hidden and the page says why.

Both charts are drawn with HTML and CSS (no chart library) and each has a visually hidden table for screen readers.

## API

`lib/examStatistics.ts` reads `GET /ExamStatistics?exam_id=` (`STATISTICS_PATH`). **This name is a proposal** until task 17.2 decides it; the reply is assumed to be the SQL reply unchanged (snake_case, decimal strings). The parser refuses anything that does not add up (for example bands that do not sum to the graded count), so the page shows an error rather than a wrong number. Errors: 401, 403 (TAs and other instructors), 404 (also shown if the endpoint is missing), others "could not be loaded".

## Demo

`/previews/submission-video/#dashboard` (preview build with `VIVA_SUBMISSION_VIDEO_PREVIEW=true`): statistics built in the browser from the demo final grades (`lib/examStatisticsDemo.ts`), checked by the same parser. "Graded oral exam" has four graded students; "Algorithms oral exam" two; "Empty roster exam" none. Synthetic data only.
