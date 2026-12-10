# Product context

## Roles and typical work

| Role | Workflow in the shared development app |
| --- | --- |
| Student | Open a published, rostered exam, record or choose a whole-exam video or one clip per question, attach the PDF, verify and review the uploads, then submit. Reopen a saved receipt and, after instructor approval, view personal feedback. |
| Teaching assistant | Open an assigned exam in Grading. Review the rubric next to the recording and transcript, check supported model suggestions, save scores and mark evidence. TA access is assigned per course and exam or submission. |
| Instructor | Build and publish exams, manage the roster and graders, review class submissions and statistics, approve final grades and export a Canvas gradebook CSV. |
| Admin | Manage accounts, account status and course instructors. Course-level access to grading and results has separate permission checks. |

Use the [user guide](../docs/user-guide.md) for current user-facing instructions. The project exposes one-click demo sign-in for three roles with synthetic examples. The chair comparison component is available in a fixture-backed preview; the application has no chair role or authorized cross-section aggregate service. [Chair comparison](../docs/frontend/chair-section-comparison.md)

## Evidence and feedback

A model suggestion can cite stored transcript segments. The grader can follow a citation back to the recording before choosing points. A grader can also mark a start and end time for a criterion. After approval, the student can replay the earliest marked interval from the main grader for that criterion. Keyboard controls and supported speech actions are documented in the user guide. [Grading workspace](../docs/frontend/grading-workspace.md) · [Student feedback](../docs/api/feedback-contract.md)

## Evaluation

The project aims to reduce repeated playback and manual note taking while keeping grades explainable. A November evaluation compared one hand grader and the model on four criteria from one mock recording. They agreed on three criteria. A broader study would be needed to estimate accuracy, grader agreement or time saved across courses. [Evaluation results](../eval/ai_grading/RESULTS.md)
