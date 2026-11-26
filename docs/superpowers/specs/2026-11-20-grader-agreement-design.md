# Grader agreement per grader pair (task 20.3)

## Intent

An instructor checks how consistently TAs graded an exam before approving
its grades (task 12.4). Task 20.3 provides the numbers: score gaps,
agreement rates and weighted Cohen's kappa for each pair of graders who
scored the same submissions.

## Goals

- `GET /GraderAgreement?exam_id=<id>` returns, for each grader pair, the
  agreement statistics over all criteria and for each criterion.
- Works before approval, since it informs the approval.
- Same access rule and layering as `GET /ExportGrades`.

## Non-goals

- No UI. The approval panel is task 12.4; a page that shows these
  numbers belongs to whoever owns that view.
- No CSV, no per-student listing, no changes to scores.

## Anti-goals

- Never return another course's scores, and never let a TA or student
  read the pair statistics (see Open decisions).
- Never report a kappa that the data cannot support: it is `null` instead.

## Approaches

- **A (chosen):** a server-only SQL function checks access and returns the
  paired scores; a Python service computes the statistics. Matches
  `viva_grade_export`; the statistics are plain Python, unit tested with
  synthetic data. Cost: a new schema section that the schema owner should
  review.
- B: Python reads the tables with the service key and checks access itself.
  Rejected: moves the access check out of SQL, unlike every other route.
- C: compute kappa in PL/pgSQL. Rejected: awkward and hard to test.

## Design

**SQL, schema section 30 `viva_grader_agreement(p_actor_id uuid, p_exam_id bigint) RETURNS jsonb`.**
Checks in the same order and with the same codes as `viva_grade_export`:
PT401 inactive or missing account, PT422 bad exam ID, PT404 no exam,
PT403 caller has no `instructor` enrollment in the exam's course. No
approval requirement. Returns the exam's criteria (`id`, `name`,
`max_points`), the graders who appear (`id`, `full_name`, `email`), and one
row per pair of `criterion_scores` on the same submission and criterion
from two different graders, for the exam's criteria, on active submissions
of active assignments (same filter as the export, without
`status = 'approved'`). Read-only, no audit row. `SECURITY INVOKER`,
granted to `service_role` only.

**Python.** `controllers/grader_agreement.py` (instructor account role,
like the export), `repositories/grader_agreement.py` (PostgREST RPC,
same error mapping), `schemas/grader_agreement.py` (validates the reply),
`services/grader_agreement.py` (statistics).

**Statistics per unordered grader pair**, over all criteria and per
criterion:

- `items`: score pairs compared; `submissions`: distinct submissions.
- `mean_gap` and `max_gap`: absolute point difference.
- `exact_agreement`: share of pairs with equal points.
- `mean_total_gap`: mean absolute difference of the two graders' totals,
  over submissions where both scored every one of the exam's criteria;
  `null` when there are none.
- `weighted_kappa`: quadratic-weighted Cohen's kappa. Disagreement weight
  for scores a, b on a criterion is `((a - b) / max_points)^2`, so it works
  with fractional points and different maximums. Observed disagreement is
  the mean weight over the pairs; expected is the mean weight over every
  combination of the first grader's and the second grader's scores on that
  criterion. kappa = 1 - observed / expected. Pooled over criteria with at least 2 items: sum their observed and expected totals before dividing (a single item has no spread and would pull kappa toward 0). `null` when
  there are fewer than 2 items or expected disagreement is 0.

Decimals stay `Decimal` until the response, which sends numbers as
strings like the export (`trim_scale`).

## Tests

- Python unit tests for the statistics with hand-computed cases: perfect
  agreement (kappa 1), chance-level case, fractional points, two criteria
  with different maximums pooled, the `null` cases.
- Route tests: unauthenticated 401, student/TA account 403, error mapping.
- `database/tests/grader_agreement.integration.test.mjs` like the export
  test: a TA enrolled in the course gets PT403, an instructor of another
  course gets PT403, an older attempt and a removed student are excluded.

## Open decisions

- Open decision: who may read grader agreement? — course instructors only,
  or also TAs, or as `docs/Roles and Permissions.pdf` defines analytics —
  interim: instructors enrolled in the course, like the export.

## Implementation calls in this design (not yet reviewed by the team)

- Quadratic weights rather than linear: the usual choice for ordinal
  rubric scores; the response names the weighting so it can change.
- No audit row for reading: the route changes nothing.
- Section number 30 (sections 28 and 29 went to grade approval and grading jobs, 2026-11-21) and file names follow the export.

## Dependency

- Dependency: review of the new schema section — schema owner Anil
  Kommineni.
