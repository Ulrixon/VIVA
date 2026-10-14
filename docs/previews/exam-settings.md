# Task 6.7 — Visual review

This is a **component preview with synthetic, in-memory data**, not Wei-Ju's complete Exam Builder or a hosted Supabase acceptance test. It reuses the actual `ExamSettingsPanel.tsx`; the surrounding review controls are preview-only. No login, storage credentials, application API, or database connection is used. A browser refresh resets the demo.

## Open and try it

After the PR's **Deploy frontend** run succeeds, open `https://pr-<number>.viva-dev.pages.dev/previews/exam-settings/`. The PR description links the actual deployment. Locally, run `npm ci` then `npm run dev` in `frontend/` and open `http://localhost:5173/previews/exam-settings/`; no `.env` is needed for this entry. Built-preview instructions are in [frontend/README.md](../../frontend/README.md#task-67-manual-review-preview).

Change the due date, publish checkbox, and grader selections, then press **Update Exam**. Try draft/published/new scenarios and roster loading/failure/empty/unavailable states. Turn on **Simulate save failure** to verify that an unsuccessful mock save retains edits and leaves the saved badge unchanged. The displayed payload shows the proposed fields and revision; it is never sent anywhere.

The preview entry and these screenshots are emitted only when the Node build flag `VIVA_EXAM_SETTINGS_PREVIEW=true`. GitHub Actions sets it for PR builds, not main/ordinary manual production builds; `check-settings-preview-build.mjs` verifies inclusion/exclusion before upload. The regular app/login remains at the root URL. Source-controlled screenshots are synthetic browser captures, not Figma render assets.

## Does it follow Figma?

Yes, as a **task-scoped functional adaptation**, not a pixel-identical copy of the complete illustration. Rechecked against [the original settings panel, Figma node 10:149](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-149), within [the supplied walkthrough node 4:2](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=4-2).

| Design element | Implementation |
| --- | --- |
| Panel geometry | 338px wide when space permits; 18px padding, 16px gaps, 8px corner radius; shrinks on narrow screens |
| Visual tokens | White panel, ink `#101a35`, muted `#60728c`, border `#d9e3ef`, primary blue `#0069eb` |
| Heading and labels | Source text hierarchy and 19/15/13px sizes with the specified line heights/weights |
| Published badge | 112px badge, green `#e7f6f0`, teal `#087f72`; added Draft/Not saved states and saved-versus-unsaved guidance |
| Fields and primary action | 36px due/grader controls and blue Update Exam button; real native date input, publish checkbox, and accessible multi-grader picker replace static illustration text |
| Typography limitation | Inter is declared; without an installed Inter font, the system sans-serif fallback differs from Figma. Native controls/date formatting also vary by browser and locale |
| Scope differences | Question count, Additional Settings, and Preview as Student were not part of the requested three settings and remain unimplemented, so height/layout are not identical to the full Figma panel |
| Functional additions | Time-zone guidance, loading/empty/error states, validation, saving/dirty state, and failed-save recovery needed by the task |

The preview's framing, test controls, and payload inspector are not claimed to be a Figma screen. No Figma screenshot or generated code image is used to implement the panel; it remains real interactive React UI.

## Browser evidence

The captures below show the actual component using synthetic fixtures. The review preview is checked at desktop and 375/320px widths, including saved publication versus pending toggles, multi-grader selection, date edits, and retained edits on failure. Hosted preview checks are recorded in the PR; screenshots alone do not prove hosted persistence or access control.

![Desktop component preview](exam-settings-desktop.png)

![Mobile component preview](exam-settings-mobile.png)

![Simulated save failure with edits retained](exam-settings-errors.png)

## Still pending before full task completion

Wei-Ju's real Builder integration, Anil's agreed shared payload/whole-form save transaction, database-owner review/application of the RPC migration, reviewed backend deployment, and hosted role-specific save/reload/visibility/grader checks. See [the settings contract and release gates](../api/exam-settings-contract.md). PR #20 is being moved to teammate merge review at the user's request; the mock preview and review-ready status do not close those gates. Merging auto-deploys backend code without SQL installation, so reviewers must agree the rollout sequence; no actual merge, SQL application, or independent backend release is performed by this PR-status update.
