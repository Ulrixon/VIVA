## Backend pre-PR check

Task 9.6 · backend commit `3fba84e` (HEAD `3fba84e`) · `https://viva-dev-api.cchengshun.workers.dev` · 2026-11-11 18:56 EST

| | Check | Details |
|---|---|---|
| | **A. Correctness** | |
| ✅ | Unit tests (pytest) | 1279 passed, 1 warning in 10.55s |
| ✅ | The deployed backend matches the reviewed backend commit | GET /health → 200 {"status":"ok","version":"3fba84e"} |
| ✅ | Student exam content requires authentication | GET /StudentExam?exam_id=1 → 401 {"detail":"Invalid or missing token"} |
| ✅ | Upload verification requires authentication before reading files | POST /VerifyUpload → 401 {"detail":"Invalid or missing token"} |
| ✅ | Final submission requires authentication before linking work | POST /SubmitExam → 401 {"detail":"Invalid or missing token"} |
| ✅ | Upload verification is POST only | GET /VerifyUpload → 405 {"detail":"Method Not Allowed"} |
| ✅ | Final submission is POST only | GET /SubmitExam → 405 {"detail":"Method Not Allowed"} |
| | **D. Operations** | |
| ✅ | Deployed version is current | backend commit `3fba84e`, Worker version `699db1fe-ff1b-4d8e-ab7b-2c65096d9bf5` |
| ⚠️ | Startup time | 4078 ms, above the 1000 ms Workers limit (Python Workers snapshot at deploy, so compare with earlier PRs) |
| ✅ | Bundle size | 11.43 MiB uncompressed = 18% of the 64 MiB limit (Total Upload: 11699.57 KiB / gzip: 2846.99 KiB) |
| ✅ | Workers Logs enabled in wrangler.jsonc | observability.enabled = true, head_sampling_rate = 1 |
| ✅ | Latency, 10 × GET /health | first 0.092798s (cold if the Worker was idle), warm median 0.097645s, warm max 1.000203s |
