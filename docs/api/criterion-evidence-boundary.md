# Criterion evidence in the grading workspace

## From a grading job to a video timestamp

1. The grading worker returns a suggestion for each rubric criterion. The API checks every cited segment against that submission's transcript. A positive score needs at least one citation. Repeated IDs, unknown segments and examiner speech make a suggestion unsupported. A supported zero can have an empty citation list. [Grading jobs and checker contract](grading-jobs-contract.md)
2. Supported suggestions and their segment references are stored in `ai_suggestions` and `ai_suggestion_citations`. The grader-only `GET /SubmissionWorkspace` response returns the latest suggestion per criterion. For a supported suggestion, `ai_suggestions[].segment_ids` accompanies the score and rationale. The API rechecks current speaker labels on read. A citation that now belongs to the examiner yields an unsupported verdict. [Workspace read contract](submission-workspace-contract.md)
3. The frontend adapter maps those IDs to accepted references. The separate `suggestion_verdicts` array maps unsupported and failed results to criteria with no citations. On the rubric card these appear as **Unsupported** or **Generation failed**. [Workspace adapter](../../frontend/src/lib/submissionWorkspaceApi.ts)
4. The resolver matches each accepted ID to a segment in the current submission's `GET /Transcript` response. Activating the criterion highlights matching lines and seeks the player to the earliest match. [Evidence navigation walkthrough](../frontend/criterion-evidence-navigation.md)

## Injection point

`GradingWorkspace` accepts an optional `CriterionEvidenceApi` from `frontend/src/lib/criterionEvidence.ts`:

```ts
interface CriterionEvidenceApi {
  readonly kind: 'backend' | 'development-fixture'
  load(submissionId: string, signal?: AbortSignal): Promise<SubmissionCriterionEvidence>
}
```

This development fixture illustrates the values the resolver receives after normalization.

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

The adapter sets `validation` to `accepted` for stored references the backend has checked. Only supported suggestions with accepted references authorize a jump. In a fixture with conflicting verdicts for the same ID, rejected, pending or unknown verdicts take precedence. A missing criterion resolves to `unavailable`. A supported criterion with an empty list resolves to `none`.

The resolver validates submission and criterion identities, filters references against the current transcript, and returns chronological segment IDs plus a start time in seconds. It never compares transcript text, infers speaker roles, generates citations or accepts array indices as identity.

The original November 2026 review used a fixture while the backend adapter was being built. The current authenticated instructor and TA routes both use the backend adapter. [Original browser verification](../previews/criterion-evidence/README.md)
