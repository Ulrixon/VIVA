# Task 13.2 — ARC grading call (Rahil Desai)

## 2026-11-18 — slice A: grading worker
- `services/grader/worker.py`: CS Launch worker that pulls jobs like the transcriber. `POST /internal/grading/next` gives `{job_id, request}` (the API runs `build_request`); the worker calls ARC once (180 s wait) and posts `{job_id, response}` or `{job_id, error}` to `/internal/grading/result`. Reason codes: `bad_job`, `arc_timeout`, `arc_unreachable`, `arc_http_<status>`, `arc_bad_json`. It sleeps after any failure so an ARC outage cannot fail the whole queue. Design: `docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md`.
- Guards: the ARC URL comes only from the worker's env (https); the request must use `gpt-oss-120b` and be at most 300,000 characters. Logs never carry the key, the secret, transcript text or ARC's reply.
- Tests: 41 worker tests (ARC and API mocked) pass locally; CI does not run `services/*` tests.
- Live check on the VT VPN, synthetic fixture only (2026-11-18): the image built (Docker Desktop's pulls from ghcr.io were refused, so the official uv 0.9.7 release binary was supplied as the `ghcr.io/astral-sh/uv:0.9.7` build context; checksum matched). The container, against a throwaway fake API, got an ARC reply in 40 s and `check_reply` accepted 4/4 criteria. With the wait forced to 2 s, the worker posted `arc_timeout`.
- Not done: image workflow, Kubernetes Deployment and Secret, any deploy. These wait for slice B, since the routes do not exist yet.
- Decision (Rahil Desai, 2026-11-18): a thin worker; the API builds the request and checks the reply. Reason: prompt changes ship with the auto-deployed backend; the worker image deploys by hand.
- Decision (Rahil Desai, 2026-11-18): the frontend split. 13.2 owns the Start button, the status banner and polling, and calls `refreshCriterionEvidence()` (PR #67). 13.5 (Cheng-Shun Chuang, Sprint 5) shows the per-criterion score, rationale and Unsupported badge.
- Who may start: `docs/Roles and Permissions.pdf` §4.4 `POST /StartPreliminaryGrading*` — TA: Assigned; Instructor: Own course.
- Open decision: who may read job status and suggestions (the GET is not in the roles matrix) — interim: the `/IndividualSubmission` rule.
- Open decision: may a failed or finished job run again — interim: a duplicate start returns the existing job; a failed job may be restarted; old suggestion rows are kept.
- Open decision: does the 13.2 demo show per-criterion scores before 13.5 — interim: banner plus evidence highlight only.
- Dependency: job table (queued/running/done/failed, attempts, lease, one per submission) plus claim, result and suggestion-save SQL — Anil Kommineni (schema owner).
- Dependency: the 13.3 citation checker, between `check_reply` and the save — Anil Kommineni.
- Dependency: PR #67 merged before the refresh call — Cheng-Shun Chuang.
- For slice B: the job lease must cover the ARC wait plus result posting (about 385 s worst case); `/result` returns 200 on success; `require_worker` takes the secret name (`GRADING_WORKER_SECRET`).
