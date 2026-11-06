# Transcription Pipeline (pivot-proof slice) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the parts of Sprint 3 tasks 10.1–10.3 and 12.1 that work whatever the team picks for hosting (Cloudflare or CS Launch) and trigger (Queue or polling), so the remaining work is wiring.

**Architecture:** Three small pieces joined by plain data. (1) A self-hosted WhisperX HTTP service that takes a signed media URL and returns utterances. (2) A pure function that turns utterances into `transcript_segments` rows. (3) One `process_submission` function that calls the service, builds segments and saves them through a server-only RPC. The trigger (Cloudflare Queue consumer or a poller) and the deployment target are left out on purpose. Each one is a single call site to add later.

**Tech Stack:** Backend: FastAPI + httpx (already installed), pytest. Transcriber: separate Python project, FastAPI + WhisperX 3.8.6 (the same version as `eval/speaker_labels`), Docker.

**Spec:** No separate spec. The sources are the schema on `main` (`database/viva_schema.sql` §4 `transcripts`/`transcript_segments`, §6 `criterion_scores`), the decision in PR #46 (self-hosted WhisperX replaces AssemblyAI; not merged yet), and the 10.6 pipeline in `eval/speaker_labels/` (PR #43, Wei-Ju Li).

## Global Constraints

- No new backend dependencies. Transcriber dependencies live only in `services/transcriber/pyproject.toml`.
- Do not edit `database/viva_schema.sql` (schema owner: Anil). The save RPC is a Dependency; propose it, don't write it.
- Do not implement 10.4 (retries/status, Anil) or 10.5 (speaker mapping, Anil). Segments keep `speaker = 'unknown'`.
- Do not edit `eval/speaker_labels/` (Wei-Ju Li). Copy, with attribution, the code that is needed.
- `raw_speaker` ≤ 10 chars; `start_ms >= 0`; `end_ms > start_ms`; `segment_no` starts at 1 (schema CHECKs).
- No student media in tests; use synthetic utterance lists.
- Merging backend changes to `main` deploys `viva-dev-api`. This branch stays a draft PR until the open decisions below are settled.

## Open decisions / dependencies (ledger)

- Open decision: who builds and hosts the transcription service (10.2 was "AssemblyAI"; 10.6 built the WhisperX pipeline)? Options: Rahil as reworked 10.2 / Wei-Ju / shared. Interim: built on this branch as reworked 10.2, not deployed.
- Open decision: trigger for transcription (10.1). Options: Cloudflare Queue consumer / poller on `submissions.status = 'uploaded'` on CS Launch. Proposed 2026-11-05: status polling by a CS Launch worker (`docs/superpowers/specs/2026-11-05-whisperx-worker-design.md`; Workers Free keeps Queue messages only 24 h). Needs team agreement, because 10.1 is written as a Queue. Interim: built on this branch, not deployed.
- Open decision: synchronous `POST /transcribe` (minutes long) vs an async job API (job ID + poll/callback). A Queue consumer (~15 min) and ingress read timeouts (60–100 s) can't hold a call that long. Proposed 2026-11-05 with the polling trigger: neither. The worker pulls from `POST /internal/transcription/next` and posts to `/result`, so no long-lived call exists and `/transcribe` is removed.
- Open decision: where the backend runs (Cloudflare vs CS Launch). Owners: Anil, Cheng-Shun. Interim: this code is plain async Python + httpx and runs on either.
- Dependency: RPC `viva_transcript_save(p_submission_id bigint, p_speech_model text, p_full_text text, p_segments jsonb)`, which inserts `transcripts` + `transcript_segments` in one transaction and sets `submissions.status = 'ready_for_grading'`. Owner: Anil (schema). Proposed payload in Task 3.
  Revised 2026-11-05: the claim step creates the `transcripts` row first, so save updates that row and replaces the segments on replay. PT409 now means the submission is not active.
