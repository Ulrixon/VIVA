# Workers AI Client Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the backend Worker a tested way to get schema-checked JSON from a Cloudflare Workers AI model through the Worker's `AI` binding, and record whether it works on our account.

**Architecture:** One module, `backend/src/llm/workers_ai.py`, wraps `env.AI.run` the way `storage/exam_documents.py` wraps the R2 binding: the binding comes from `request.scope["env"]`, Python dicts go through the existing `_binding_value` converter, and binding errors are never echoed. No route uses it yet; AI grading will be its first caller. A live check runs through local `pywrangler dev`, which always calls the real Workers AI service.

**Tech Stack:** Python 3.13 Cloudflare Python Workers (Pyodide), FastAPI, pytest. No new dependency.

**Spec:** `docs/integrations/llm-provider-comparison.md` (2026-10-21 draft) and the 5.3 ARC findings on PR #11 (`docs/integrations/arc-llm.md`).

## Global Constraints

- Default model `@cf/meta/llama-3.3-70b-instruct-fp8-fast`: it is on Cloudflare's JSON Mode list and has a 24,000-token context. Workers AI's own `max_tokens` default is 256, too short for grading output, so the client sends its own.
- JSON Mode request field: `response_format: {"type": "json_schema", "json_schema": <schema>}`. No streaming.
- Synthetic, team-written content only (2026-10-14 rule); never real transcripts.
- Errors raised to callers never include the binding's error text, prompts, or model output.
- No new dependency; reuse `storage.exam_documents._binding_value` for dict → JS conversion.
- Branch `feat/workers-ai-client` from `main`. Docs and memory-bank updates ride in this PR, including `docs/integrations/llm-provider-comparison.md`.

## Open decisions and dependencies

- Open decision: which LLM provider VIVA grades with — ARC, Workers AI, or ARC through a VT-network relay. Interim: this branch adds Workers AI alongside; PR #11 (ARC) is left untouched; nothing calls either provider in production code.
- Open decision: who approves sending real transcripts to Workers AI — course instructor, or instructor plus VT privacy office. Interim: synthetic content only.
- Open decision: Workers Paid plan — stay inside 10,000 Neurons/day, or upgrade with a budget alert. Interim: free allocation only.
- Dependency: the Worker runs on the Cloudflare account behind `cchengshun.workers.dev`. Task 3's live check needs `pywrangler dev` logged in to that account — Cheng-Shun Chuang or the account's administrator must grant access or run it.
- Dependency: the deploy token `CLOUDFLARE_WORKERS_API_TOKEN` is limited to "Workers Scripts: Edit". Whether a deploy with an `ai` binding needs more is unverified; if the merge deploy fails on the binding, the token owner must add Workers AI permission.
- Task number: none of Rahil's assigned tasks names Workers AI. Commits cite task 5.3 (LLM provider access), pending confirmation.

## Review Focus

1. Model output fails the schema: Workers AI returns the error "JSON Mode couldn't be met", or a string that doesn't parse. Expected: `WorkersAIOutputError`, never a 500 with model text. Test in Task 1.
2. `response` comes back as an already-parsed object instead of a string. Expected: accepted as the result. Test in Task 1.
3. The binding is missing because `wrangler.jsonc` was not deployed with `ai`. Expected: `WorkersAIUnavailable` naming the binding, not `AttributeError`. Test in Task 1.
4. Daily Neuron allocation is used up or rate-limited: `run` raises. Expected: `WorkersAIUnavailable` with no echoed text. Test in Task 1.
5. Pyodide conversion: nested `messages` and `response_format` must reach JS as plain objects, and the result must come back as Python. Only the live check can prove this; Task 3 covers it.

---

### Task 1: Workers AI client

**Files:**
- Create: `backend/src/llm/__init__.py` (empty), `backend/src/llm/workers_ai.py`
- Modify: `backend/wrangler.jsonc` (add `"ai": {"binding": "AI"}` after `r2_buckets`, with a one-line comment)
- Test: `backend/tests/test_workers_ai.py`

**Interfaces:**
- Produces:
  - `DEFAULT_MODEL: str = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"`
  - `class WorkersAIUnavailable(Exception)` — no binding, or `run` raised.
  - `class WorkersAIOutputError(Exception)` — output missing, not JSON, or not an object.
  - `class WorkersAIClient` with `__init__(self, binding)` (raises `WorkersAIUnavailable("Workers AI binding AI is not configured")` when `binding is None`) and `async def chat_json(self, messages: list[dict], schema: dict, *, model: str = DEFAULT_MODEL, max_tokens: int = 1024) -> dict`.
  - `def workers_ai(request: Request) -> WorkersAIClient` — FastAPI dependency reading `request.scope["env"].AI`; turns `WorkersAIUnavailable` into `HTTPException(503, "AI service is not configured")`.

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_workers_ai.py`, with a fake binding modeled on `Bucket` in `tests/test_storage.py` (async `run(model, inputs)` that records its arguments and returns `self.result` or raises `self.failure`):

```python
def test_binding_required():
    with pytest.raises(WorkersAIUnavailable, match="AI is not configured"):
        WorkersAIClient(None)

