"""Grade export: check the database reply and write it as CSV.

The SQL function (schema section 20) decides who may export and which
grades count. This layer writes two layouts (docs/api/canvas-gradebook-csv.md,
which follows Instructure's "How do I import grades in the Gradebook?"):

  canvas    Canvas gradebook import: identity columns, a Points Possible
            row and one score column named after the exam. Canvas cannot
            import comments, so none are written.
  comments  The same students with score and final comment, for entering
            comments in SpeedGrader or keeping a record.
"""

import csv
import io
import re
from typing import Annotated, Literal

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.grade_export import GradeExportRepository, grade_export_repository
from schemas.grade_export import ExportStudent, GradeExport

ExportFormat = Literal["canvas", "comments"]
CANVAS_IDENTITY = ["Student", "ID", "SIS User ID", "SIS Login ID", "Section"]
COMMENTS_HEADER = ["Student", "Email", "SIS User ID", "SIS Login ID", "Score", "Points Possible", "Comment"]
# Canvas reads "Title (123)" as the column of existing assignment 123.
ASSIGNMENT_ID_SUFFIX = re.compile(r"\((\d+)\)(\s*)$")
# Instructure: an upload "will not recognize assignments names containing" these, and it
# ignores the reserved column names. Matched without case, to be safe.
UNRECOGNIZED_PHRASES = ("current score", "current points", "current grade", "final score", "final points",
                        "final grade", "override score", "override grade", "override status")
RESERVED_COLUMNS = {name.lower() for name in [*CANVAS_IDENTITY, "Integration ID", "Root Account"]}


def cell(text: str | None) -> str:
    """Text a spreadsheet will not run as a formula (OWASP CSV injection)."""
    if not text:
        return ""
    return "'" + text if text[0] in "=+-@\t\r" else text


def login_id(student: ExportStudent) -> str:
    # The VT PID: vt.edu addresses are PID@vt.edu.
    return student.email.rsplit("@", 1)[0].lower()


def student_name(student: ExportStudent) -> str:
    return cell(student.full_name or student.email)


def assignment_column(export: GradeExport) -> str:
    """The score column's name: the exam title, unless Canvas would skip a column with that name."""
    title = ASSIGNMENT_ID_SUFFIX.sub(r"[\1]\2", export.title)
    folded = " ".join(title.lower().split())
    if folded in RESERVED_COLUMNS or any(phrase in folded for phrase in UNRECOGNIZED_PHRASES):
        return f"VIVA exam {export.exam_id}"
    return title


def canvas_csv(export: GradeExport) -> str:
    title = assignment_column(export)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([*CANVAS_IDENTITY, cell(title)])
    writer.writerow(["Points Possible", "", "", "", "", export.points_possible])
    for student in export.students:
        writer.writerow([student_name(student), "", cell(student.sis_user_id), login_id(student), "", student.score])
    return out.getvalue()


def comments_csv(export: GradeExport) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(COMMENTS_HEADER)
    for student in export.students:
        writer.writerow([student_name(student), cell(student.email), cell(student.sis_user_id), login_id(student),
                         student.score, export.points_possible, cell(student.comment)])
    # Excel opens a CSV as UTF-8 only with a byte order mark.
    return "﻿" + out.getvalue()


class GradeExportService:
    def __init__(self, repository: GradeExportRepository):
        self.repository = repository

    async def export(self, user: CurrentUser, exam_id: str, layout: ExportFormat) -> tuple[str, str]:
        """The CSV text and its file name."""
        unexpected = HTTPException(503, "Unexpected grade export response")
        try:
            export = GradeExport.model_validate(await self.repository.export(user.id, exam_id))
        except ValidationError:
            raise unexpected from None
        emails = [student.email.lower() for student in export.students]
        if export.exam_id != exam_id or len(set(emails)) != len(emails):
            raise unexpected
        text = canvas_csv(export) if layout == "canvas" else comments_csv(export)
        return text, f"viva-exam-{exam_id}-{layout}.csv"


def grade_export_service(
    repository: Annotated[GradeExportRepository, Depends(grade_export_repository)],
) -> GradeExportService:
    return GradeExportService(repository)
