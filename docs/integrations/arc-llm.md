# ARC LLM API: Access, Models, Limits, and JSON Output

Sprint 1 task 5.3 (owner: Rahil Desai): "Confirm ARC LLM API access, model name, request limits, and JSON output support." Status: **documentation reviewed; live validation passed on 2026-10-07 from the VT VPN.**

This page separates what ARC documents (section 1) from what VIVA observed in one live run (section 3). Observations show how the service behaved at that time; they are not ARC policy.

## 1. What ARC documents

Source: [ARC LLM API documentation](https://www.docs.arc.vt.edu/ai/011_llm_api_arc_vt_edu.html), checked 2026-10-07. The page has no last-updated date, and ARC says it adds and removes models over time, so recheck before relying on these values.

**Access**

- Base URL `https://llm-api.arc.vt.edu/api/v1`, with OpenAI-compatible `/chat/completions` and `/embeddings` (also `/messages`, `/files`, and image endpoints, which VIVA does not use).
- Authentication is `Authorization: Bearer <key>`.
- All VT students, faculty, and staff can use the service at no charge with a personal key from llm.arc.vt.edu (User profile > Settings > Account > API keys).
- Keys must be kept confidential. Sharing them is "strictly prohibited"; unauthorized use of shared credentials is reported to the IT Security Office.

**Models**

| Model | Use | Context | Notes |
| --- | --- | --- | --- |
| `gpt-oss-120b` | chat | 128k | `reasoning_effort` low, medium (default), or high; `-thinking-low` and `-thinking-high` variants |
| `GLM-5.3` | chat | 128k | Fair-queued; `GLM-5.3-thinking-high` variant |
| `DeepSeek-V4.1-Flash` | chat | 1M | `-thinking-low` and `-thinking-max` variants |
| `Qwen3-Embedding-4B` | embeddings | 8,192 tokens per input | 2,560-dimensional vectors; does not answer chat requests |

**Limits**

- At most 20 requests in flight per user across all models, including queued requests. Extra requests get HTTP 429.
- At most 10 concurrent requests per user for `gpt-oss-120b` and `DeepSeek-V4.1-Flash`; `GLM-5.3` uses a shared fair queue instead of fixed slots.
- Fair-queued 429 codes are `user_concurrent` and `queue_full` ("Wait a few seconds and retry"). HTTP 413 codes `buffered_max_tokens_exceeded` and `replica_capacity_exceeded` should not be retried.
- Embeddings: 150,000 tokens per minute per user (bursts to 300,000) and 4 concurrent requests. A rejected embedding request returns HTTP 429 with `error.reason` and `error.retry_after_s` in the body and no `Retry-After` header.
- Non-streaming requests return at most 8,000 output tokens. A request on a fair-queued model can take up to 30 minutes including queue time.

**Data handling**

- ARC states the service is approved by VT's IT Security Office for sensitive or regulated data, with some exceptions (for example DFARS or ITAR), and refers researchers to the Privacy and Research Data Protection Program.
- The service is hosted on premises, and "all user interactions are logged and preserved."
- The page does not mention FERPA or student education records.

**Not documented**

- JSON mode, `response_format`, or structured output.
- Whether the API can be reached from outside the VT network, such as from Cloudflare Workers.
- Whether a personal key may be used by a deployed application.

## 2. VIVA client

`backend/src/llm/arc_client.py` (see the [backend README](../../backend/README.md#arc-llm-client)) applies the documented behavior:

- Retries 429 using `error.retry_after_s`, then the `Retry-After` header, then exponential backoff with jitter. If ARC asks for a wait longer than 30 seconds, it raises `ArcRateLimited` with `retry_after_s` instead of sleeping.
- Retries 500, 502, 503, 504, and connection failures. Does not retry 413 or other 4xx errors, or timeouts after a request was sent.
- `json_mode=True` sends `response_format: {"type": "json_object"}` and parses the reply. A caller can pass a `json_schema` response format instead. Both were accepted in the live run (section 3), although ARC does not document them.
- The client does not limit concurrency. Callers must stay within the limits above.
- On 2026-10-07 the client was checked in the Python Workers runtime using local `uv run pywrangler dev` (Pyodide, nothing deployed): it imported and ran a chat call with a 429 retry against a mocked transport, and httpx made an outbound request. This does not show that a deployed Worker can reach ARC (section 4).

## 3. Live validation

`backend/scripts/arc_probe.py --live` sends three tiny synthetic prompts (plain chat, `json_object`, and `json_schema`) to each documented chat model and one embedding request, and prints a table of outcomes, HTTP status and error codes, and latency. It sends no student data and prints no key, prompt, or response text.

**Run of 2026-10-07, 23:04 EDT**, by Rahil Desai with a personal ARC key, connected to the VT VPN. All 10 checks passed:

| Model requested | chat | json_object | json_schema | Notes |
| --- | --- | --- | --- | --- |
| `gpt-oss-120b` | passed | passed | passed | |
| `GLM-5.3` | passed | passed | passed | Responses reported the model as `GLM-5.3-1` |
| `DeepSeek-V4.1-Flash` | passed | passed | passed | |
| `Qwen3-Embedding-4B` | n/a | n/a | n/a | Embedding passed; 2,560 dimensions, matching ARC's documentation |

"Passed" for the JSON checks means ARC accepted the `response_format` and the reply parsed as a JSON object with `"ok": true`. No 429 or 413 responses occurred.

**Network observation.** The same requests from a home network, without the VPN, returned HTTP 403. After connecting to the VT VPN they succeeded. This suggests the API accepts requests only from the VT network, but ARC's documentation does not say so, and the cause of the 403 was not confirmed with ARC. The client reports a 403 as `ArcAuthError`, so off-network requests look like key failures.

What these results do and do not show:

- They confirm the documented models, the embedding dimension, and that both JSON formats are accepted for all three chat models in this run.
- They do not show that JSON output is guaranteed for longer or harder prompts. Callers should still validate parsed JSON against the expected shape.
- The response's model name can differ from the requested name (`GLM-5.3` returned `GLM-5.3-1`). Code that records which model produced an output should decide which of the two it stores.
- They do not test rate limits, long outputs, or reachability from Cloudflare.

## 4. Open questions

- **Key for a shared deployment (decided 2026-10-14).** Keys are personal and may not be shared without approval. The course instructor and ARC approved using Rahil's ARC key for the `viva-dev-api` demo deployment. `.github/workflows/backend-deploy.yml` copies the `ARC_API_KEY` GitHub Actions secret to the Worker before each deploy. After rotating a key, update the GitHub secret and run the "Backend deploy" workflow manually so the Worker gets the new value. Any other use still needs a personal key.
- **Network reachability from Cloudflare.** Requests from outside the VT network returned 403 (section 3), so the `viva-dev-api` Worker on Cloudflare may not be able to reach ARC at all. Confirming this needs either ARC's answer about network restrictions or a test from the deployed Worker once the key is synced. If off-network access is blocked, ARC calls need a path from inside the VT network, or a different provider, before AI grading can run in the deployed app. This affects whoever implements AI grading.
- **Real people's transcripts.** Whether transcripts of real people, including volunteer testers answering mock exams, may be sent to ARC, given that ARC logs and keeps all interactions, needs the instructor's approval and possibly the VT privacy office. Until then, send only synthetic content written by the team, never answers from real people (even to mock exams), and run no sessions with real testers. See the 2026-10-14 open decision in `memory-bank/decisions-and-open-questions.md`.
