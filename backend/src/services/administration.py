"""Accounts, courses and course staff: call section 32 and check its replies.

The SQL functions decide who may do what. For an account change this layer
also keeps Supabase Auth (the login token's role claim, the ban) in step
with public.users: check, change Auth, save, and restore Auth if the save
fails (docs/Roles and Permissions.pdf §6.3).
"""

from collections.abc import Callable
from typing import Annotated, Any, TypeVar

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ValidationError

from core.auth import CurrentUser
from core.errors import CodedHTTPException
from repositories.administration import AdministrationRepository, administration_repository
from schemas.administration import Account, Accounts, AdminCourses, Course, CourseRequest, CourseStaff, StaffRequest

Model = TypeVar("Model", bound=BaseModel)
# Long enough to last; Supabase Auth takes a Go duration.
BAN = {"ban_duration": "876000h"}
UNBAN = {"ban_duration": "none"}


def checked(reply: object, model: type[Model]) -> Model:
    try:
        return model.model_validate(reply)
    except ValidationError:
        raise HTTPException(503, "Unexpected administration response") from None


def checked_account(reply: object, user_id: str) -> Account:
    account = checked(reply, Account)
    if account.user_id != user_id:
        raise HTTPException(503, "Unexpected administration response")
    return account


def checked_staff(reply: object, course_id: str) -> CourseStaff:
    staff = checked(reply, CourseStaff)
    ids = [member.user_id for member in staff.staff]
    if staff.course_id != course_id or len(set(ids)) != len(ids) or not any(
        member.course_role == "instructor" for member in staff.staff
    ):
        raise HTTPException(503, "Unexpected administration response")
    return staff


class AdministrationService:
    def __init__(self, repository: AdministrationRepository):
        self.repository = repository

    async def list_users(self, user: CurrentUser) -> Accounts:
        accounts = checked(await self.repository.rpc("viva_admin_users_list", {"p_actor_id": user.id}), Accounts)
        ids = [account.user_id for account in accounts.users]
        if len(set(ids)) != len(ids):
            raise HTTPException(503, "Unexpected administration response")
        return accounts

    async def _change(self, user: CurrentUser, user_id: str, plan: Callable[[Account], tuple[dict, dict] | None],
                      function: str, payload: dict[str, Any]) -> Account:
        """plan(current) gives the Auth change and its undo, or None when nothing would change."""
        current = checked_account(await self.repository.rpc(
            "viva_admin_user_check", {"p_actor_id": user.id, "p_user_id": user_id}), user_id)
        steps = plan(current)
        if steps is None:
            return current
        change, undo = steps
        await self.repository.update_auth_user(user_id, change)
        try:
            return checked_account(await self.repository.rpc(
                function, {"p_actor_id": user.id, "p_user_id": user_id, **payload}), user_id)
        except HTTPException:
            try:
                await self.repository.update_auth_user(user_id, undo)
            except HTTPException:
                # Auth and the database may now disagree; repeating the request repairs it.
                raise CodedHTTPException(503, "The account change is incomplete. Try it again.", "change_incomplete") from None
            raise

    async def update_role(self, user: CurrentUser, user_id: str, role: str) -> Account:
        return await self._change(user, user_id, lambda current: None if current.role == role else (
            {"app_metadata": {"role": role}}, {"app_metadata": {"role": current.role}}),
            "viva_admin_user_role_set", {"p_role": role})

    async def set_active(self, user: CurrentUser, user_id: str, active: bool) -> Account:
        return await self._change(user, user_id, lambda current: None if current.is_active == active else (
            (UNBAN, BAN) if active else (BAN, UNBAN)),
            "viva_admin_user_active_set", {"p_active": active})

    async def create_course(self, user: CurrentUser, course: CourseRequest) -> Course:
        return checked(await self.repository.rpc("viva_course_create", {
            "p_actor_id": user.id, "p_code": course.code, "p_title": course.title,
            "p_term": course.term, "p_section": course.section,
        }), Course)

    async def list_courses(self, user: CurrentUser) -> AdminCourses:
        return checked(await self.repository.rpc("viva_admin_courses_list", {"p_actor_id": user.id}), AdminCourses)

    async def read_staff(self, user: CurrentUser, course_id: str) -> CourseStaff:
        return checked_staff(await self.repository.rpc(
            "viva_course_staff_read", {"p_actor_id": user.id, "p_course_id": course_id}), course_id)

    async def update_staff(self, user: CurrentUser, change: StaffRequest) -> CourseStaff:
        return checked_staff(await self.repository.rpc("viva_course_staff_update", {
            "p_actor_id": user.id, "p_course_id": change.course_id, "p_email": change.email,
            "p_course_role": change.course_role, "p_action": change.action,
        }), change.course_id)


def administration_service(
    repository: Annotated[AdministrationRepository, Depends(administration_repository)],
) -> AdministrationService:
    return AdministrationService(repository)
