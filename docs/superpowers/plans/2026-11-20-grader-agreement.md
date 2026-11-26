# Grader Agreement (task 20.3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `GET /GraderAgreement?exam_id=` gives a course instructor score gaps, exact-agreement rates and quadratic-weighted Cohen's kappa for each grader pair on an exam.

**Architecture:** A server-only SQL function (schema section 29) checks access and returns paired criterion scores; a FastAPI route calls it over PostgREST like `GET /ExportGrades`; a pure Python module computes the statistics.

**Tech Stack:** PostgreSQL/PL/pgSQL (PGlite tests via `node:test`), Python FastAPI on Workers, pydantic, pytest via `uv run pytest`.

**Spec:** `docs/superpowers/specs/2026-11-20-grader-agreement-design.md`

## Global Constraints

- Access: instructor account role and an `instructor` enrollment in the exam's course; no approval requirement.
- Errors match `viva_grade_export`: PT401, PT422, PT404, PT403 (message `Grader agreement is not permitted`).
- Same submission filter as the export, without `status = 'approved'`: `s.is_active` and an `exam_assignments` row with `status = 'active'`.
- Kappa weight `((a - b) / max_points)^2`; pooled kappa = 1 - Σ observed totals / Σ expected totals; `null` with fewer than 2 items or zero expected disagreement.
- Numbers leave the API as decimal strings; ratios, gaps and kappa rounded to 4 places.
- Read-only: no audit row, no writes. `SECURITY INVOKER`, `service_role` only.
- Fixtures synthetic only.

## Review Focus

- A submission scored by three graders (instructor take-over): it yields three pairs, each counted under its own pair. Test in Task 2 (SQL) and Task 1 (grouping).
- A criterion only one grader of a pair scored: not an item, and the pair's `mean_total_gap` skips that submission. Test in Task 1.
- Every item at the same score (expected disagreement 0): kappa `null`, not a division error. Test in Task 1.
- Negative kappa (worse than chance) is reported, not clamped. Test in Task 1.
- An exam with no second grading at all: `200` with `pairs: []`, not an error. Test in Task 2 and Task 3.

---

### Task 1: Statistics

**Files:**
- Create: `backend/src/services/grader_agreement_stats.py`
- Test: `backend/tests/test_grader_agreement_stats.py`

**Interfaces:**
- Produces: `ScorePair = tuple[str, str, str, str, Decimal, Decimal]` = `(submission_id, criterion_id, grader_a, grader_b, points_a, points_b)`;
  `agreement(pairs: list[ScorePair], max_points: dict[str, Decimal]) -> list[dict]` returning, per `(grader_a, grader_b)` in sorted order,
  `{"graders": [a, b], "overall": Stats, "criteria": [{"criterion_id": id, **Stats}]}` (criteria sorted by `max_points` dict order);
  `Stats` keys: `items` int, `submissions` int, `mean_gap`, `max_gap`, `exact_agreement`, `weighted_kappa` (str or None); `overall` also has `mean_total_gap` (str or None).

- [ ] **Step 1: Write the failing tests** (decimal strings from `fmt`; `D = Decimal`)
  - `test_perfect_agreement`: criterion `c1` max 3, pairs (1,1),(2,2),(3,3) → kappa `"1"`, `exact_agreement` `"1"`, `mean_gap` `"0"`.
  - `test_opposite_scores_are_negative`: max 2, (0,2),(2,0) → kappa `"-1"`, `max_gap` `"2"`.
  - `test_fractional_points_at_chance`: max 2, (1.5,2),(2,2) → kappa `"0"`, `mean_gap` `"0.25"`, `exact_agreement` `"0.5"`.
  - `test_no_spread_gives_null_kappa`: max 2, (2,2),(2,2) → kappa `None`.
  - `test_one_item_gives_null_kappa`: one pair → kappa `None`.
  - `test_pooled_kappa_weights_by_items`: `c1` max 2 pairs (0,0),(2,2); `c2` max 4 pairs (0,4),(4,0) on the same two submissions → overall kappa `"0"`, `c1` kappa `"1"`, `c2` kappa `"-1"`.
  - `test_total_gap_only_on_fully_scored_submissions`: two criteria; submission s1 has both (gap totals 1), s2 has only `c1` → `mean_total_gap` `"1"`, `submissions` 2; with no fully scored submission → `None`.
  - `test_three_graders_make_three_pairs`: one submission scored by g1,g2,g3 → pairs `[g1,g2]`,`[g1,g3]`,`[g2,g3]`.
- [ ] **Step 2: Run** `cd backend && uv run pytest tests/test_grader_agreement_stats.py -v` — expected FAIL (module missing).
- [ ] **Step 3: Implement** `agreement` and `fmt(x: Decimal) -> str` (`round(x, 4)`, normalize, fixed notation, `"-0"` → `"0"`). Per criterion: observed = Σ w over items; expected = n · mean w over all n² combinations of the pair's a-scores and b-scores. Kappa = 1 − Σobs/Σexp.
- [ ] **Step 4: Run** the same command — expected PASS.
- [ ] **Step 5: Commit** `feat(stats): grader agreement and weighted kappa (task 20.3)`.

