# Sprint 5 18.3 — Close preliminary grading after approval and record the E2E failure

## 2026-11-25

At the grading step an instructor could start preliminary grading on an approved submission. The database explicitly rejects this request with 409. The workspace now explains why grading is closed. Approved scores, feedback and export readiness retain their existing behavior.

The same signed-in Chromium scenario failed on main with one rejected POST and passed after the fix with zero grading requests. 21 focused Vitest tests and production build passed. Captures show original and fixed behavior using synthetic service responses.

Implemented and verified for this frontend regression. Anil’s 18.1 scenario/trace is absent from the fetched branches and CI. Full login → create → submit → transcribe → grade → export and post-merge CI remain unverified. The observed 409 is expected backend behavior and needs no 18.2 fix.

The combined Sprint 5 run exposed a test setup failure when 19.3 read the locked summary. The browser fixture now accepts only the authenticated GET for this submission. The exact 409 response was observed again on an untouched build of `4e5c12f`. Both the independent PR and the combined checkout passed the same regression with zero grading writes.
