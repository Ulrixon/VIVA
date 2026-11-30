# Sprint 5 17.4 / 20.7 — Compare two sections of one course by rubric criterion

## 2026-11-25

One reusable component covers both backlog records. It selects two distinct sections within one course and term, matches the supplied shared criterion IDs, labels both sections and preserves zero versus missing data. A one-section course has no comparison control.

3 focused tests, TypeScript and production build. Chromium checked the example values 0 and 2.75, changed sections to see No data, and switched to the single-section course. Synthetic development fixture only.

Implemented but awaiting 17.1–17.3. Main has course-section rows and exam-local rubric IDs, no chair entitlement, no cross-section criterion key, no authorized section-aggregate response and no chair dashboard route. The component is available for Wei-Ju’s dashboard. Production chair authorization for both sections is unverified; the preview has only synthetic data.

The complete frontend suite passed 2,463 tests. The PR-only demo at /previews/sprint5/section-comparison/ uses synthetic records. The production and review artifact guards verify that it ships only in the review build.
