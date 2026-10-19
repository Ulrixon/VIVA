# Sprint 2 API Contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Write the three contract documents for tasks 7.1, 8.1 and 11.1 so that Cheng-Shun, Anil and Wei-Ju can build and test against them.

**Architecture:** Three Markdown files in `docs/api/`, one per task, in the style of `docs/api/upload-contract.md`. Each is a faithful expansion of its section in the spec, with no new decisions. These are documentation deliverables, so each task ends in a factual and consistency check, not a TDD cycle.

**Tech Stack:** Markdown. Checks use `grep` and `python3`.

**Spec:** `docs/superpowers/specs/2026-10-18-sprint2-api-contracts-design.md`

## Global Constraints

- Branch `docs/sprint2-api-contracts` (no upstream). Do not push or open a PR until Rahil approves (Task 4).
- Commits list only Rahil as author. No `Co-Authored-By` trailer.
- Do not edit `docs/api/student-list-upload.md`, `docs/api/student-exams.md`, `database/viva_schema.sql`, `memory-bank/` or any teammate's file.
- Copy every value from the spec exactly: field names, status codes, `code` strings, limits (1 to 1000 entries, 15-minute links), sort orders.
- Each doc starts with a status line: `Status (2026-10-18): proposed by Rahil Desai; needs review from <names from the spec>.` It lists Sources, then Conventions (copy the spec's Conventions bullets word for word), then endpoints, errors, open decisions and dependencies that apply to that doc.
- Open decisions are listed before rulings. Each keeps the spec's `Open decision: <question> — <options> — <interim>` content.
- Example IDs use the large BIGINT string `"9007199254740993"` somewhere in each doc, so clients see that IDs exceed JavaScript's safe-integer range. All example data is synthetic (`@vt.edu` placeholder names, no real people).

## Review Focus

1. Malformed body vs. row errors: an empty `students`, empty `add` plus `remove`, or more than 1000 entries gets FastAPI's schema `422` (list `detail`, no `code`). Only per-entry problems get `422 invalid_rows`. Pinned in Task 1, Step 1.
2. Email normalization: `" A@VT.EDU "` is trimmed and lowercased, and `a@vt.edu` plus `A@vt.edu` in one request is `duplicate_email`. Pinned in Task 1, Step 1 (worked example).
3. 403 vs. 404: an instructor asking about another course's existing exam gets 403, and a nonexistent `exam_id` gets 404. Pinned in Task 1, Step 1 and Task 3, Step 1.
4. Nulls: `due_at: null` sorts last, `full_name: null` for invites, and `report: null` when there is no report. Pinned in Tasks 1, 2 and 3 examples.
5. Unknown outcome: a `503` on a roster write means the outcome is unknown; the client reloads with `GET /StudentList` before retrying. Pinned in Task 1, Step 1.

## Shared check command

Every task runs this against its file. Set `DOC` in the same shell command. It parses every fenced `json` block and fails on placeholders:

```bash
python3 -I - "$DOC" <<'EOF'
import json, re, sys
text = open(sys.argv[1]).read()
blocks = re.findall(r"```json\n(.*?)```", text, re.S)
for i, b in enumerate(blocks):
    json.loads(b)
bad = re.findall(r"\b(TBD|TODO|FIXME)\b|\?\?\?", text)
print(f"{len(blocks)} json blocks ok" if not bad else f"PLACEHOLDERS: {bad}")
sys.exit(1 if bad or not blocks else 0)
EOF
```

Example placeholders such as `"<opaque>"` must sit inside JSON strings, so they still parse.

---

### Task 1: Roster contract (task 7.1)

**Files:**
- Create: `docs/api/student-list-contract.md`

**Interfaces:**
- Consumes: spec §"7.1 Roster", §"Negative authorization cases" (roster rows), and the matching Open decisions and Dependencies.
- Produces: the roster object `{exam_id, revision, roster:[{email, full_name, status}]}`; the counters `added`, `invited`, `skipped`, `removed`; the error codes `exam_not_found`, `roster_changed`, `invalid_rows`; and the row codes `invalid_email`, `duplicate_email`, `ineligible_student`, `conflicting_entry`. Task 3 links to this doc for "students who have not submitted".

- [ ] **Step 1: Write the doc**

Sections, in order:
1. Status, Sources, Conventions.
2. Roster object, with the spec's example.
3. Who may call.
4. `GET /StudentList` (proposed).
5. `POST /UploadStudentList`. Include a worked example: a request with `" A@VT.EDU "`, `"a@vt.edu"`, `"not-an-email"` and the email of an unverified signup, and the full `422 invalid_rows` response (`index` 1 `duplicate_email`, `index` 2 `invalid_email`). Then a second, valid request and its `200`, showing the unverified email as `invited`.
6. `PUT /UpdateStudentList`. Include a `409 roster_changed` example.
7. The error table, plus one line each for Review Focus 1, 3 and 5.
8. "Differences from the 7.5 mock", linking `student-list-upload.md`.
9. Negative authorization cases (roster rows only).
10. Open decisions: all-or-nothing, re-add, `full_name`/`sis_user_id`, limits.
11. Dependencies: Anil's approval, the `auth.users` helper.

- [ ] **Step 2: Check the doc**

Run: `DOC=docs/api/student-list-contract.md` then the shared check.
Expected: `N json blocks ok`, where N ≥ 6.

Run: `grep -oE '\b(exam_not_found|roster_changed|invalid_rows|invalid_email|duplicate_email|ineligible_student|conflicting_entry)\b' docs/api/student-list-contract.md | sort -u | wc -l`
Expected: `7`.

Run: `for t in exam_assignments roster_invites email_confirmed_at claim_roster_invites enrollments course_role full_name; do grep -q "$t" database/viva_schema.sql || echo "MISSING $t"; done`
Expected: no output.

Manual check: compare the doc against the spec's §7.1 line by line. Every rule is present, nothing is added, and the PUT `index` order is "`add` first, then `remove`".

- [ ] **Step 3: Commit**

```bash
git add docs/api/student-list-contract.md
git commit -m "docs: roster API contract for task 7.1"
```

### Task 2: Exam list contract (task 8.1)

**Files:**
- Create: `docs/api/exams-contract.md`

**Interfaces:**
- Consumes: spec §"8.1 `GET /Exams`" and its negative-case rows.
- Produces: the response `{student_id, exams:[{exam_id, course_id, title, due_at, is_published, submission:{submission_id, status}|null}]}` for Anil (8.3) and Wei-Ju (8.5).

- [ ] **Step 1: Write the doc**

Sections, in order:
1. Status, Sources, Conventions.
2. Request (no body, no query).
3. `200` example with three exams: one with a submission, one with `submission: null`, and one with `due_at: null` placed last (Review Focus 4).
4. Empty `200` example.
5. Who may call, and the row rules.
6. Sort order.
7. Errors.
8. A table of the six `submissions.status` values, with no display labels (the labels belong to 8.4).
9. A "Matches the 8.4 proposal" note linking `student-exams.md`, stating that no field changed.
10. Negative cases.

- [ ] **Step 2: Check the doc**

Run: `DOC=docs/api/exams-contract.md` then the shared check.
Expected: `N json blocks ok`, where N ≥ 2.

Run: `for s in uploaded transcribing ready_for_grading error graded approved; do grep -q "\`$s\`" docs/api/exams-contract.md || echo "MISSING $s"; done`
Expected: no output.

Run: `python3 -I -c "import re,json,sys;t=open('docs/api/exams-contract.md').read();k=set(json.loads(re.findall(r'\`\`\`json\n(.*?)\`\`\`',t,re.S)[0])['exams'][0]);print(sorted(k))"`
Expected: `['course_id', 'due_at', 'exam_id', 'is_published', 'submission', 'title']`. These are the same keys as in `student-exams.md`.

- [ ] **Step 3: Commit**

```bash
git add docs/api/exams-contract.md
git commit -m "docs: GET /Exams contract for task 8.1"
```

### Task 3: Submissions contract (task 11.1)

**Files:**
- Create: `docs/api/submissions-contract.md`

**Interfaces:**
- Consumes: spec §"11.1 Submissions", its negative-case rows, the TA "Assigned" and removed-student Open decisions, and the implementer and presigning Dependencies. It links to Task 1's doc for the roster.
- Produces: the `ClassSubmissions` row `{submission_id, student:{student_id, email, full_name}, status, error_message, uploaded_at, duration_ms, has_report}` and the `IndividualSubmission` response (row plus `exam_id`, `is_active`, `video:{url, expires_at}`, `report:{url, expires_at}|null`).

- [ ] **Step 1: Write the doc**

Sections, in order:
1. Status, Sources, Conventions.
2. `GET /ClassSubmissions`, with an example of two rows (one `error`, one `uploaded` with a report).
3. `GET /IndividualSubmission`, with an example showing `report: null` and synthetic signed URLs such as `"https://example.invalid/signed?..."`. Never use a real host.
4. One "Never includes" line: no scores, no `final_comment`, no object keys.
5. Who may call, for each endpoint.
6. Errors. Include the 403-vs-404 line (Review Focus 3).
7. Negative cases.
8. Open decisions: TA "Assigned", removed-student access, and limits. Copy each line word for word from the spec, so Task 4 Step 2 removes the duplicate limits line.
9. Dependencies: implementer not assigned, V1 presigning.

- [ ] **Step 2: Check the doc**

Run: `DOC=docs/api/submissions-contract.md` then the shared check.
Expected: `N json blocks ok`, where N ≥ 2.

Run: `grep -nE 'r2_key|final_comment|score' docs/api/submissions-contract.md`
Expected: matches only on the "Never includes" line.

Run: `for t in exam_graders submission_graders is_active report_r2_key duration_ms error_message; do grep -q "$t" database/viva_schema.sql || echo "MISSING $t"; done`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add docs/api/submissions-contract.md
git commit -m "docs: submission read contracts for task 11.1"
```

### Task 4: Cross-document check and handoff

**Files:**
- Modify (only if the check finds a mismatch): the three docs above.

**Interfaces:**
- Consumes: the three docs from Tasks 1–3.
- Produces: a review-ready branch and a draft PR body for Rahil to approve.

- [ ] **Step 1: Check that the Conventions blocks are identical**

Run: `for f in student-list exams submissions; do awk '/^## Conventions/{p=1;next}/^## /{p=0}p' docs/api/$f-contract.md | md5; done`
Expected: three identical hashes.

- [ ] **Step 2: Check the Open decisions against the spec**

Run: `grep -h '^- Open decision:' docs/api/*-contract.md | sort -u | wc -l`
Expected: `6`, the same as `grep -c '^- Open decision:' docs/superpowers/specs/2026-10-18-sprint2-api-contracts-design.md`.

- [ ] **Step 3: Draft the PR body in chat (do not create the PR)**

Include:
- the three docs and their tasks;
- "Differences from the 7.5 mock" (copied from Task 1);
- "No change for 8.4";
- the six Open decisions;
- the Dependencies;
- the checks that were run (name them as documentation checks, not tests);
- the reviewers to request: `anilkommi`, `Ulrixon`, `WeiJuLi`.

Also propose `memory-bank/active-context.md` and `progress.md` edits as text. Do not apply them.

- [ ] **Step 4: Stop for Rahil's approval**

Push, open the PR, request reviews and apply the memory-bank edits only after an explicit yes. Report CI only from a completed run on the pushed HEAD SHA.