### Task 2: SQL section 29

**Files:**
- Modify: `database/viva_schema.sql` (change-history line dated 2026-11-20; new section `-- 29. SERVER-ONLY GRADER AGREEMENT` at the end)
- Modify: `database/README.md` (one sentence on section 29)
- Test: `database/tests/grader_agreement.integration.test.mjs` (setup copied from `grade_export.integration.test.mjs`)

**Interfaces:**
- Produces: `public.viva_grader_agreement(p_actor_id uuid, p_exam_id bigint) RETURNS jsonb` =
  `{"exam_id": text, "criteria": [{"id": text, "name": text, "max_points": text}], "graders": [{"id": uuid, "full_name": text|null, "email": text}], "pairs": [{"submission_id": text, "criterion_id": text, "grader_a": uuid, "grader_b": uuid, "points_a": text, "points_b": text}]}`;
  `grader_a < grader_b`; numbers via `trim_scale(...)::text`; criteria ordered by `rubric_criteria` position then id; graders only those in `pairs`.

- [ ] **Step 1: Write the failing tests**: instructor gets the expected `pairs` for a main + second grader; TA-enrolled caller → PT403; other course's instructor → PT403; inactive → PT401; missing exam → PT404; `0` → PT422; inactive submission and removed student excluded; single grader → `pairs: []`; three graders on one submission → three pairs; score on another exam's criterion excluded; `anon`/`authenticated` cannot execute; no `audit_logs` row written.
- [ ] **Step 2: Run** `cd database && npm test` — expected FAIL (function missing).
- [ ] **Step 3: Implement** the function, guards copied in order from `viva_grade_export`; pairs from a self-join `criterion_scores a JOIN criterion_scores b ON same submission_id, criterion_id AND a.grader_id < b.grader_id`. `REVOKE … FROM PUBLIC, anon, authenticated; GRANT … TO service_role; NOTIFY pgrst, 'reload schema';`
- [ ] **Step 4: Run** `cd database && npm test` — expected all PASS (including existing suites).
- [ ] **Step 5: Commit** `feat(db): viva_grader_agreement, section 29 (task 20.3)`.

### Task 3: Route

**Files:**
- Create: `backend/src/schemas/grader_agreement.py`, `backend/src/repositories/grader_agreement.py`, `backend/src/services/grader_agreement.py`, `backend/src/controllers/grader_agreement.py`, `docs/api/grader-agreement-contract.md`
- Modify: `backend/src/app.py` (include router), `backend/tests/test_route_guards.py` (`("GET", "/GraderAgreement"): {"instructor"}`, sample `/GraderAgreement?exam_id=7`, repository module list), `backend/README.md` (one line)
- Test: `backend/tests/test_grader_agreement.py` (fixtures in the style of `test_grade_export.py`)

**Interfaces:**
- Consumes: `agreement` from Task 1; the SQL reply from Task 2.
- Produces: `GET /GraderAgreement?exam_id=<ID_PATTERN>` → `200 {"exam_id", "weighting": "quadratic", "criteria": [...as SQL], "graders": [...as SQL], "pairs": agreement(...)}` with `Cache-Control: no-store`.

- [ ] **Step 1: Write the failing tests**: happy path (RPC URL `…/rest/v1/rpc/viva_grader_agreement`, body `{"p_actor_id", "p_exam_id"}`, response shape and one kappa value); empty `pairs` → 200 `pairs: []`; bad `exam_id` never reaches the database; PT401/403/404/422 mapped like the export; reply with an extra field, a non-decimal score, or a pair naming an unknown criterion → 503; unreachable database → 503; PT messages match section 29 of the schema (as `test_passed_on_messages_match_the_schema`).
- [ ] **Step 2: Run** `cd backend && uv run pytest tests/test_grader_agreement.py tests/test_route_guards.py -v` — expected FAIL.
- [ ] **Step 3: Implement** schema (`Strict` models, `DECIMAL_PATTERN` from `schemas.grade_export`), repository (copy of the export repository without PT409, message `Grader agreement service unavailable`), service (validate, convert to `Decimal`, call `agreement`), controller (`require_account_role("instructor")`). Contract doc: request, access, errors, response, and the kappa definition from the spec, with the open decision on TA access.
- [ ] **Step 4: Run** `cd backend && uv run pytest` — expected all PASS.
- [ ] **Step 5: Commit** `feat(api): GET /GraderAgreement (task 20.3)`.

### Task 4: Verify and hand off

- [ ] Run `cd backend && uv run pytest` and `cd database && npm test`; record counts.
- [ ] Propose (do not apply without approval) memory-bank updates to `active-context.md`, `progress.md`, and the open decision on TA access in `decisions-and-open-questions.md`.
- [ ] No push, PR or deploy without Rahil's OK; merging `backend/**` deploys `viva-dev-api`.
