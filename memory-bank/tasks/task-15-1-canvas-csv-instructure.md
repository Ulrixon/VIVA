# Task 15.1 follow-up: Canvas CSV per Instructure's guide (Anil Kommineni)

## 2026-11-26 (branch `canvas-csv-instructure`, from main `bc425e0`, uncommitted)

Decision (user, 2026-11-26): drop the third-party university and school-district guides and follow only Instructure's "How do I import grades in the Gradebook?" (community.instructure.com KB 660862).

Facts
- The columns already matched the guide's required order (Student, ID, SIS User ID, SIS Login ID, Section, assignment). No column changes.
- Code change: `assignment_column()` in `backend/src/services/grade_export.py`. A title containing a phrase the guide says an upload "will not recognize" (Current/Final/Override Score, Points, Grade, Override Status), or equal to a reserved column name, is written as `VIVA exam <id>`. Matched without case and with collapsed whitespace.
- Kept the `Points Possible` row: the guide does not list it, but it is in Canvas's own gradebook download, which the guide says can be re-uploaded. Reason: it records the exam's total points. Added to "Still to confirm".
- `docs/api/canvas-gradebook-csv.md` rewritten with Instructure as the only source; added the guide's rules (grading periods, letter-grade schemes, UTF-8) and instructor import steps.

Verification (2026-11-26, local)
- `uv run pytest`: 1817 passed (export file 37, including 6 new title tests). The documented samples still match the endpoint.

Not verified
- No import into a real VT Canvas course: matching on `SIS Login ID` without `ID`, the PID, the `Points Possible` row, and a BOM file.
