# Sprint 5 13.5 — Show checked AI suggestions on every rubric criterion

## 2026-11-25

The authenticated grading workspace returned supported suggestions only. It now also returns the newest unsupported or failed checker verdict, with no points or citations. The existing supported payload, score actions and human grades keep their contract. A speaker correction invalidating a citation also removes the offer.

53 backend workspace tests, 39 focused frontend tests, TypeScript and production build. Chromium signed into the real instructor route using synthetic API responses, selected another criterion and refreshed evidence. Zero grading writes; a supported 0/4, unsupported suggestion, saved human 3/4, and missing suggestion remained distinct.

Implemented and verified locally. The additive workspace API must be deployed to expose unsupported verdicts on hosted submissions.

The complete frontend suite passed 2,461 tests. The PR-only demo at /previews/sprint5/ai-suggestions/ uses synthetic records. The production and review artifact guards verify that it ships only in the review build.
