# AssemblyAI Access Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A dry-run-by-default probe that confirms the team's AssemblyAI key, model name, speaker labels, and millisecond word timestamps, plus the docs that record the result and the key arrangement.

**Architecture:** One standalone synchronous script, `backend/scripts/assemblyai_probe.py`, using `httpx.Client`; the HTTP transport is injectable so tests use `httpx.MockTransport`. Docs, config example, and memory bank record findings. No application code.

**Tech Stack:** Python 3.13, `httpx` (existing backend dev dependency), pytest, `uv`.

**Spec:** `docs/superpowers/specs/2026-10-10-assemblyai-access-design.md`

## Global Constraints

- Base URL `https://api.assemblyai.com/v2`; auth header `authorization: <key>`; key from env var `ASSEMBLYAI_API_KEY`.
- Models tried, in order: `["universal-3-5-pro", "universal-3-pro"]`. Request body: `audio_url`, `speech_models: [model]`, `speaker_labels: true`.
- Poll every 3 seconds, at most 100 polls (5 minutes).
- Never print the key, request headers, or transcript text. Never send student data; audio is AssemblyAI's public sample only.
- No new dependencies. No changes to `backend/src/`, `wrangler.jsonc`, or deployed Worker secrets.
- Do not edit unrelated stale memory-bank lines; add only what this work establishes.

## Review Focus

1. `ASSEMBLYAI_API_KEY` unset or blank with `--live` → exit 2, a message on stderr, no request sent. (Task 1, `test_live_without_key_exits_2`)
2. A network error or 5xx while polling → that model's row is `failed`, the next model still runs, no traceback. (Task 1, `test_poll_http_error_is_failed_row`)
3. A transcript that never leaves `processing` → `timeout` row after `max_polls`, delete still attempted, no infinite loop. (Task 1, `test_stuck_transcript_times_out`)
4. Transcript text leaking into output → output contains no word text from the response. (Task 1, `test_report_never_contains_key_or_text`)
5. Empty `words` (silent audio) → millisecond check returns `False`, no crash. (Task 1, `test_timestamps_in_ms_empty_words`)

---

### Task 1: Probe script and tests

**Files:**
- Create: `backend/scripts/assemblyai_probe.py`
- Test: `backend/tests/test_assemblyai_probe.py`

