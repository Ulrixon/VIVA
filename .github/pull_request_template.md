## Summary

What does this change do, and why is it needed?

## Scope

Which area is affected (`frontend/`, `backend/`, `worker/`, docs, or other)? Link the related issue or task if there is one.

## Verification

List commands run, test results, or manual checks. If something was not tested, explain why.

## Backend pre-PR check

For changes under `backend/`: deploy with `backend/scripts/deploy.sh`, run `backend/scripts/pre-pr-check.sh <task-id>`, and paste the report here. Otherwise write "Not applicable".

## Risks and rollout

Note any privacy, security, data migration, deployment, or cost impact. Describe rollback steps when applicable.

## Checklist

- [ ] The change is limited to the intended scope and contains no secrets or student data.
- [ ] Relevant tests or manual checks are documented above.
- [ ] Backend changes include the pre-PR check report with no ❌ results.
- [ ] Human-facing documentation is updated where behavior or setup changed.
- [ ] A teammate has been requested to review this PR before merging.
