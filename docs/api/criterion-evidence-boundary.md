# Criterion evidence boundary — frontend proposal

This is a normalized frontend interface for Task 11.7, **not an implemented HTTP response or an agreed backend field contract**. No endpoint is invented or requested by the normal application.

## Existing repository facts

`database/viva_schema.sql` defines:

- `ai_suggestions`: `submission_id`, `criterion_id` and `status` (`supported`, `unsupported`, `failed`). Its comments define supported as citations having passed the checker.
- `ai_suggestion_citations`: `suggestion_id`, `submission_id`, `segment_id`. Composite foreign keys enforce same-submission references.
- Student-speech eligibility depends on mapped speaker labels; the database comments assign that validation to the backend citation checker.

`GET /SubmissionWorkspace` currently returns rubric/context only. `GET /Transcript` returns backend segment IDs and `start_ms`/`end_ms`, with mapped Student/Examiner roles. Neither response contains criterion citations. There is no suggestion/citation read controller or checker response to consume on the checked main branch.

Update 2026-11-22: `GET /SubmissionWorkspace` now returns `segment_ids` on each supported suggestion ([contract](submission-workspace-contract.md)). `createWorkspaceEvidenceApi` (`frontend/src/lib/submissionWorkspaceApi.ts`) maps them to this interface with `kind: 'backend'`, and the real grading page passes it in. Unsupported and failed suggestions are not in that reply yet, so their criteria show no evidence rather than a reason (task 13.5).

## Injection point

`GradingWorkspace` accepts an optional `CriterionEvidenceApi` from `frontend/src/lib/criterionEvidence.ts`:

```ts
interface CriterionEvidenceApi {
  readonly kind: 'backend' | 'development-fixture'
  load(submissionId: string, signal?: AbortSignal): Promise<SubmissionCriterionEvidence>
}
```

The following is a **development fixture in normalized UI form**, not wire JSON:

```json
{
  "submissionId": "21",
  "criteria": [
    {
      "criterionId": "101",
      "suggestionStatus": "supported",
      "citations": [
        { "segmentId": "913", "validation": "accepted" },
        { "segmentId": "905", "validation": "accepted" }
      ]
    },
    { "criterionId": "102", "suggestionStatus": "supported", "citations": [] }
  ]
}
```

The local `validation` verdict is an explicit checker boundary, not a column assumed to exist in the database. Only supported suggestions with accepted references authorize navigation. Unsupported/failed/pending states do not. Rejected, pending or unknown duplicate verdicts take precedence over accepted duplicates. A missing criterion is unavailable rather than a claim that it has no citations.

The resolver validates submission and criterion identities, filters references against the current transcript, and returns chronological segment IDs plus a start time in seconds. It never compares transcript text, infers speaker roles, generates citations or accepts array indices as identity.

## Production dependencies for Tasks 13.1–13.3

Rahil's suggestion work and Anil's checker must agree on an authenticated read response before a production adapter can be wired into the instructor/TA routes. That agreement needs:

1. Stable submission, criterion, suggestion and segment identities, including which suggestion revision is current.
2. A checker-backed acceptance result and supported/unsupported/failure semantics. Model-generated claims alone cannot authorize navigation.
3. Revalidation/versioning when transcript contents or speaker mappings change. An accepted reference must remain valid for the current transcript; the frontend will not infer Student-speech eligibility itself.
4. Read authorization and fixed error semantics. The injected loader supports abort; permission loss must clear private workspace content.
5. A refresh trigger after new suggestions/checker results. `refreshCriterionEvidence()` updates the mapping without replaying the previous jump.

The future adapter must explicitly translate that agreed response into the normalized interface. This task adds no Supabase browser credentials, new backend routes, score persistence or AI generation. The dedicated score/rationale/Unsupported presentation remains Task 13.5.