**Interfaces:**
- Produces (module `assemblyai_probe`):
  - `BASE_URL = "https://api.assemblyai.com/v2"`, `MODELS = ["universal-3-5-pro", "universal-3-pro"]`, `SAMPLE_AUDIO_URL = "https://assembly.ai/wildfires.mp3"` (AssemblyAI's documented sample; Task 3 confirms it resolves).
  - `@dataclass Row`: `model: str`, `used: str | None`, `status: str` (`completed`, `error`, `rejected HTTP <code>`, `failed <ExceptionName>`, `timeout`), `duration_s: int | None`, `words: int`, `ms_timestamps: bool`, `speakers: int`, `delete_status: int | None`, `seconds: float`. No transcript-text field.
  - `timestamps_in_ms(words: list[dict], audio_duration: int) -> bool`: `True` only if `words` is non-empty, every `end <= audio_duration * 1000 + 1000`, and the last word's `end > audio_duration * 100`.
  - `probe_model(client: httpx.Client, model: str, *, poll_interval: float = 3.0, max_polls: int = 100, sleep=time.sleep) -> Row`
  - `format_report(rows: list[Row]) -> str` (Markdown table, one row per model).
  - `main(argv: list[str] | None = None, transport: httpx.BaseTransport | None = None) -> int`
- Test import: load the script with `importlib.util.spec_from_file_location`, as `backend/tests/test_arc_probe.py` does on the ARC branch.

- [ ] **Step 1: Write the failing tests**

Fake server: an `httpx.MockTransport` handler that records requests; `POST /v2/transcript` returns `{"id": "t1", "status": "queued"}`; `GET /v2/transcript/t1` returns `processing` once, then `completed` with `speech_model_used`, `audio_duration: 10`, `words` with ms `start`/`end` (last `end` 9500) and text `"SECRETWORD"`, and `utterances` with speakers `A` and `B`; `DELETE` returns 200. Use `FAKE_KEY = "test-key-not-real-0123456789"`, `sleep=lambda s: None`.

```python
def test_submit_body_and_auth_header():
    # body == {"audio_url": SAMPLE_AUDIO_URL, "speech_models": ["universal-3-5-pro"], "speaker_labels": True}
    # request.headers["authorization"] == FAKE_KEY

def test_completed_row():
    # row.status == "completed", row.used == fake speech_model_used, row.duration_s == 10,
    # row.words == len(words), row.ms_timestamps is True, row.speakers == 2, row.delete_status == 200

def test_error_status_row_still_deletes():
    # GET returns {"status": "error", "error": "..."} → row.status == "error"; a DELETE was sent

def test_submit_400_is_rejected_row():
    # POST returns 400 → row.status == "rejected HTTP 400"; no GET or DELETE sent

def test_poll_http_error_is_failed_row():
    # GET raises httpx.ConnectError → row.status == "failed ConnectError"; main still runs the second model (2 rows)

def test_stuck_transcript_times_out():
    # GET always "processing", max_polls=3 → row.status == "timeout"; exactly 3 GETs; a DELETE was sent

def test_timestamps_in_ms_detects_seconds():
    # timestamps_in_ms([{"start": 0.5, "end": 9.5}], 10) is False; ms version ([{"start": 500, "end": 9500}], 10) is True

def test_timestamps_in_ms_empty_words():
    # timestamps_in_ms([], 10) is False

def test_dry_run_sends_nothing(capsys):
    # main([], transport=recording_transport) == 0; zero requests; output lists both models

def test_live_without_key_exits_2(monkeypatch, capsys):
    # delenv ASSEMBLYAI_API_KEY (also test "  ") → main(["--live"], transport=...) == 2; zero requests; stderr mentions ASSEMBLYAI_API_KEY

def test_report_never_contains_key_or_text(monkeypatch, capsys):
    # setenv key FAKE_KEY; main(["--live"], transport=fake) == 0; FAKE_KEY and "SECRETWORD" not in captured out or err
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && uv run pytest tests/test_assemblyai_probe.py -v`
Expected: collection error or FAIL, because `scripts/assemblyai_probe.py` does not exist.

- [ ] **Step 3: Implement `backend/scripts/assemblyai_probe.py`**

Module docstring in the style of `arc_probe.py`: purpose, dry-run default, the live command `(set -a; . ./.dev.vars; set +a; uv run python scripts/assemblyai_probe.py --live)`, and that it never prints the key or text. `probe_model` catches `httpx.HTTPError` (not bare `Exception`) for the `failed` row and attempts DELETE whenever a transcript id exists. `main` passes `poll_interval`/`max_polls` defaults, builds `httpx.Client(base_url=BASE_URL, headers={"authorization": key}, transport=transport, timeout=30)`, prints the run time and `format_report`, returns 0.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && uv run pytest -v`
Expected: all tests pass, including the existing health tests.

- [ ] **Step 5: Commit**

```bash
git add backend/scripts/assemblyai_probe.py backend/tests/test_assemblyai_probe.py
git commit -m "Add AssemblyAI access probe with tests"
```

### Task 2: Config example, integration doc, memory bank

**Files:**
- Create: `backend/.dev.vars.example`
- Create: `docs/integrations/assemblyai.md`
- Modify: `backend/README.md` (one short "AssemblyAI probe" subsection under `## Commands`)
- Modify: `memory-bank/decisions-and-open-questions.md`, `memory-bank/progress.md`, `memory-bank/active-context.md`

**Interfaces:**
- Consumes: the probe's command line and report columns from Task 1.

- [ ] **Step 1: Write `backend/.dev.vars.example`**

Header comment: copy to `backend/.dev.vars` (Git-ignored); never commit real values or paste keys into chat or issues. Then a comment "Team AssemblyAI key (shared by team agreement; see docs/integrations/assemblyai.md)." and `ASSEMBLYAI_API_KEY=`.

- [ ] **Step 2: Write `docs/integrations/assemblyai.md`**

Sections, with facts copied from the spec's "What AssemblyAI documents" and "Open decisions and risks": 1. What AssemblyAI documents (with the 2026-10-10 check date and source links); 2. Probe (what it sends, what it prints, what it never prints); 3. Live validation (placeholder sentence "Not yet run." that Task 3 replaces); 4. Key arrangement (team agreement reported by Rahil Desai, 2026-10-10: one shared free-tier key, $50 credit, currently on Rahil Desai's account, rotated to another member's account when used up; stored only in local `backend/.dev.vars`); 5. Open decisions, risks, and dependencies, in the spec's `Open decision:` / `Dependency:` form.

- [ ] **Step 3: Update `backend/README.md` and the memory bank**

README: two lines with the dry-run and live commands and a link to the doc. Memory bank: in `decisions-and-open-questions.md` under "Confirmed decisions after the source documents", add a dated entry for the key agreement with its source; under "External confirmations needed", add the model-name question, training opt-out, and terms risk. In `progress.md`, change the "Transcription integration" row to note the probe and doc exist on `feat/assemblyai-access` and no worker or client exists. In `active-context.md`, add one line to "Current focus".

- [ ] **Step 4: Verify docs**

Factual review: every number and name in the doc matches the spec; every link resolves (`curl -sI <url>` returns 200 or 3xx); `git diff --stat` touches only the files listed above; `git grep -n "ASSEMBLYAI_API_KEY="` shows only the empty example line.

- [ ] **Step 5: Commit**

```bash
git add backend/.dev.vars.example backend/README.md docs/integrations/assemblyai.md memory-bank/
git commit -m "Document AssemblyAI access check and shared key arrangement"
```

### Task 3: Live run and recorded result

Requires explicit authorization from Rahil Desai (key owner) in chat before running; it spends under one cent of free credit. If not authorized, stop and leave section 3 as "Not yet run."

**Files:**
- Modify: `docs/integrations/assemblyai.md` (section 3), `memory-bank/progress.md` (one line), and, only if the result contradicts it, add a dated note in `memory-bank/decisions-and-open-questions.md` about the `universal-3-pro` name in `architecture.md` (do not rewrite `architecture.md`).

- [ ] **Step 1: Run the probe**

Run: `cd backend && (set -a; . ./.dev.vars; set +a; uv run python scripts/assemblyai_probe.py --live)`
Expected: a two-row table. At least one model `completed` with `ms_timestamps` True, `speakers` ≥ 1, `delete_status` 200. If the sample URL fails, record that and stop.

- [ ] **Step 2: Record the result**

Paste the table into section 3 with the date, time, and "run by Rahil Desai with the team key". State what it shows (accepted model names, millisecond timestamps, deletion) and what it does not (R2 URLs, long audio, rate limits, real student audio).

- [ ] **Step 3: Verify and commit**

Run: `cd backend && uv run pytest -v` → all pass. Then:

```bash
git add docs/integrations/assemblyai.md memory-bank/
git commit -m "Record AssemblyAI live probe result"
```
