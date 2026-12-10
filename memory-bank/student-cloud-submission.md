# Student cloud submission — AI continuity only

Historical task record. See the [integrated application guide](../docs/frontend/student-cloud-submission.md) and [current handoff](active-context.md) for present behavior.

## 2026-11-11 local checkpoint

Branch `feat/student-submission-preview-cloud` starts from fetched main `effe72b`; separate task 11.6 is PR #65. The normal student route now fetches real `/StudentExam` content, stages files through `/UploadUrl`, validates with non-mutating `/VerifyUpload`, confirms the pair with `/SubmitExam`, and reloads saved work through existing submission readers. Student-safe questions exclude answers/rubric. Real readback shows saved video and signed PDF; file previews use the exact selected File objects and release URLs on replacement/unmount. No cloud credentials enter browser code.

New additive SQL migration adds immutable-copy source keys and service-role-only atomic finalization. Legacy `/CompleteUpload` remains compatible; replay must recognize final source keys. Conditional R2 copies, stored-byte validation, owner/exam/roster checks and conservative cleanup avoid mutable final objects or deletion after ambiguous database writes.

Verified locally before final audit fixes: 2,110 frontend tests, 1,278 backend tests, 199 database tests after audit fixes; lint/TypeScript/production build and all six production guards pass. Combined six-review build and six inclusion guards pass. Fifteen compiled-browser groups with synthetic Auth/API/R2 fixtures pass, including native video/PDF, retries, real XHR bytes/credential isolation, draft/recording preservation, reload readback and responsive layouts. These browser checks do not establish hosted success or real network progress timing. Independent audit findings (sparse missing-exam response and new-to-legacy replay) are corrected in source; 36 focused student-detail tests and all 199 SQL tests pass after the fixes; the final pre-PR run will recheck the entire backend.

Authorized next: additive development SQL migration, existing development Worker deploy, small isolated live video/PDF smoke test with fixture cleanup, required backend pre-PR checks, then publish the independent PR with screenshots. No main merge, paid provisioning, secret rotation or production Pages deployment is implied. Human-facing contract and rollout instructions live in docs/api/student-cloud-submission.md and docs/frontend/student-cloud-submission.md.


## 2026-11-11 deployed development acceptance

Implementation committed as `3fba84e`. Additive section-25 migration installed on development; existing `viva-dev-api` deployed as version `699db1fe-ff1b-4d8e-ab7b-2c65096d9bf5`. Required pre-PR script passes with 1,279 backend tests and no failing checks; retains measured 4,078 ms Python snapshot startup warning. All 199 SQL tests pass after reverse legacy-replay fix; source frontend/browser checks remain 2,110/15 with all 12 guards.

Nine real authenticated cloud groups pass: safe saved questions, nonmutating verification, missing-PDF rejection, atomic pair, signed readback hashes, same-pair replay, legacy replay and staging overwrite immutability, plus Pages-origin CORS and video range support. Synthetic R2/SQL/Auth fixtures were removed and zero counts verified. Background transcription generated audit references, requiring a short locked transaction removing only synthetic transcription audit rows, then restoring/verifying the append-only guard. No real audit history was changed. No secrets, identities, signed URLs or object keys are retained in this bank. Human evidence is sanitized in docs/previews/student-cloud-submission/.

PR publication/latest-head CI/Pages read-back remains next; main is still `effe72b` and no main merge/frontend production deploy is performed. Task11.6 remains separate open PR65.


## 2026-11-11 — PR #66 published separately from transcript sync

Student final-preview/cloud implementation is open/non-draft [PR #66](https://github.com/Ulrixon/VIVA/pull/66) against main `effe72b`, independent of [Task11.6 PR #65](https://github.com/Ulrixon/VIVA/pull/65). GitHub reports MERGEABLE at publication. Six synthetic screenshots, real cloud acceptance and backend pre-PR report are linked in the description. Preview target is https://pr-66.viva-dev.pages.dev/student; an eligible signed-in student is required for the normal cloud flow. Latest-head CI/Pages and mergeability must be read live; this bank is not release state. No merge or frontend production deployment is performed.


## 2026-11-11 — Actual local browser to hosted cloud verified

User explicitly requested testing the local UI against cloud. On PR66 branch, Vite at localhost:5173 used real Supabase authentication, hosted Worker3fba84e, private R2 and Postgres, with no Auth/API/storage request interception. Selected MP4+PDF upload, server-confirmed submission and reload passed; a separate narrowed camera WebM+PDF browser run passed through MyExams review. Saved bytes matched original SHA-256 hashes, actual native XHR progress events fired, and the final camera run had zero page errors or failed cloud requests. Physical devices were synthetic; no load test. Test harness selectors were scoped to the visible recorder because inactive whole/per-question cards intentionally remain mounted; no application code fix was required.

All synthetic R2/SQL/Auth fixtures were removed with zero counts and the audit guard enabled. No test credentials or identities retained in this bank. Sanitized human evidence: docs/previews/student-cloud-submission/local-cloud-verification.json. Local frontend left running for the user at http://localhost:5173/student; use an existing eligible student account because ephemeral test accounts were removed. No main merge, redeployment, infrastructure change or secret change was needed.