- Dependency: RPC `viva_transcription_claim()`, which returns at most one `(submission_id, video_r2_key)` for the oldest active `uploaded` submission with `attempts < 3` and increments `attempts` (`FOR UPDATE SKIP LOCKED`, server-only). Owner: Anil (schema). Proposed in `backend/src/repositories/transcripts.py`.
- Dependency: schema columns `transcripts.assemblyai_id` / `speech_model DEFAULT 'universal-3-pro'` are AssemblyAI-specific. Raise with Anil; don't change them.
- Dependency: CS Launch facts the wiki does not give: CPU/RAM quota, outbound egress (Hugging Face model download, R2 GET), GPU on Endeavour (faculty must create the project). Checked in Task 6, run by Rahil manually.
- Dependency: `POST /SubmitScore` auth rule. Roles spec (`docs/Roles and Permissions.pdf`) and `submission_graders` say a grader scores only submissions assigned to them. Task 5 applies that rule; any rule beyond it is an Open decision in the doc.

## Review Focus

- Utterance with start == end (WhisperX word with no duration) → keep it with `end_ms = start_ms + 1`; never drop text. Test in Task 1.
- Utterances out of order or overlapping → sorted by start, numbered in that order, overlap kept. Test in Task 1.
- Transcriber called without or with a wrong bearer token → 401 before any download. Test in Task 2.
- Transcriber returns a non-2xx or malformed JSON → `TranscriptionFailed` raised, nothing saved. Test in Task 4.
- Zero utterances (silent recording) → nothing saved, `TranscriptionFailed("no speech")`, so 10.4 can mark it `error` rather than show an empty transcript. Test in Task 4.

---

### Task 1: Utterances → segment rows (10.3 core)

**Files:**
- Create: `backend/src/transcripts/__init__.py` (empty), `backend/src/transcripts/segments.py`
- Test: `backend/tests/test_transcript_segments.py`

**Interfaces:**
- Produces: `to_segments(utterances: list[dict]) -> list[dict]`. Input items are `{"speaker": str, "start": float, "end": float, "text": str}` in seconds (the shape `eval/speaker_labels/transcribe.py` writes). Output items are `{"segment_no": int, "start_ms": int, "end_ms": int, "raw_speaker": str, "text": str}`. Raises `ValueError` on bad input.

- [ ] **Step 1: Write failing tests**

```python
import pytest
from transcripts.segments import to_segments

def u(speaker, start, end, text): return {"speaker": speaker, "start": start, "end": end, "text": text}

def test_numbers_sorted_segments_in_ms():
    rows = to_segments([u("SPEAKER_01", 2.5, 4.0, "yes"), u("SPEAKER_00", 0.0, 2.25, " hi there ")])
    assert rows == [
        {"segment_no": 1, "start_ms": 0, "end_ms": 2250, "raw_speaker": "SPEAKER_00", "text": "hi there"},
        {"segment_no": 2, "start_ms": 2500, "end_ms": 4000, "raw_speaker": "SPEAKER_01", "text": "yes"},
    ]

def test_zero_length_kept_one_ms():
    assert to_segments([u("A", 1.0, 1.0, "ok")])[0]["end_ms"] == 1001

def test_blank_text_dropped_and_renumbered():
    rows = to_segments([u("A", 0, 1, "  "), u("A", 1, 2, "word")])
    assert [r["segment_no"] for r in rows] == [1] and rows[0]["text"] == "word"

def test_overlap_kept():
    assert len(to_segments([u("A", 0, 3, "a"), u("B", 2, 4, "b")])) == 2

@pytest.mark.parametrize("bad", [u("A", -0.1, 1, "x"), u("A", 2, 1, "x"), u("SPEAKER_0001", 0, 1, "x"), {"start": 0}])
def test_rejects_bad_input(bad):
    with pytest.raises(ValueError):
        to_segments([bad])
```

