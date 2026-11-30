# Student submission walkthrough

## 2026-11-24

The student submission UX branch starts at main `4e5c12f`. Its scope is the student home page, the exam response flow and the PR-only student preview. Instructor grading guidance and assigned-exam per-question uploads have separate branches.

### Implementation and decisions

- My Exams shows one three-step guide and a practice link even when the list is empty or unavailable. **Open exam** covers both recording and choosing an existing file. The home page reads the authenticated exam list.
- **Prepare response** and **Upload and submit** share the existing exam session. Keeping both panels mounted retains stopped takes, local text, selected files, preview URLs, verification and review state while switching. Switching pauses media previews and waits for active capture or transfers. Loading a draft over selected files requires confirmation.
- The upload view shows both required inputs, file limits, the next action and per-file progress. A retry reuses verified files. Review receives focus after explicit upload verification. The assigned-exam receipt follows the existing authenticated finalization response. Practice uses its existing browser-scoped receipt.
- The PR-only My Exams entry can open the actual practice screen with an isolated synthetic identity. Release builds exclude the review entry. Human navigation instructions are in `docs/frontend/student-cloud-submission.md`.

### Verification

- The full frontend suite passed 2,465 tests across 101 files. TypeScript, Vite production and preview builds, all 12 preview isolation checks and lint completed. Lint reported the existing `PreliminaryGrading.tsx` purity warning.
- Chromium exercised signed-in student routes against local HTTP fixtures, including invalid PDF recovery, keeping local work across stages, saving/restoring a draft, retrying only the failed report, explicit review, a failed confirmation, duplicate-click protection, delayed receipt and status after reload. Screenshots used synthetic media and exam data. The desktop width was 1366 px. Phone checks used 390 and 320 px.
- The opt-in preview exercised per-question capture with simulated media devices, switching to a whole-exam file, a practice receipt after refresh and returning to the guide. A scoped axe scan found zero WCAG A/AA violations on the guide and empty upload view. Real hosted submission and physical devices were outside this verification.
- PR [#93](https://github.com/Ulrixon/VIVA/pull/93) includes five screenshots and a design rationale table. Frontend tests, backend pytest and the Pages preview job passed for implementation commit `56b06c2`. Chromium checked the deployed guide through the local-only practice receipt and refresh. The PR was mergeable with main at verification. A trial merge with the open per-question PR #90 identified overlapping student files and guides.

## 2026-11-26 — PR #93 merge with main

Merged main at `0b20885`. The nine competing files had exactly the same parent blobs as the previously tested #90/#93 integration. Reused their resolved contents and the question-aware guide. The shared Playwright student step now opens the exam, records, and proceeds to the upload stage. Chromium exercised a whole video and a mixed per-question upload through retry, submission and reload with local responses.

2553 frontend tests and a production build passed. The hosted E2E spec type-checked and listed successfully. Local browser tests used synthetic data.
