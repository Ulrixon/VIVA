# Task 11.7 — AI continuity only

Historical task record. See the [integrated application guide](../docs/frontend/criterion-evidence-navigation.md) and [current handoff](active-context.md) for present behavior.

## 2026-11-13 publication

Implementation `388f576` is open/non-draft [PR #67](https://github.com/Ulrixon/VIVA/pull/67) to main. MERGEABLE at publication; must merge PR65 first. Description embeds screenshots and links the11.7-only diff and human guides. Pages target is https://pr-67.viva-dev.pages.dev/previews/submission-video/#evidence. The documentation follow-up needs its own live CI/Pages check. Production citation source remains unavailable; no main merge or backend/data mutation was performed. The local implementation checkpoint below predates publication.

## 2026-11-13 implementation

Created `feat/task-11-7-evidence-navigation` after syncing main to `effe72b`. Main has task11.5, but task11.6 is still open PR65; fast-forwarded this new branch to its tested prerequisite `d3eeee8` without changing that PR. Task11.7 changes are separate work on top. Recheck Git before relying on dated branch/PR claims.

Confirmed source: workspace reuses selected criterion and real player/transcript interfaces. Explicit activation resolves accepted citations in the current submission, replaces highlights, seeks the chronological first target and scrolls only the transcript. No-citation/unsupported criteria clear evidence without moving playback. Initial/new-submission state has no evidence activation; mapping refresh updates highlights without seeking. Current and Cited visual states are separate. Existing context ID setters can only narrow the accepted current set.

Queued evidence seeks carry a validity guard and remain separate from the player's signed-link restoration baseline. A newer manual seek wins. Clearing/changing evidence or refreshing before metadata invalidates pending evidence jumps, while already-applied jumps are not rewound. Compact desktop layout reserves space for cited speech, preserving native controls and accessible help.

Confirmed missing production dependency: database defines ai_suggestions and same-submission ai_suggestion_citations, but main has no citation read controller or13.3 checker response. Normal routes have no injected source, show evidence unavailable and never use fixtures. The normalized frontend API is a proposal/injection boundary, not wire JSON or an agreed backend contract. Future backend adapter must use authenticated checker results and address suggestion/transcript/speaker revision consistency. No frontend role/text inference, new backend routes, grade persistence, AI generation or13.5 presentation.

Explicit review demo: `/previews/submission-video/#evidence`, only with the existing submission-video preview build flag. Fixture media/rubric/transcript/citations are local and labeled; normal production excludes them. Human instructions/contract live in docs/frontend/criterion-evidence-navigation.md and docs/api/criterion-evidence-boundary.md. Browser proof belongs under docs/previews/criterion-evidence/; this bank contains no student records, credentials or media.

Final verification: 2,269 frontend tests across87files pass, including60citation and57playback cases; lint/TypeScript and production/combined-six-review builds plus12guards pass. All20 compiled native-browser groups pass with zero page errors/unexpected requests, including readable cited speech at1366×900/768 and375px layout. Tests found and fixed a guard dropped by the details wrapper; delayed valid/cancelled seeks are now verified through the actual component stack. Final screenshots/sanitized checks live in docs/previews/criterion-evidence/. No cloud/database/secret changes, merge or publication have been performed for11.7.
