# Task 16.3 — Student feedback page on phones (Wei-Ju Li)

## 2026-11-30
- Branch `feat/task-16-3-feedback-mobile` from main `1d13d63` (after #95 16.2 and #107 16.1 merged).
- Found on the 16.2 page at 320/375 px: no horizontal overflow, but the recording sits below all criteria, so "Jump to 0:02" seeked a video that was off screen; back link and jump buttons were 18–24 px tall; the video card was boxed inside another card.
- Changes: `frontend/src/lib/revealRecording.ts` (after a jump, scroll the video to the middle only when it is off screen; `auto` under reduced motion); `StudentFeedbackPage.tsx` wires it and adds class names; `StudentFeedbackPage.css` phone rules (≤760 px: 44 px tap targets, unboxed recording, smaller h1; ≤400 px: smaller panel padding; long criterion names wrap, scores do not). Docs: `docs/api/student-feedback-consumer.md` "Phone layout · 16.3".
- Kept the DOM order (criteria, then recording) instead of moving the video to the top on phones: reading order stays the same for screen readers, and the jump scroll covers the problem.
- Verification: 6 new unit tests; 2,578 frontend tests, oxlint (no new warnings), tsc, 7 build guards × production/preview. Chrome via playwright at 320×640, 375×667, 768×900, 1280×800 on `/previews/sprint5/student-feedback/`: no overflow (approved and pending); tap targets 44 px on phones; after a jump the video moved from y≈956 to ≈294–329 and played from 2.0 s; at 768/1280 the visible video did not move.
- Not done here: 16.1's `final_comment` is not shown on the page (16.2 scope). Live `/Feedback` needs section 36 applied on hosted Supabase.