def test_sends_model_messages_schema_and_max_tokens():
    ai = FakeAI(result={"response": '{"score": 4}'})
    out = asyncio.run(WorkersAIClient(ai).chat_json(MESSAGES, SCHEMA))
    assert out == {"score": 4}
    model, inputs = ai.calls[0]
    assert model == "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
    assert inputs == {"messages": MESSAGES, "max_tokens": 1024,
                      "response_format": {"type": "json_schema", "json_schema": SCHEMA}}

def test_accepts_already_parsed_object():
    ai = FakeAI(result={"response": {"score": 4}})
    assert asyncio.run(WorkersAIClient(ai).chat_json(MESSAGES, SCHEMA)) == {"score": 4}

@pytest.mark.parametrize("result", [{"response": "not json"}, {"response": "[1]"}, {"response": None}, {}])
def test_bad_output_is_output_error(result):
    with pytest.raises(WorkersAIOutputError):
        asyncio.run(WorkersAIClient(FakeAI(result=result)).chat_json(MESSAGES, SCHEMA))

def test_json_mode_failure_never_echoes():
    ai = FakeAI(failure=RuntimeError("JSON Mode couldn't be met: secret prompt text"))
    with pytest.raises(WorkersAIOutputError) as error:
        asyncio.run(WorkersAIClient(ai).chat_json(MESSAGES, SCHEMA))
    assert "secret" not in str(error.value)

def test_run_failure_is_unavailable_and_never_echoes():
    ai = FakeAI(failure=RuntimeError("4006: daily free allocation used; account 9e21"))
    with pytest.raises(WorkersAIUnavailable) as error:
        asyncio.run(WorkersAIClient(ai).chat_json(MESSAGES, SCHEMA))
    assert "9e21" not in str(error.value)

def test_dependency_returns_503_without_binding():
    request = SimpleNamespace(scope={"env": SimpleNamespace()})
    with pytest.raises(HTTPException) as error:
        workers_ai(request)
    assert error.value.status_code == 503
```

`MESSAGES` is a synthetic two-message list (system + user); `SCHEMA` is `{"type": "object", "properties": {"score": {"type": "integer"}}, "required": ["score"]}`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd backend && .venv/bin/python -m pytest tests/test_workers_ai.py -q`
Expected: collection error, `No module named 'llm'`.

- [ ] **Step 3: Implement `backend/src/llm/workers_ai.py`**

Pass `inputs` through `_binding_value`. Convert the result with `result.to_py()` when it has that attribute. Classify a `run` exception as `WorkersAIOutputError` when its text contains `"JSON Mode couldn't be met"`, otherwise as `WorkersAIUnavailable`; raise both `from None` with fixed messages. `response` that is a `dict` is returned as is; a `str` goes through `json.loads` and must yield a `dict`.

- [ ] **Step 4: Run tests to verify they pass, plus the whole suite**

Run: `cd backend && .venv/bin/python -m pytest -q`
Expected: all pass (581 before this task, plus the new ones).

- [ ] **Step 5: Commit**

```bash
git add backend/src/llm backend/tests/test_workers_ai.py backend/wrangler.jsonc
git commit -m "feat(api): Workers AI JSON client through the AI binding (task 5.3)"
```

### Task 2: Backend README section

**Files:**
- Modify: `backend/README.md` (new `## Workers AI` section after the R2 binding paragraph)

- [ ] **Step 1:** Document: the `AI` binding; `WorkersAIClient.chat_json` and its two errors; the default model and why; that `pywrangler dev` calls the real service and uses the account's Neurons; synthetic-content-only rule; link to `docs/integrations/llm-provider-comparison.md`. Factual review against Task 1's code.
- [ ] **Step 2: Commit** `docs(api): Workers AI client usage (task 5.3)`.

### Task 3: Live check through local `pywrangler dev` (needs authorization and account access)

Not committed code. Proves the Pyodide conversion and records cost.

- [ ] **Step 1:** With the account login from the Dependencies section, add a temporary, uncommitted route in `backend/src/app.py` — `GET /_ai_check` that calls `chat_json` with a synthetic ~1,500-word transcript and a small grading schema and returns the parsed object plus elapsed milliseconds.
- [ ] **Step 2:** `cd backend && uv run pywrangler dev`, then `curl -s localhost:8787/_ai_check` three times.
  Expected: three `200` responses with objects that match the schema. Record latency and any `WorkersAIOutputError`.
- [ ] **Step 3:** Read the Neurons used for those calls from the Cloudflare dashboard (Workers AI usage) and work out Neurons per call against the 10,000/day allocation.
- [ ] **Step 4:** Remove the temporary route; `git diff --stat backend/src/app.py` must be empty.
- [ ] **Step 5:** Add the results (date, model, pass/fail, latency, Neurons per call) to `docs/integrations/llm-provider-comparison.md` under a "Live check" heading, and update the memory bank (`active-context.md`, `progress.md`; the provider open decision in `decisions-and-open-questions.md`) after Rahil approves the wording. Commit both: `docs: Workers AI live check results (task 5.3)`.

### Task 4: PR

- [ ] **Step 1:** Push `feat/workers-ai-client` and open a PR. Body: what the client does, the open decisions above, the deploy-token dependency, and Task 3's results (or "not run" with the reason). Backend pre-PR check: requires deploying to `viva-dev-api`, which needs Rahil's explicit authorization; otherwise say it was not run.
- [ ] **Step 2:** Request a teammate review. Merging deploys the binding; watch that Backend deploy run for a permission error on the `ai` binding.
