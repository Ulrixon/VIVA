# Canvas Gradebook CSV Layout (task 15.1)

Status (2026-11-26): follows Instructure's own guide, [How do I import grades in the Gradebook?](https://community.instructure.com/en/instructure/kb/articles/660862-how-do-i-import-grades-in-the-gradebook). Not yet checked with a real VT Canvas import; see "Still to confirm".

Sample files (synthetic data):
- `docs/api/samples/canvas-gradebook-import.csv`: the file an instructor imports into Canvas.
- `docs/api/samples/grade-export-comments.csv`: the same grades with final comments, which Canvas cannot import.

## What Canvas imports

Canvas imports a CSV under **Grades → Import**. The guide's required columns, in order:

| Column | Guide | Notes |
|---|---|---|
| `Student` | Student Name | |
| `ID` | Student ID | |
| `SIS User ID` | "only required if you use SIS" | |
| `SIS Login ID` | "only required if you use SIS" | At VT this should be the PID (see below). |
| `Section` | Section | |
| One column per assignment | Assignment | "This can be for an existing assignment or a new assignment; retain IDs for existing assignments." A new column makes Canvas ask whether to create **A new assignment**, and the instructor then sets its points possible. |

The guide names the real header names in its list of reserved columns: `Student`, `ID`, `SIS User ID`, `SIS Login ID`, `Section`, `Integration ID` and `Root Account`. The upload ignores reserved columns, hidden or deleted custom columns, and read-only columns.

Rules from the guide:
- **Only scores.** "CSV file uploads can create assignments and update grades; they cannot update any other area of the Gradebook, such as assignment status, comments, or grade posting policies."
- **Unrecognized names.** "An upload will not recognize assignments names containing the text Current Score, Current Points, Current Grade, Final Score, Final Points, Final Grade, Override Score, Override Grade, Override Status."
- **UTF-8.** Names with special characters need the file saved as a UTF-8 CSV.
- **New assignments** are published at once, in the Assignments group, with no submission type and a due date for everyone.
- **Multiple grading periods.** When they are enabled, an upload cannot create new assignments, and grades in a closed grading period cannot change.
- **Letter Grade and GPA Scale** assignments reject entries outside their grading scheme.
- **Re-uploading an export.** An instructor can download the gradebook CSV from Canvas, change it and upload the same file.
- **File name.** The guide suggests `Grades-Course_Name.csv` for new files.

## What VIVA writes

`GET /ExportGrades` (contract: `docs/api/grade-export-contract.md`) writes the column layout above:

- Header: `Student,ID,SIS User ID,SIS Login ID,Section,<exam title>`.
- `Student`: `users.full_name`, or the email when there is no name.
- `ID`: empty, because VIVA does not store Canvas user IDs.
- `SIS User ID`: `users.sis_user_id`, or empty. Roster uploads currently ignore this column (`docs/api/student-list-contract.md`), so it is usually empty.
- `SIS Login ID`: the part of the student's vt.edu email before `@`, in lower case (the PID).
- `Section`: empty.
- Score column, named after the exam title:
  - VIVA does not know the Canvas assignment ID, so during import the instructor chooses "A new assignment" or maps the column to an existing one.
  - A title ending in a number in parentheses, such as `Oral exam (2026)`, is written as `Oral exam [2026]` so Canvas does not read it as an assignment ID.
  - A title Canvas would not recognize, because it contains one of the phrases above or is a reserved column name, is written as `VIVA exam <exam ID>`. Phrases are matched without case.
- Row 2 is `Points Possible`, then the exam's total points. The guide does not list this row; it is the layout of the gradebook CSV that Canvas itself downloads, which the guide says can be uploaded again. See "Still to confirm".
- Scores are plain decimals (`14.5`) with no trailing zeros. Use a points-based assignment, not a Letter Grade or GPA Scale one.
- Only students with an approved grade are listed. Canvas leaves everyone else unchanged.
- UTF-8, with no byte order mark. The file name is `viva-exam-<exam ID>-canvas.csv`; the guide's suggested name is optional.

Comments are in a second file (`format=comments`): `Student,Email,SIS User ID,SIS Login ID,Score,Points Possible,Comment`, with a UTF-8 byte order mark so Excel shows accented names correctly. Instructors paste comments into SpeedGrader, or keep the file as a record.

Both files prefix any text cell that starts with `=`, `+`, `-`, `@`, tab or carriage return with `'`, so a spreadsheet does not run it as a formula.

## Instructor steps

1. In VIVA, approve the exam's final grades, then export the Canvas file.
2. If the course uses multiple grading periods, first create the assignment in Canvas (points-based, same points possible), because the upload cannot create one.
3. In Canvas, open **Grades → Import**, choose the file and click **Upload Data**.
4. For the VIVA column, choose **A new assignment** and set the points possible, or map it to the assignment from step 2. Click **Continue**.
5. Review the changes (lower grades are shown in red) and click **Save Changes**.

## Still to confirm

Import `docs/api/samples/canvas-gradebook-import.csv` into a VT Canvas sandbox course and check:

1. **Matching without `ID`.** The guide does not say how Canvas finds students. Check that it matches on `SIS Login ID` alone.
2. **VT login IDs.** Check that `SIS Login ID` is the PID. If it is not, change `login_id()` in `backend/src/services/grade_export.py`.
3. **The `Points Possible` row.** Check that Canvas accepts it and reads the points from it.
4. **Byte order mark.** Check that Canvas accepts a file saved from Excel as "CSV UTF-8", which adds one.

## Source

- Instructure Community, [How do I import grades in the Gradebook?](https://community.instructure.com/en/instructure/kb/articles/660862-how-do-i-import-grades-in-the-gradebook), Canvas LMS Instructor Guide (read 2026-11-26).
