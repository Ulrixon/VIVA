# Canvas Gradebook CSV Layout (task 15.1)

Status (2026-11-06): researched by Anil Kommineni from Canvas help pages that universities publish (listed under Sources). Not yet checked against a real VT Canvas gradebook export; see "Still to confirm".

Sample files (synthetic data):
- `docs/api/samples/canvas-gradebook-import.csv`: the file an instructor imports into Canvas.
- `docs/api/samples/grade-export-comments.csv`: the same grades with final comments, which Canvas cannot import.

## What Canvas imports

Canvas imports a CSV under **Grades → Import**. The layout is the gradebook's own export layout:

| Row or column | Content | Notes |
|---|---|---|
| Row 1 | Header | Column names are case sensitive. |
| Row 2 | `Points Possible` in the first column, then each assignment's points | Required even if its other cells are empty. |
| `Student` | Display name | For people only; it is not used to find the student. |
| `ID` | Canvas user ID | Canvas matches students on `ID`, `SIS User ID` or `SIS Login ID`. One of them must be filled. |
| `SIS User ID` | Student information system ID | Leading zeros must survive; Excel strips them. |
| `SIS Login ID` | Login ID | At VT this should be the PID (see below). |
| `Section` | Section name | Can be empty. |
| One column per assignment | Score | `Title (12345)` updates existing assignment 12345. Any other header is a new assignment: Canvas asks whether to create it (it is published at once) or map it to an existing one. |

Rules:
- Read-only columns (totals, current grade) are ignored.
- **Comments cannot be imported.** A CSV import only creates assignments and changes scores; it cannot change comments, submission status or posting policy.
- Other reserved column names are `Integration ID` and `Root Account`; VIVA does not write them.

## What VIVA writes

`GET /ExportGrades` (contract: `docs/api/grade-export-contract.md`) writes the import layout above:

- Header: `Student,ID,SIS User ID,SIS Login ID,Section,<exam title>`.
- `Student`: `users.full_name`, or the email when there is no name.
- `ID`: empty, because VIVA does not store Canvas user IDs.
- `SIS User ID`: `users.sis_user_id`, or empty. Roster uploads currently ignore this column (`docs/api/student-list-contract.md`), so it is usually empty.
- `SIS Login ID`: the part of the student's vt.edu email before `@`, in lower case (the PID).
- `Section`: empty.
- Score column: the exam title. VIVA does not know the Canvas assignment ID, so the instructor chooses "new assignment" or maps the column to an existing one during import. A title ending in a number in parentheses, such as `Oral exam (2026)`, is written as `Oral exam [2026]` so Canvas does not read it as an assignment ID.
- Scores are plain decimals (`14.5`) with no trailing zeros.
- Only students with an approved grade are listed. Canvas leaves everyone else unchanged.

Comments are in a second file (`format=comments`): `Student,Email,SIS User ID,SIS Login ID,Score,Points Possible,Comment`, with a UTF-8 byte order mark so Excel shows accented names correctly. Instructors paste comments into SpeedGrader, or keep the file as a record.

Both files prefix any text cell that starts with `=`, `+`, `-`, `@`, tab or carriage return with `'`, so a spreadsheet does not run it as a formula.

## Still to confirm

1. **VT login IDs.** Export a real VT Canvas gradebook (any course, any assignment) and check that `SIS Login ID` is the PID. If it is not, change `login_id()` in `backend/src/services/grade_export.py`.
2. **Byte order mark.** The Canvas file has none. Check that Canvas accepts a file saved from Excel as "CSV UTF-8", which adds one.
3. **Matching without `ID`.** Import the sample file into a sandbox course and check that Canvas matches students on `SIS Login ID` alone.

## Sources

- [Arkansas State: How do I import grades in the Gradebook?](https://kb.astate.edu/books/canvas-instructor-how-tos/page/how-do-i-import-grades-in-the-gradebook): required columns; comments, status and posting policy cannot be imported; read-only columns ignored; new assignments are published.
- [University of Alberta: Importing grades into Canvas](https://support.eclass.ualberta.ca/knowledgebase/article/View/580/55/importing-grades-into-canvas): the Points Possible row is required; text comments cannot be uploaded.
- [Utah State: Importing grades using a spreadsheet](https://www.usu.edu/teach/help-topics/canvas/importing-grades-using-a-spreadsheet): column order (Student, ID, SIS User ID, SIS Login ID, Section).
- [UC Davis: Importing grades to Canvas](https://www.math.ucdavis.edu/~rthomas/canvas/grade_imports.html): the `Points Possible` label in the first cell of row 2.
- [Conroe ISD: How to import grades in the Canvas gradebook](https://kb.conroeisd.net/kb/how-to-import-grades-in-the-canvas-gradebook): Excel strips leading zeros from SIS IDs; new columns become new assignments.
