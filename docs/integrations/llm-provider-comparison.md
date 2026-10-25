# LLM Provider Comparison: ARC vs Cloudflare Workers AI

Status (2026-10-21): draft for team discussion. Teammates have raised replacing the ARC LLM API with Cloudflare Workers AI. **No decision has been made.** This page compares the two against the task 5.3 questions (access, models, limits, JSON output) plus data handling and cost.

ARC facts come from the 5.3 findings on the open PR #11 branch (`docs/integrations/arc-llm.md`, checked 2026-10-07). Workers AI facts come from Cloudflare's docs, checked 2026-10-21 (sources at the end). Neither provider has been tested from the deployed `viva-dev-api` Worker.

## Side by side

| Question | ARC (`llm-api.arc.vt.edu`) | Workers AI |
| --- | --- | --- |
| Reachable from the deployed Worker | **Unknown, likely not.** Off-VPN requests returned 403 on 2026-10-07; ARC does not document network restrictions. | Yes by design: called through a Worker binding (`env.AI`), no external endpoint. Not yet tried from our Python Worker. |
| Credentials | Personal VT key. Instructor and ARC approved Rahil's key for `viva-dev-api` only (2026-10-14). | No API key; the binding uses the Worker's own Cloudflare account. |
| Models (examples) | `gpt-oss-120b`, `GLM-5.3`, `DeepSeek-V4.1-Flash` (128k–1M context) | `@cf/openai/gpt-oss-120b`, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, Qwen and others |
| JSON output | Not documented; `json_object` and `json_schema` both accepted for all three chat models in one live run. | Documented "JSON Mode" (`response_format` with `json_schema`). Not guaranteed: a request can fail with "JSON Mode couldn't be met". No streaming. Listed models include `llama-3.3-70b-instruct-fp8-fast`; `gpt-oss-120b` is not on that list. |
| Rate limits | 20 requests in flight per user; 10 concurrent per user for `gpt-oss-120b` and `DeepSeek-V4.1-Flash`. | 300 requests/min for text models that don't need Workers Paid; 20 requests/min for paid-plan models on standard billing. |
| Cost | Free for VT users. | 10,000 Neurons/day free. More needs Workers Paid ($0.011 per 1,000 Neurons). The VIVA Cloudflare account had no Workers Paid subscription at the 2026-09-25 audit (`infra/terraform/README.md`). |
| Data handling | On VT premises; approved by VT IT Security for sensitive data with exceptions; "all user interactions are logged and preserved". Says nothing about FERPA. | Cloudflare says inputs and outputs are Customer Content, are not shared with other customers, and are not used for training without consent. The docs page found does not state a prompt retention period. |

## What this means for VIVA

- **Reachability is the deciding risk for ARC.** If the Worker can't reach ARC, AI grading can't run in the deployed app without a path from inside the VT network. Workers AI avoids this.
- **JSON output needs validation either way.** Neither provider guarantees schema-valid output, so the grader must validate the parsed JSON and handle a failed request.
- **Cost and limits change with Workers AI.** The free 10,000 Neurons/day may not cover grading many transcripts. A paid plan adds a bill and Cloudflare has no hard spending cap in this setup (`infra/terraform/README.md`).
- **Student data moves outside VT.** Real transcripts are already blocked from ARC until the instructor (and possibly the VT privacy office) approves. Moving to a commercial provider needs the same approval.

## Open decisions

- Open decision: which LLM provider does VIVA grade with? Options: ARC; Workers AI; ARC with a VT-network relay. Interim: neither is wired into grading; only synthetic, team-written content is sent to any provider.
- Open decision: who approves sending real transcripts to the chosen provider? Options: course instructor; instructor plus VT privacy office. Interim: synthetic content only (existing 2026-10-14 rule).
- Open decision: if Workers AI, does the team accept a Workers Paid plan? Options: stay within the free daily Neurons; upgrade with a budget alert. Interim: free allocation only.

## Checks before deciding

1. From the deployed `viva-dev-api` Worker, send one synthetic chat request to ARC and record the status (confirms or rules out the 403).
2. From a test Worker, call Workers AI through the binding with JSON Mode on a candidate model, using a synthetic transcript of realistic length. Record latency, Neurons used, and whether the JSON matched the schema.
3. Estimate Neurons per graded submission from step 2 and compare with 10,000/day.

## Live check (2026-10-25)

Run through local `pywrangler dev` (wrangler 4.152.0) on the VIVA Cloudflare account `9e218d…`, using `backend/src/llm/workers_ai.py` and a temporary route that was removed afterwards. Synthetic, team-written transcript of 1,335 words, asking for `{score, strengths, gaps}`. Model `@cf/meta/llama-3.3-70b-instruct-fp8-fast`.

| Run | Result | Latency |
| --- | --- | --- |
| 1 | JSON matched the schema (score 2, 1 strength, 3 gaps) | 3,134 ms |
| 2 | JSON matched the schema (score 2, 1 strength, 1 gap) | 2,721 ms |
| 3 | JSON matched the schema (score 2, 1 strength, 1 gap) | 3,292 ms |

- The binding call works from the Python Worker: Python dicts reached Workers AI as plain objects, and the result came back as a Python dict.
- A schema the service cannot compile (an empty `enum`) failed with `AiError: 8007`, HTTP 400, "Failed to transform json schema into a grammar". The client reports it as `WorkersAIUnavailable`. The "JSON Mode couldn't be met" error did not occur and was not reproduced.
- Neurons per call were not read from the dashboard. Estimate from Cloudflare's token prices: about 1,800 input and 150 output tokens is roughly $0.0009, about 85 Neurons, so roughly 115 such calls per day fit in the free 10,000 Neurons.
- Not checked: the deployed Worker (only local dev), whether the deploy token can deploy the `ai` binding, or longer transcripts.

## Sources

- ARC: `docs/integrations/arc-llm.md` on branch `feat/arc-llm-client` (PR #11); [ARC LLM API documentation](https://www.docs.arc.vt.edu/ai/011_llm_api_arc_vt_edu.html)
- [Workers AI JSON Mode](https://developers.cloudflare.com/workers-ai/features/json-mode/)
- [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Workers AI limits](https://developers.cloudflare.com/workers-ai/platform/limits/)
- [Workers AI privacy](https://developers.cloudflare.com/workers-ai/platform/privacy/)
- [Cloudflare responsible AI](https://www.cloudflare.com/trust-hub/responsible-ai/)
