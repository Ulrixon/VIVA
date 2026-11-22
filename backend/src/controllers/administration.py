"""Accounts, courses and course staff (docs/Roles and Permissions.pdf §4.1).

Contract: docs/api/administration-contract.md. The account role is checked
here; the section 32 SQL functions check it again with the course roles.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from controllers.body import read_body
from controllers.submissions import bigint
from core.auth import CurrentUser, require_account_role
from schemas.administration import (
    Account, Accounts, AdminCourses, Course, CourseRequest, CourseStaff, StaffRequest, UserRequest, UserRoleRequest,
)
from schemas.submissions import ID_PATTERN
from services.administration import AdministrationService, administration_service

router = APIRouter()
Admin = Annotated[CurrentUser, Depends(require_account_role("admin"))]
Instructor = Annotated[CurrentUser, Depends(require_account_role("instructor"))]
# Course staff: a course instructor (TAs) or an admin (co-instructors); SQL decides which.
Staff = Annotated[CurrentUser, Depends(require_account_role("instructor", "admin"))]
Service = Annotated[AdministrationService, Depends(administration_service)]


@router.get("/Users", response_model=Accounts)
async def list_users(user: Admin, service: Service, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await service.list_users(user)


# Each write checks the token and role (the dependency) before reading the body.
@router.put("/UpdateUserRole", response_model=Account)
async def update_user_role(request: Request, user: Admin, service: Service, response: Response):
    body = await read_body(request, UserRoleRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.update_role(user, body.user_id, body.role)


@router.put("/DeactivateUser", response_model=Account)
async def deactivate_user(request: Request, user: Admin, service: Service, response: Response):
    body = await read_body(request, UserRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.set_active(user, body.user_id, False)


@router.put("/ReactivateUser", response_model=Account)
async def reactivate_user(request: Request, user: Admin, service: Service, response: Response):
    body = await read_body(request, UserRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.set_active(user, body.user_id, True)


@router.post("/Courses", response_model=Course, status_code=201)
async def create_course(request: Request, user: Instructor, service: Service, response: Response):
    body = await read_body(request, CourseRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.create_course(user, body)


@router.get("/Courses", response_model=AdminCourses)
async def list_courses(user: Admin, service: Service, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await service.list_courses(user)


@router.get("/CourseStaff", response_model=CourseStaff)
async def read_course_staff(course_id: Annotated[str, Query(pattern=ID_PATTERN)], user: Staff, service: Service,
                            response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await service.read_staff(user, bigint(course_id, "Course ID"))


@router.put("/UpdateCourseStaff", response_model=CourseStaff)
async def update_course_staff(request: Request, user: Staff, service: Service, response: Response):
    body = await read_body(request, StaffRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.update_staff(user, body)
