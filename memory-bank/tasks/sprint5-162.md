# Sprint 5 16.2 — Show student feedback with keyboard-accessible video evidence

## 2026-11-25

My Exams now links submitted attempts to a student-only feedback page. It checks the current account’s eligible exams before requesting approved feedback. Video.js uses the student feedback recording on first load and link renewal. A change of account or exam clears the view.

26 focused frontend tests, TypeScript and production build. Chromium logged in, jumped by keyboard to 2 seconds and back to 0, checked a criterion without evidence kept playback unchanged, opened a pending exam, and changed accounts. Synthetic HTTP responses supplied the unavailable feedback service.

Implemented but awaiting Rahil’s 16.1 integration. The permission document specifies GET /Feedback; the proposed exam/submission/owner, approved, criteria and signed video fields are isolated in the adapter. Hosted owner, approval and link-renewal enforcement still need Rahil’s endpoint. The Figma walkthrough leaves the dedicated results page open.

The complete frontend suite passed 2,466 tests. The PR-only demo at /previews/sprint5/student-feedback/ uses synthetic records. The production and review artifact guards verify that it ships only in the review build.