- [ ] **Step 2:** `cd backend && uv run pytest tests/test_transcript_segments.py -q`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `to_segments`.** Use `round(x * 1000)`, strip the text, sort by `(start_ms, end_ms)`, and raise `ValueError` for a missing key, `start < 0`, `end < start` or `len(speaker) > 10`. An empty speaker becomes `"UNKNOWN"`.
- [ ] **Step 4:** Rerun. Expected: PASS. Then `uv run pytest -q` passes in full.
- [ ] **Step 5:** `git commit -m "feat: build transcript segments from utterances (task 10.3)"`

### Task 2: Self-hosted WhisperX service (10.2 reworked)

**Files:**
- Create: `services/transcriber/pyproject.toml`, `services/transcriber/app.py`, `services/transcriber/utterances.py`, `services/transcriber/Dockerfile`, `services/transcriber/README.md`
- Test: `services/transcriber/test_app.py`

**Interfaces:**
- Produces HTTP: `POST /transcribe` with `Authorization: Bearer <TRANSCRIBER_TOKEN>` and body `{"audio_url": "https://..."}`. It returns `200 {"model": str, "utterances": [{"speaker","start","end","text"}]}`. Errors: 401 bad or missing token (checked first), 422 for a non-HTTPS URL, 502 if the download fails.
- `GET /health` → `{"ok": true}` (needed for the CS Launch readiness probe).
- Env: `TRANSCRIBER_TOKEN` (required; the app refuses to start without it), `WHISPER_MODEL` (default `large-v3`), `HF_TOKEN` (pyannote gated model), `DEVICE` (`cpu`|`cuda`, default `cpu`).

- [ ] **Step 1: Write failing tests.** Use FastAPI `TestClient`. Monkeypatch `app.run_whisperx(path) -> list[dict]` and `app.download(url, dest)` so tests never load WhisperX or touch the network.
  - `test_missing_token_401` / `test_wrong_token_401`: download is never called.
  - `test_http_url_422` (`"http://x"`).
  - `test_returns_utterances`: the fake segments come back as utterances, and `model == "large-v3"`.
  - `test_download_failure_502`.
  - `test_utterances_merge_same_speaker` / `test_utterances_split_on_speaker_change` for `utterances.py`.
