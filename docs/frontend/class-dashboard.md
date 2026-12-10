# Class dashboard (task 17.3)

The instructor dashboard reads the selected exam through `GET /ExamStatistics`. The API validates the result of the course-authorized `viva_exam_statistics` SQL function. [Statistics contract](../api/exam-statistics-contract.md)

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

The [frontend client](../../frontend/src/lib/examStatistics.ts) requests `GET /ExamStatistics?exam_id=<id>` with the signed-in session. It checks the response shape and verifies that distribution counts add up. The API returns 403 for a caller without course-instructor access, 404 when the exam is missing, and 503 if the statistics service is unavailable or returns an invalid result.

## Demo

`/previews/submission-video/#dashboard` (preview build with `VIVA_SUBMISSION_VIDEO_PREVIEW=true`): statistics built in the browser from the demo final grades (`lib/examStatisticsDemo.ts`), checked by the same parser. "Graded oral exam" has four graded students; "Algorithms oral exam" two; "Empty roster exam" none. Synthetic data only.
