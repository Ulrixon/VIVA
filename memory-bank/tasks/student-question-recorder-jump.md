# Student question buttons and recorder focus

## 2026-11-30

On the student exam's Prepare response screen, selecting Answer or Review on a prompt now scrolls to and focuses the selected recorder heading. Question 1 starts selected, so the jump happens on each explicit activation, including a repeat click. Previous and Next keep their existing keyboard behavior. Media capture still requires pressing Record.

Verified locally on the assigned-exam route with synthetic data in Chrome at 1366×900 and 375×812. At each size, selecting question 1, switching to question 4 with Enter, and selecting question 4 again brought the matching recorder into view without requesting media. The frontend's 2,578 tests, production build, and E2E TypeScript check passed. Frontend lint exited successfully with an existing warning in PreliminaryGrading. The hosted full-flow scenario now checks the question 1 jump before recording.