- [ ] **Step 2:** `cd services/transcriber && uv run pytest -q`. Expected: FAIL.
- [ ] **Step 3: Implement.** `utterances.py` copies `utterances_from` and `MAX_GAP` from `eval/speaker_labels/transcribe.py` with offset 0, plus one comment naming the source (PR #43, Wei-Ju Li). In `app.py`, compare tokens with `hmac.compare_digest` and stream the download to a temp file that is deleted in `finally`. `run_whisperx` imports `whisperx` inside the function and caches the loaded models in module globals: transcribe → align → diarize with `min_speakers=max_speakers=2`, matching the eval settings. Dockerfile: `python:3.13-slim` + `ffmpeg`, `uv sync`, `uvicorn app:app --port 8080`.
- [ ] **Step 4:** Tests pass. Then a manual smoke test: `docker build` and run against a synthetic or public clip (for example the V01 YouTube clip already used in 10.6). Record the wall time and peak RAM in the README.
- [ ] **Step 5:** `git commit -m "feat: self-hosted WhisperX transcription service (task 10.2, reworked)"`

### Task 3: Transcript save repository (plug point for Anil's RPC)

**Files:**
- Create: `backend/src/repositories/transcripts.py`
- Test: `backend/tests/test_transcripts_repository.py`

**Interfaces:**
- Consumes: segment rows from Task 1.
- Produces: `TranscriptsRepository(request).save(submission_id: str, speech_model: str, segments: list[dict]) -> None`. It calls `viva_transcript_save` with `{"p_submission_id", "p_speech_model", "p_full_text": " ".join(texts), "p_segments": segments}`.

- [ ] **Step 1: Write failing tests** in the `test_exams.py` style (`httpx.MockTransport` monkeypatched over `AsyncClient`): the request goes to `/rest/v1/rpc/viva_transcript_save` with the exact payload; it sends the service key headers the same way `ExamsRepository._rpc` does; a PostgREST error → `CodedHTTPException`/503 with no DB text echoed; and missing `SUPABASE_URL` → 503.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** by reusing `ExamsRepository._rpc`'s pattern. If that pattern is a method, copy it as a method rather than inventing a base class. Error map: `{"PT404": (404, 404, "Submission not found", None), "PT409": (409, 409, "Transcript already saved", "transcript_exists")}`.
- [ ] **Step 4:** Tests pass; full suite passes.
- [ ] **Step 5:** Commit. Put the proposed RPC signature (from the ledger) in the PR body for Anil.

### Task 4: `process_submission` (10.1/10.3 seam)

**Files:**
- Create: `backend/src/transcripts/pipeline.py`
- Test: `backend/tests/test_transcript_pipeline.py`

**Interfaces:**
- Consumes: `to_segments` (Task 1), `TranscriptsRepository.save` (Task 3), and the HTTP contract from Task 2.
- Produces:
  - `class TranscriptionFailed(Exception)`
  - `async def transcribe(audio_url: str, *, base_url: str, token: str, timeout: float = 1800) -> dict`, which calls `POST {base_url}/transcribe`.
  - `async def process_submission(submission_id: str, audio_url: str, *, transcribe, save) -> int`, which returns the number of segments saved. `transcribe` and `save` are passed in so either a Queue consumer or a poller can call it. Getting the signed URL is the caller's job (reuse the presigner from PR #35 when it merges).

- [ ] **Step 1: Write failing tests:** the happy path saves the `to_segments` output with `speech_model = result["model"]` and returns the count; zero utterances → `TranscriptionFailed`, save not called; `transcribe` non-2xx / bad JSON (MockTransport) → `TranscriptionFailed` with no response body in the message; the token is sent as a Bearer header.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** No retries and no status writes; those belong to 10.4 (Anil).
- [ ] **Step 4:** Tests pass; full suite passes.
- [ ] **Step 5:** Commit.

### Task 5: POST /SubmitScore contract (12.1)

**Files:**
- Create: `docs/api/submit-score-contract.md` (follow the layout of `docs/api/upload-contract.md`)

- [ ] **Step 1: Write the contract.** Request: `{submissionId, criterionId, points, decision: accepted|overridden|annotated, comment?, aiSuggestionId?}`. Upsert on `(submission_id, criterion_id, grader_id)`, where `grader_id` comes from the token and never from the body. Checks: auth → caller is in `submission_graders` for that submission (403) → the criterion belongs to the submission's exam (422) → `0 ≤ points ≤ max_points` (422) → the suggestion belongs to the same submission and criterion (422) → `grade_approvals` row exists (409 `grades_locked`). Response 200 with the saved row. Use the house error shape `{"detail","code"}`. Mark these as `Open decision`: whether instructors may score without a `submission_graders` row, and whether `decision` must be `accepted` when points equal the suggestion.
- [ ] **Step 2: Check.** Do a fact and consistency review against schema §5–6 and the Roles PDF. Every table and column the doc names must exist on `main`.
- [ ] **Step 3:** Commit.

### Task 6: CS Launch feasibility probe (manual, Rahil)

There is no code here; the results go into `services/transcriber/README.md`.

- [ ] Create a Discovery project at launch.cs.vt.edu (open to CS majors) and push the Task 2 image to `container.cs.vt.edu`.
- [ ] Deploy with `resources.requests.memory: 6Gi`, `cpu: 2` and a PV for the Hugging Face cache. Record whether the quota admits it and what the project's ResourceQuota shows.
- [ ] From inside the pod, record whether `huggingface.co` and an R2 presigned GET URL can be reached (egress).
- [ ] Time one 5-minute public clip. The eval baseline on a laptop CPU was about 2× realtime. Record the result.
- [ ] Ask Techstaff (or the professor, for an Endeavour GPU project) only if the quota or egress check fails.
- [ ] Commit the README update.
