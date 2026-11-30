# Sprint 5 16.2 — Show student feedback with keyboard-accessible video evidence

## 2026-11-25

My Exams now links submitted attempts to a student-only feedback page. It checks the current account’s eligible exams before requesting approved feedback. Video.js uses the student feedback recording on first load and link renewal. A change of account or exam clears the view.

26 focused frontend tests, TypeScript and production build. Chromium logged in, jumped by keyboard to 2 seconds and back to 0, checked a criterion without evidence kept playback unchanged, opened a pending exam, and changed accounts. Synthetic HTTP responses supplied the unavailable feedback service.

Implemented but awaiting Rahil’s 16.1 integration. The permission document specifies GET /Feedback; the proposed exam/submission/owner, approved, criteria and signed video fields are isolated in the adapter. Hosted owner, approval and link-renewal enforcement still need Rahil’s endpoint. The Figma walkthrough leaves the dedicated results page open.

The complete frontend suite passed 2,466 tests. The PR-only demo at /previews/sprint5/student-feedback/ uses synthetic records. The production and review artifact guards verify that it ships only in the review build.

The hosted Pages example returned the complete sample MP4 for byte-range requests. Chromium could read the duration but reported a seekable range of 0–0. The review page now buffers its small synthetic clip in a revocable object URL for evidence seeking. The authenticated player continues to read the signed recording directly. Chromium then verified both evidence jumps on a static server reproducing the complete-file HTTP 200 response.

## 2026-11-26 — PR #95 merge with main

Merged main at `0b20885`. Student feedback reuses the signed-link parser exported by main for whole videos, individual question clips and reports. A student’s feedback still reads through its own authenticated contract. Chromium verified keyboard seeks at zero and two seconds, no movement without evidence, unapproved results and account switching with synthetic responses.

2555 frontend tests and a production build passed.

A trial merge with the student walkthrough (#93) exposed competing My Exams navigation props. The feedback entry now uses a router link on submitted exam cards. A focused test covers the authenticated link, unsubmitted exams and status-only lists. Signed-in Chromium verified the link, both evidence timestamps and account changes.
