"""Models for accounts, courses and course staff (schema section 32).

Contract: docs/api/administration-contract.md. Extra fields are refused, so
a database reply carrying anything unexpected is never shown.
"""

from typing import Annotated, Literal

from pydantic import AfterValidator, Field, StrictBool

from schemas.exams import bigint_id
from schemas.grade_export import Strict
from schemas.submissions import ID_PATTERN, UUID_PATTERN

Id = Annotated[str, Field(pattern=ID_PATTERN), AfterValidator(bigint_id)]
UserId = Annotated[str, Field(pattern=UUID_PATTERN)]
Email = Annotated[str, Field(min_length=3, max_length=320)]
Name = Annotated[str | None, Field(max_length=255)]
AccountRole = Literal["student", "instructor", "admin"]
UTC_SECONDS = r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$"
# Section 32 lists at most this many accounts or courses.
MAX_ROWS = 1000


class UserRoleRequest(Strict):
    user_id: UserId
    role: AccountRole


class UserRequest(Strict):
    user_id: UserId


class Account(Strict):
    user_id: UserId
    email: Email
    full_name: Name
    role: AccountRole
    is_active: StrictBool
    created_at: str = Field(pattern=UTC_SECONDS)


class Accounts(Strict):
    users: list[Account] = Field(max_length=MAX_ROWS)
    truncated: StrictBool


class CourseRequest(Strict):
    code: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=255)
    term: str = Field(min_length=1, max_length=40)
    section: str | None = Field(default=None, max_length=20)

    def cross_field_error(self) -> str | None:
        if not (self.code.strip() and self.title.strip() and self.term.strip()):
            return "Course code, title and term are required"
        return None


class Course(Strict):
    course_id: Id
    code: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=255)
    term: str = Field(min_length=1, max_length=40)
    section: str = Field(min_length=1, max_length=20)


class Person(Strict):
    user_id: UserId
    email: Email
    full_name: Name


class AdminCourse(Course):
    instructors: list[Person] = Field(max_length=MAX_ROWS)


class AdminCourses(Strict):
    courses: list[AdminCourse] = Field(max_length=MAX_ROWS)
    truncated: StrictBool


class StaffMember(Person):
    course_role: Literal["instructor", "ta"]
    is_active: StrictBool


class CourseStaff(Course):
    staff: list[StaffMember] = Field(max_length=MAX_ROWS)


class StaffRequest(Strict):
    course_id: Id
    email: Email
    course_role: Literal["ta", "instructor"]
    action: Literal["add", "remove"]
