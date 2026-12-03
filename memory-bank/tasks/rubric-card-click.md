# Rubric card click selects the criterion (Wei-Ju Li)

## 2026-12-02
- User request: in the grading page, clicking anywhere on a rubric card (not only its heading) selects that criterion.
- Branch `fix/rubric-card-click` from main `5f8ec9e`. `GradingRubricPanel` article `onClick` calls `onSelect` when the card is not selected, not loading, and `isCardClick` (`frontend/src/lib/cardClick.ts`) is true: the click is not on a control inside the card (button, input, summary, link, label, focusable) and does not end a non-empty text selection. The heading button stays the keyboard/screen reader control; no extra role or tab stop on the card. CSS: pointer cursor, blue border and underlined name on hover for unselected cards.
- Verification: 5 unit tests; 2,594 frontend tests, tsc, oxlint (no new warnings), production build guards. Chrome on `/previews/sprint5/ai-suggestions/`: clicking card 1's description selected it; clicking card 2's "Rubric level descriptions" summary or drag-selecting its text did not; hover cursor pointer; Enter on card 0's heading still selected it; no page errors.
