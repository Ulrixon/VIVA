# Instructor exam update confirmation

## 2026-11-22

The reported warning belongs to **Update Exam** in the instructor Exam Builder. On main `4e5c12f`, Chromium reproduced a successful content update followed by a false conflict that disabled a pending settings edit. The content save notification dropped the returned version and marked the settings controller as needing a manual reload.

Branch `fix/exam-settings-save-confirmation` carries the content receipt's revision into a fresh settings read and retains independently edited fields and grader memberships. The settings PUT confirms the requested fields and the server revision. A lost response or a 409 starts an authenticated read. Matching values receive a confirmation. If the server differs, its values are displayed first and the instructor can restore pending edits for review. Only an explicit save writes again. A revision learned from a read triggers a content read when the editor's baseline differs, since another instructor may also have changed the content or submission lock.

## Verification

- The failing main preview and the corrected preview were both exercised with Chromium. The normal signed-in instructor route was also exercised against the unchanged FastAPI app and PostgreSQL through PGlite with synthetic authentication and enrollment data.
- Verified content PUT 200, settings PUT 200 with the content receipt's exact revision, a lost committed 200, a real SQL 409, explicit restoration, a subsequent 200 and database readback. Concurrent content edits stayed available until the instructor chose the newer content. The browser retained one document throughout.
- Frontend Vitest passed 2,471 tests, the two existing FastAPI exam modules passed 187 tests, and the database suite passed 307 tests. Production and preview builds passed. The change uses the existing API and SQL contracts. [Instructor walkthrough](../../docs/frontend/instructor-exam-setup.md#settings)
